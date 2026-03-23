import { describe, expect, it, beforeAll } from 'vitest';
import { initCrypto, generateCurveKeyPair } from '@/crypto/x3dh';
import {
  initRatchetCrypto,
  ratchetDecryptHE,
  ratchetEncryptHE,
  ratchetInitAliceHE,
  ratchetInitBobHE,
  type SkippedKeyStore,
} from '@/crypto/ratchet';

function rand32(): Uint8Array {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return b;
}

function makeStore(): SkippedKeyStore {
  const map = new Map<string, Uint8Array>();
  return {
    async count(conversationId) {
      let c = 0;
      for (const k of map.keys()) if (k.startsWith(`${conversationId}|`)) c += 1;
      return c;
    },
    async put(conversationId, hk, n, mk) {
      map.set(`${conversationId}|${Buffer.from(hk).toString('base64')}|${n}`, mk);
    },
    async take(conversationId, hk, n) {
      const key = `${conversationId}|${Buffer.from(hk).toString('base64')}|${n}`;
      const mk = map.get(key) ?? null;
      if (mk) map.delete(key);
      return mk;
    },
    async listHeaderKeys(conversationId) {
      const set = new Set<string>();
      for (const k of map.keys()) {
        const [cid, hk] = k.split('|');
        if (cid === conversationId) set.add(hk);
      }
      return [...set].map((s) => Uint8Array.from(Buffer.from(s, 'base64')));
    },
  };
}

beforeAll(async () => {
  await initCrypto();
  await initRatchetCrypto();
});

describe('Double Ratchet (header encryption)', () => {
  it('encrypts/decrypts first message (prekey-style DH ratchet)', async () => {
    const conversationId = 'c1';
    const store = makeStore();
    const sk = rand32();
    const sharedHka = rand32();
    const sharedNhkb = rand32();

    const bobSpk = generateCurveKeyPair();
    const bob = ratchetInitBobHE(sk, bobSpk, sharedHka, sharedNhkb);
    const alice = ratchetInitAliceHE(sk, bobSpk.publicKey, sharedHka, sharedNhkb);

    const ad = new TextEncoder().encode(`v1|${conversationId}|alice`);
    const pt = new TextEncoder().encode('hello bob');

    const enc = ratchetEncryptHE(alice, pt, ad);
    const dec = await ratchetDecryptHE(
      conversationId,
      bob,
      enc.encHeader,
      enc.bodyCiphertext,
      enc.bodyNonce,
      ad,
      store,
      1000
    );

    expect(new TextDecoder().decode(dec)).toBe('hello bob');
  });

  it('handles out-of-order messages via skipped keys', async () => {
    const conversationId = 'c2';
    const store = makeStore();
    const sk = rand32();
    const sharedHka = rand32();
    const sharedNhkb = rand32();

    const bobSpk = generateCurveKeyPair();
    const bob = ratchetInitBobHE(sk, bobSpk, sharedHka, sharedNhkb);
    const alice = ratchetInitAliceHE(sk, bobSpk.publicKey, sharedHka, sharedNhkb);

    const ad = new TextEncoder().encode(`v1|${conversationId}|alice`);
    const enc1 = ratchetEncryptHE(alice, new TextEncoder().encode('m1'), ad);
    const enc2 = ratchetEncryptHE(alice, new TextEncoder().encode('m2'), ad);
    const enc3 = ratchetEncryptHE(alice, new TextEncoder().encode('m3'), ad);

    const d2 = await ratchetDecryptHE(conversationId, bob, enc2.encHeader, enc2.bodyCiphertext, enc2.bodyNonce, ad, store, 1000);
    const d1 = await ratchetDecryptHE(conversationId, bob, enc1.encHeader, enc1.bodyCiphertext, enc1.bodyNonce, ad, store, 1000);
    const d3 = await ratchetDecryptHE(conversationId, bob, enc3.encHeader, enc3.bodyCiphertext, enc3.bodyNonce, ad, store, 1000);

    expect(new TextDecoder().decode(d2)).toBe('m2');
    expect(new TextDecoder().decode(d1)).toBe('m1');
    expect(new TextDecoder().decode(d3)).toBe('m3');
  });

  it('advances keys on reply and maintains bidirectional confidentiality', async () => {
    const conversationId = 'c3';
    const storeA = makeStore();
    const storeB = makeStore();
    const sk = rand32();
    const sharedHka = rand32();
    const sharedNhkb = rand32();

    const bobSpk = generateCurveKeyPair();
    const bob = ratchetInitBobHE(sk, bobSpk, sharedHka, sharedNhkb);
    const alice = ratchetInitAliceHE(sk, bobSpk.publicKey, sharedHka, sharedNhkb);

    const adA = new TextEncoder().encode(`v1|${conversationId}|alice`);
    const adB = new TextEncoder().encode(`v1|${conversationId}|bob`);

    const a1 = ratchetEncryptHE(alice, new TextEncoder().encode('a1'), adA);
    const a1d = await ratchetDecryptHE(conversationId, bob, a1.encHeader, a1.bodyCiphertext, a1.bodyNonce, adA, storeB, 1000);
    expect(new TextDecoder().decode(a1d)).toBe('a1');

    const b1 = ratchetEncryptHE(bob, new TextEncoder().encode('b1'), adB);
    const b1d = await ratchetDecryptHE(conversationId, alice, b1.encHeader, b1.bodyCiphertext, b1.bodyNonce, adB, storeA, 1000);
    expect(new TextDecoder().decode(b1d)).toBe('b1');
  });
});

