import { describe, it, expect, beforeAll } from "vitest";
import {
  initCrypto,
  generateIdentityKeyPair,
  generateCurveKeyPair,
  x3dhSender,
  x3dhReceiver,
} from "@/crypto/x3dh";
import {
  initRatchetCrypto,
  ratchetDecryptHE,
  ratchetEncryptHE,
  ratchetInitAliceHE,
  ratchetInitBobHE,
  type SkippedKeyStore,
} from "@/crypto/ratchet";

function makeStore(): SkippedKeyStore {
  const map = new Map<string, Uint8Array>();
  return {
    async count() {
      return map.size;
    },
    async put(conversationId, hk, n, mk) {
      map.set(
        `${conversationId}:${Buffer.from(hk).toString("base64")}:${n}`,
        mk,
      );
    },
    async take(conversationId, hk, n) {
      const k = `${conversationId}:${Buffer.from(hk).toString("base64")}:${n}`;
      const mk = map.get(k) ?? null;
      if (mk) map.delete(k);
      return mk;
    },
    async listHeaderKeys(conversationId) {
      const uniq = new Set<string>();
      for (const k of map.keys()) {
        const [cid, hk] = k.split(":");
        if (cid === conversationId) uniq.add(hk);
      }
      return [...uniq].map((s) => Uint8Array.from(Buffer.from(s, "base64")));
    },
  };
}

describe("Crypto Module", () => {
  beforeAll(async () => {
    await initCrypto();
    await initRatchetCrypto();
  });

  it("should complete X3DH key agreement and derive same master secret", () => {
    // Receiver keys
    const recipientIK = generateIdentityKeyPair();
    const recipientSPK = generateCurveKeyPair();
    const recipientOPK = generateCurveKeyPair();

    // Sender keys
    const senderIK = generateIdentityKeyPair();

    // Sender performs X3DH
    const { masterSecret: senderSecret, senderEK } = x3dhSender(
      senderIK,
      recipientIK.publicKey,
      recipientSPK.publicKey,
      recipientOPK.publicKey,
    );

    // Receiver performs X3DH
    const { masterSecret: receiverSecret } = x3dhReceiver(
      recipientIK,
      recipientSPK,
      senderIK.publicKey,
      senderEK.publicKey,
      recipientOPK,
    );

    expect(senderSecret).toEqual(receiverSecret);
  });

  it("should perform Double Ratchet encryption and decryption", () => {
    const store = makeStore();

    const recipientIK = generateIdentityKeyPair();
    const recipientSPK = generateCurveKeyPair();
    const senderIK = generateIdentityKeyPair();

    const { masterSecret: senderSecret, senderEK } = x3dhSender(
      senderIK,
      recipientIK.publicKey,
      recipientSPK.publicKey,
    );

    const { masterSecret: receiverSecret } = x3dhReceiver(
      recipientIK,
      recipientSPK,
      senderIK.publicKey,
      senderEK.publicKey,
    );

    const sharedHka = new Uint8Array(32);
    const sharedNhkb = new Uint8Array(32);
    crypto.getRandomValues(sharedHka);
    crypto.getRandomValues(sharedNhkb);

    const senderState = ratchetInitAliceHE(
      senderSecret,
      recipientSPK.publicKey,
      sharedHka,
      sharedNhkb,
    );
    const receiverState = ratchetInitBobHE(
      receiverSecret,
      recipientSPK,
      sharedHka,
      sharedNhkb,
    );

    const plaintext = new TextEncoder().encode("Hello, World!");
    const ad = new TextEncoder().encode("ad");
    const enc = ratchetEncryptHE(senderState, plaintext, ad);

    return ratchetDecryptHE(
      "conv",
      receiverState,
      enc.encHeader,
      enc.bodyCiphertext,
      enc.bodyNonce,
      ad,
      store,
      1000,
    ).then((decrypted) => {
      const decryptedText = new TextDecoder().decode(decrypted);
      expect(decryptedText).toBe("Hello, World!");
    });
  });
});
