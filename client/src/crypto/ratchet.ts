import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import _sodium from "libsodium-wrappers";
import { KeyPair, computeDH, generateCurveKeyPair } from "@/crypto/x3dh";

const INFO_RK = new TextEncoder().encode("DoubleRatchetHE");
const HEADER_VERSION = 1;

let sodium: typeof _sodium;

export async function initRatchetCrypto() {
  await _sodium.ready;
  sodium = _sodium;
}

export type RatchetHeader = {
  dh: Uint8Array;
  pn: number;
  n: number;
};

export type EncryptedHeader = {
  nonce: Uint8Array;
  ciphertext: Uint8Array;
};

export type SkippedKeyStore = {
  count: (conversationId: string) => Promise<number>;
  put: (
    conversationId: string,
    hk: Uint8Array,
    n: number,
    mk: Uint8Array,
  ) => Promise<void>;
  take: (
    conversationId: string,
    hk: Uint8Array,
    n: number,
  ) => Promise<Uint8Array | null>;
  listHeaderKeys: (conversationId: string) => Promise<Uint8Array[]>;
};

export interface RatchetStateHE {
  DHRs: KeyPair;
  DHRr: Uint8Array | null;
  RK: Uint8Array;
  CKs: Uint8Array | null;
  CKr: Uint8Array | null;
  Ns: number;
  Nr: number;
  PN: number;
  HKs: Uint8Array | null;
  HKr: Uint8Array | null;
  NHKs: Uint8Array | null;
  NHKr: Uint8Array | null;
}

export function kdfCK(ck: Uint8Array): { ck: Uint8Array; mk: Uint8Array } {
  const mk = hmac(sha256, ck, new Uint8Array([0x01]));
  const nextCk = hmac(sha256, ck, new Uint8Array([0x02]));
  return { ck: nextCk, mk };
}

export function kdfRKHE(
  rk: Uint8Array,
  dhOut: Uint8Array,
): { rk: Uint8Array; ck: Uint8Array; nhk: Uint8Array } {
  const out = hkdf(sha256, dhOut, rk, INFO_RK, 96);
  return {
    rk: out.slice(0, 32),
    ck: out.slice(32, 64),
    nhk: out.slice(64, 96),
  };
}

export function ratchetInitAliceHE(
  sk: Uint8Array,
  bobDhPublicKey: Uint8Array,
  sharedHka: Uint8Array,
  sharedNhkb: Uint8Array,
): RatchetStateHE {
  const DHRs = generateCurveKeyPair();
  const dhOut = computeDH(DHRs.privateKey, bobDhPublicKey);
  const { rk, ck, nhk } = kdfRKHE(sk, dhOut);

  return {
    DHRs,
    DHRr: bobDhPublicKey,
    RK: rk,
    CKs: ck,
    CKr: null,
    Ns: 0,
    Nr: 0,
    PN: 0,
    HKs: sharedHka,
    HKr: null,
    NHKs: nhk,
    NHKr: sharedNhkb,
  };
}

export function ratchetInitBobHE(
  sk: Uint8Array,
  bobDhKeyPair: KeyPair,
  sharedHka: Uint8Array,
  sharedNhkb: Uint8Array,
): RatchetStateHE {
  return {
    DHRs: bobDhKeyPair,
    DHRr: null,
    RK: sk,
    CKs: null,
    CKr: null,
    Ns: 0,
    Nr: 0,
    PN: 0,
    HKs: null,
    HKr: null,
    NHKs: sharedNhkb,
    NHKr: sharedHka,
  };
}

function encodeHeader(header: RatchetHeader): Uint8Array {
  const buf = new Uint8Array(1 + 32 + 4 + 4);
  buf[0] = HEADER_VERSION;
  buf.set(header.dh, 1);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  dv.setUint32(33, header.pn, false);
  dv.setUint32(37, header.n, false);
  return buf;
}

function decodeHeader(bytes: Uint8Array): RatchetHeader {
  if (bytes.length !== 41 || bytes[0] !== HEADER_VERSION) {
    throw new Error("Invalid header");
  }
  const dh = bytes.slice(1, 33);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pn = dv.getUint32(33, false);
  const n = dv.getUint32(37, false);
  return { dh, pn, n };
}

function hencrypt(hk: Uint8Array, header: RatchetHeader): EncryptedHeader {
  const nonce = sodium.randombytes_buf(
    sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES,
  );
  const pt = encodeHeader(header);
  const ct = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
    pt,
    null,
    null,
    nonce,
    hk,
  );
  return { nonce, ciphertext: ct };
}

function hdecrypt(
  hk: Uint8Array | null,
  encHeader: EncryptedHeader,
): RatchetHeader | null {
  if (!hk) return null;
  try {
    const pt = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
      null,
      encHeader.ciphertext,
      null,
      encHeader.nonce,
      hk,
    );
    return decodeHeader(pt);
  } catch {
    return null;
  }
}

