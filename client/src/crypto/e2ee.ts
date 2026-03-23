import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { api } from '@/lib/axios';
import { db } from '@/db/db';
import { fromBase64, toBase64 } from '@/crypto/base64';
import {
  RatchetStateHE,
  initRatchetCrypto,
  ratchetDecryptHE,
  ratchetEncryptHE,
  ratchetInitAliceHE,
  ratchetInitBobHE,
} from '@/crypto/ratchet';
import { MAX_SKIP, skippedKeyStore } from '@/crypto/skipped-key-store';
import {
  IdentityKeyPair,
  KeyPair,
  computeDH,
  generateCurveKeyPair,
  identityPkToCurve,
  identityToCurve,
  initCrypto,
  verifySignature,
} from '@/crypto/x3dh';

type PreKeyBundle = {
  identityKey: { publicKey: string; keyId: number };
  signedPreKey: { publicKey: string; signature: string; keyId: number };
  oneTimePreKey?: { publicKey: string; keyId: number };
};

type PreKeyInfo = {
  senderIk: string;
  senderEk: string;
  recipientSpkId: number;
  recipientOpkId?: number;
};

export type RatchetPacketV1 = {
  v: 1;
  h: { n: string; c: string };
  b: { n: string; c: string };
  preKey?: PreKeyInfo;
};

const INFO_X3DH_DR = new TextEncoder().encode('X3DH-DR-HE');

function deriveX3dhRatchetSecrets(masterSecret: Uint8Array): {
  sk: Uint8Array;
  sharedHka: Uint8Array;
  sharedNhkb: Uint8Array;
} {
  const salt = new Uint8Array(32);
  salt.fill(0);
  const out = hkdf(sha256, masterSecret, salt, INFO_X3DH_DR, 96);
  return {
    sk: out.slice(0, 32),
    sharedHka: out.slice(32, 64),
    sharedNhkb: out.slice(64, 96),
  };
}

function buildAssociatedData(conversationId: string, senderId: string): Uint8Array {
  return new TextEncoder().encode(`v1|${conversationId}|${senderId}`);
}

function isRatchetPacketV1(v: unknown): v is RatchetPacketV1 {
  if (!v || typeof v !== 'object') return false;
  const obj = v as any;
  return obj.v === 1 && obj.h?.n && obj.h?.c && obj.b?.n && obj.b?.c;
}

function parseCiphertext(ciphertext: string): RatchetPacketV1 {
  const decoded = ciphertext.startsWith('dr1:')
    ? bytesToUtf8(fromBase64(ciphertext.slice(4)))
    : ciphertext;
  const parsed = JSON.parse(decoded);
  if (!isRatchetPacketV1(parsed)) throw new Error('Unsupported ciphertext format');
  return parsed;
}