async function skipMessageKeysHE(
  conversationId: string,
  state: RatchetStateHE,
  until: number,
  store: SkippedKeyStore,
  maxSkip: number,
): Promise<void> {
  if (!state.CKr || !state.HKr) {
    if (until === 0) return;
    throw new Error("Receiver chain/header key not initialized");
  }

  if (until - state.Nr > maxSkip) {
    throw new Error("Too many skipped message keys");
  }

  while (state.Nr < until) {
    const { ck, mk } = kdfCK(state.CKr);
    state.CKr = ck;
    await store.put(conversationId, state.HKr, state.Nr, mk);
    state.Nr += 1;
    const count = await store.count(conversationId);
    if (count > maxSkip) {
      throw new Error("Skipped message key store overflow");
    }
  }
}

function dhRatchetHE(state: RatchetStateHE, header: RatchetHeader) {
  if (!state.DHRr) {
    state.DHRr = header.dh;
  }

  state.PN = state.Ns;
  state.Ns = 0;
  state.Nr = 0;
  state.DHRr = header.dh;

  if (!state.NHKr) throw new Error("Next receiving header key missing");
  state.HKr = state.NHKr;

  const dhOut1 = computeDH(state.DHRs.privateKey, state.DHRr);
  const { rk: rk1, ck: ck1, nhk: nhk1 } = kdfRKHE(state.RK, dhOut1);
  state.RK = rk1;
  state.CKr = ck1;
  state.NHKr = nhk1;

  if (!state.NHKs) throw new Error("Next sending header key missing");
  state.HKs = state.NHKs;

  state.DHRs = generateCurveKeyPair();
  const dhOut2 = computeDH(state.DHRs.privateKey, state.DHRr);
  const { rk: rk2, ck: ck2, nhk: nhk2 } = kdfRKHE(state.RK, dhOut2);
  state.RK = rk2;
  state.CKs = ck2;
  state.NHKs = nhk2;
}

export function ratchetEncryptHE(
  state: RatchetStateHE,
  plaintext: Uint8Array,
  ad: Uint8Array,
) {
  if (!state.CKs) throw new Error("Sender chain key not initialized");
  if (!state.HKs) throw new Error("Sending header key not initialized");

  const { ck, mk } = kdfCK(state.CKs);
  state.CKs = ck;

  const header: RatchetHeader = {
    dh: state.DHRs.publicKey,
    pn: state.PN,
    n: state.Ns,
  };

  const encHeader = hencrypt(state.HKs, header);
  const bodyNonce = sodium.randombytes_buf(
    sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES,
  );
  const bodyCiphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
    plaintext,
    concatBytes(ad, encHeader.ciphertext),
    null,
    bodyNonce,
    mk,
  );

  state.Ns += 1;

  return {
    encHeader,
    bodyNonce,
    bodyCiphertext,
  };
}

function decryptHeader(
  state: RatchetStateHE,
  encHeader: EncryptedHeader,
): { header: RatchetHeader; dhRatchet: boolean; usedHk: Uint8Array } {
  const header = hdecrypt(state.HKr, encHeader);
  if (header) {
    if (!state.HKr) throw new Error("Receiver header key missing");
    return { header, dhRatchet: false, usedHk: state.HKr };
  }
  const nextHeader = hdecrypt(state.NHKr, encHeader);
  if (nextHeader) {
    if (!state.NHKr) throw new Error("Next receiver header key missing");
    return { header: nextHeader, dhRatchet: true, usedHk: state.NHKr };
  }
  throw new Error("Header decryption failed");
}

export async function ratchetDecryptHE(
  conversationId: string,
  state: RatchetStateHE,
  encHeader: EncryptedHeader,
  bodyCiphertext: Uint8Array,
  bodyNonce: Uint8Array,
  ad: Uint8Array,
  store: SkippedKeyStore,
  maxSkip: number,
): Promise<Uint8Array> {
  const headerKeys = await store.listHeaderKeys(conversationId);
  for (const hk of headerKeys) {
    const header = hdecrypt(hk, encHeader);
    if (!header) continue;
    const mk = await store.take(conversationId, hk, header.n);
    if (!mk) continue;
    return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
      null,
      bodyCiphertext,
      concatBytes(ad, encHeader.ciphertext),
      bodyNonce,
      mk,
    );
  }

  const { header, dhRatchet: shouldRatchet } = decryptHeader(state, encHeader);

  if (shouldRatchet) {
    await skipMessageKeysHE(conversationId, state, header.pn, store, maxSkip);
    dhRatchetHE(state, header);
  }

  await skipMessageKeysHE(conversationId, state, header.n, store, maxSkip);
  if (!state.CKr) throw new Error("Receiver chain key not initialized");

  const { ck, mk } = kdfCK(state.CKr);
  state.CKr = ck;
  state.Nr += 1;

  return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
    null,
    bodyCiphertext,
    concatBytes(ad, encHeader.ciphertext),
    bodyNonce,
    mk,
  );
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