function utf8ToBytes(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function bytesToUtf8(b: Uint8Array): string {
  return new TextDecoder().decode(b);
}

async function getLocalIdentityKey(userId: string): Promise<IdentityKeyPair> {
  const rec = await db.identityKeys.where('userId').equals(userId).first();
  if (!rec) throw new Error('Missing local identity key');
  return rec.keyPair as IdentityKeyPair;
}

async function getLocalSignedPreKey(keyId: number): Promise<{ keyPair: KeyPair } & { signature: Uint8Array }> {
  const rec = await db.signedPreKeys.where('keyId').equals(keyId).first();
  if (!rec) throw new Error('Missing local signed prekey');
  return { keyPair: rec.keyPair as KeyPair, signature: rec.signature };
}

async function getLocalOneTimePreKey(keyId: number): Promise<KeyPair | null> {
  const rec = await db.preKeys.where('keyId').equals(keyId).first();
  if (!rec) return null;
  return rec.keyPair as KeyPair;
}

async function ensureCryptoReady(): Promise<void> {
  await Promise.all([initCrypto(), initRatchetCrypto()]);
}

async function getSession(conversationId: string): Promise<any | null> {
  const s = await db.sessions.get(conversationId);
  return s ?? null;
}

async function putSession(conversationId: string, state: RatchetStateHE, meta: any): Promise<void> {
  await db.sessions.put({
    conversationId,
    rootKey: state.RK,
    senderChainKey: state.CKs,
    receiverChainKey: state.CKr,
    sendRatchetKeyPair: state.DHRs,
    receiverRatchetPublicKey: state.DHRr,
    sendCount: state.Ns,
    receiveCount: state.Nr,
    previousSendCount: state.PN,
    updatedAt: Date.now(),
    HKs: state.HKs,
    HKr: state.HKr,
    NHKs: state.NHKs,
    NHKr: state.NHKr,
    ...meta,
  } as any);
}

function sessionToState(session: any): RatchetStateHE {
  return {
    DHRs: session.sendRatchetKeyPair,
    DHRr: session.receiverRatchetPublicKey,
    RK: session.rootKey,
    CKs: session.senderChainKey,
    CKr: session.receiverChainKey,
    Ns: session.sendCount ?? 0,
    Nr: session.receiveCount ?? 0,
    PN: session.previousSendCount ?? 0,
    HKs: session.HKs ?? null,
    HKr: session.HKr ?? null,
    NHKs: session.NHKs ?? null,
    NHKr: session.NHKr ?? null,
  };
}

async function initSessionAsAlice(conversationId: string, senderId: string, recipientId: string) {
  const { data } = await api.get<PreKeyBundle>(`/keys/bundle/${recipientId}`);

  const recipientIkPub = fromBase64(data.identityKey.publicKey);
  const recipientSpkPub = fromBase64(data.signedPreKey.publicKey);
  const recipientSpkSig = fromBase64(data.signedPreKey.signature);

  const signatureOk = verifySignature(recipientIkPub, recipientSpkPub, recipientSpkSig);
  if (!signatureOk) throw new Error('Invalid signed prekey signature');

  const recipientOpkPub = data.oneTimePreKey?.publicKey ? fromBase64(data.oneTimePreKey.publicKey) : undefined;

  const senderIk = await getLocalIdentityKey(senderId);
  const senderEk = generateCurveKeyPair();

  const senderIkCurve = identityToCurve(senderIk);
  const recipientIkCurvePub = identityPkToCurve(recipientIkPub);

  const dh1 = computeDH(senderIkCurve.privateKey, recipientSpkPub);
  const dh2 = computeDH(senderEk.privateKey, recipientIkCurvePub);
  const dh3 = computeDH(senderEk.privateKey, recipientSpkPub);
  const dh4 = recipientOpkPub ? computeDH(senderEk.privateKey, recipientOpkPub) : new Uint8Array(0);

  const km = new Uint8Array(dh1.length + dh2.length + dh3.length + dh4.length);
  let off = 0;
  km.set(dh1, off);
  off += dh1.length;
  km.set(dh2, off);
  off += dh2.length;
  km.set(dh3, off);
  off += dh3.length;
  if (dh4.length) km.set(dh4, off);

  const x3dhSalt = new Uint8Array(32);
  x3dhSalt.fill(0);
  const masterSecret = hkdf(sha256, km, x3dhSalt, new TextEncoder().encode('X3DH'), 32);
  const { sk, sharedHka, sharedNhkb } = deriveX3dhRatchetSecrets(masterSecret);

  const state = ratchetInitAliceHE(sk, recipientSpkPub, sharedHka, sharedNhkb);
  const preKey: PreKeyInfo = {
    senderIk: toBase64(senderIk.publicKey),
    senderEk: toBase64(senderEk.publicKey),
    recipientSpkId: data.signedPreKey.keyId,
    recipientOpkId: data.oneTimePreKey?.keyId,
  };

  await putSession(conversationId, state, {
    initiatorId: senderId,
    recipientId,
    pendingPreKey: preKey,
    awaitingResponse: true,
  });

  return { state, preKey };
}

async function initSessionAsBobFromPreKey(conversationId: string, myUserId: string, senderId: string, preKey: PreKeyInfo) {
  const senderIkPub = fromBase64(preKey.senderIk);
  const senderEkPub = fromBase64(preKey.senderEk);

  const recipientIk = await getLocalIdentityKey(myUserId);
  const spk = await getLocalSignedPreKey(preKey.recipientSpkId);

  const opk = preKey.recipientOpkId ? await getLocalOneTimePreKey(preKey.recipientOpkId) : null;
  if (preKey.recipientOpkId && !opk) {
    throw new Error('Missing one-time prekey');
  }

  const recipientIkCurve = identityToCurve(recipientIk);
  const senderIkCurvePub = identityPkToCurve(senderIkPub);

  const dh1 = computeDH(spk.keyPair.privateKey, senderIkCurvePub);
  const dh2 = computeDH(recipientIkCurve.privateKey, senderEkPub);
  const dh3 = computeDH(spk.keyPair.privateKey, senderEkPub);
  const dh4 = opk ? computeDH(opk.privateKey, senderEkPub) : new Uint8Array(0);

  const km = new Uint8Array(dh1.length + dh2.length + dh3.length + dh4.length);
  let off = 0;
  km.set(dh1, off);
  off += dh1.length;
  km.set(dh2, off);
  off += dh2.length;
  km.set(dh3, off);
  off += dh3.length;
  if (dh4.length) km.set(dh4, off);

  const x3dhSalt = new Uint8Array(32);
  x3dhSalt.fill(0);
  const masterSecret = hkdf(sha256, km, x3dhSalt, new TextEncoder().encode('X3DH'), 32);
  const { sk, sharedHka, sharedNhkb } = deriveX3dhRatchetSecrets(masterSecret);

  const state = ratchetInitBobHE(sk, spk.keyPair, sharedHka, sharedNhkb);
  await putSession(conversationId, state, {
    initiatorId: senderId,
    recipientId: myUserId,
    awaitingResponse: false,
  });

  return state;
}

export async function encryptMessageForConversation(params: {
  conversationId: string;
  senderId: string;
  recipientId: string;
  plaintext: string;
}): Promise<string> {
  await ensureCryptoReady();

  const { conversationId, senderId, recipientId, plaintext } = params;
  const existing = await getSession(conversationId);

  let state: RatchetStateHE;
  let preKey: PreKeyInfo | undefined;
  let meta: any = {};

  if (!existing) {
    const created = await initSessionAsAlice(conversationId, senderId, recipientId);
    state = created.state;
    preKey = created.preKey;
    meta = {
      initiatorId: senderId,
      recipientId,
      pendingPreKey: created.preKey,
      awaitingResponse: true,
    };
  } else {
    state = sessionToState(existing);
    meta = {
      initiatorId: existing.initiatorId,
      recipientId: existing.recipientId,
      pendingPreKey: existing.pendingPreKey,
      awaitingResponse: existing.awaitingResponse,
    };
    if (existing.awaitingResponse && existing.pendingPreKey && existing.initiatorId === senderId) {
      preKey = existing.pendingPreKey as PreKeyInfo;
    }
  }

  const ad = buildAssociatedData(conversationId, senderId);
  const pt = new TextEncoder().encode(plaintext);
  const enc = ratchetEncryptHE(state, pt, ad);

  const packet: RatchetPacketV1 = {
    v: 1,
    h: { n: toBase64(enc.encHeader.nonce), c: toBase64(enc.encHeader.ciphertext) },
    b: { n: toBase64(enc.bodyNonce), c: toBase64(enc.bodyCiphertext) },
    preKey,
  };

  await putSession(conversationId, state, meta);
  const json = JSON.stringify(packet);
  return `dr1:${toBase64(utf8ToBytes(json))}`;
}

export async function decryptMessageForConversation(params: {
  conversationId: string;
  myUserId: string;
  senderId: string;
  ciphertext: string;
}): Promise<string> {
  await ensureCryptoReady();

  const { conversationId, myUserId, senderId, ciphertext } = params;

  const packet = parseCiphertext(ciphertext);

  let session = await getSession(conversationId);
  if (!session) {
    if (!packet.preKey) throw new Error('Missing prekey data');
    await initSessionAsBobFromPreKey(conversationId, myUserId, senderId, packet.preKey);
    session = await getSession(conversationId);
  }
  if (!session) throw new Error('Session missing');

  const state = sessionToState(session);
  const ad = buildAssociatedData(conversationId, senderId);

  const ptBytes = await ratchetDecryptHE(
    conversationId,
    state,
    { nonce: fromBase64(packet.h.n), ciphertext: fromBase64(packet.h.c) },
    fromBase64(packet.b.c),
    fromBase64(packet.b.n),
    ad,
    skippedKeyStore,
    MAX_SKIP
  );

  const nextMeta = {
    initiatorId: session.initiatorId,
    recipientId: session.recipientId,
    pendingPreKey: session.pendingPreKey,
    awaitingResponse: false,
  };

  await putSession(conversationId, state, nextMeta);
  return new TextDecoder().decode(ptBytes);
}
