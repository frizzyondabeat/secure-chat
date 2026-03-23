import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { KeyPair, generateCurveKeyPair, computeDH } from './x3dh';
import _sodium from 'libsodium-wrappers';

const INFO_RATchet = new TextEncoder().encode('DoubleRatchet');

let sodium: typeof _sodium;
export async function initRatchetCrypto() {
  await _sodium.ready;
  sodium = _sodium;
}

export function kdfRK(rk: Uint8Array, dhOut: Uint8Array): { rk: Uint8Array; ck: Uint8Array } {
  // Signal Double Ratchet specifies HKDF for the root chain
  const derived = hkdf(sha256, dhOut, rk, INFO_RATchet, 64);
  return {
    rk: derived.slice(0, 32),
    ck: derived.slice(32, 64)
  };
}

export function kdfCK(ck: Uint8Array): { ck: Uint8Array; mk: Uint8Array } {
  const mkInput = new Uint8Array([0x01]);
  const ckInput = new Uint8Array([0x02]);
  
  const mk = hmac(sha256, ck, mkInput);
  const nextCk = hmac(sha256, ck, ckInput);
  
  return { ck: nextCk, mk };
}

export interface RatchetState {
  DHs: KeyPair;
  DHr: Uint8Array | null;
  RK: Uint8Array;
  CKs: Uint8Array | null;
  CKr: Uint8Array | null;
  Ns: number;
  Nr: number;
  PN: number;
}

export function initRatchetSender(sk: Uint8Array, receiverPublicKey: Uint8Array): RatchetState {
  const DHs = generateCurveKeyPair();
  const dhOut = computeDH(DHs.privateKey, receiverPublicKey);
  const { rk, ck } = kdfRK(sk, dhOut);
  
  return {
    DHs,
    DHr: receiverPublicKey,
    RK: rk,
    CKs: ck,
    CKr: null,
    Ns: 0,
    Nr: 0,
    PN: 0
  };
}

export function initRatchetReceiver(sk: Uint8Array, receiverKeyPair: KeyPair): RatchetState {
  return {
    DHs: receiverKeyPair,
    DHr: null,
    RK: sk,
    CKs: null,
    CKr: null,
    Ns: 0,
    Nr: 0,
    PN: 0
  };
}

export function ratchetEncrypt(state: RatchetState, plaintext: Uint8Array, ad: Uint8Array) {
  if (!state.CKs) {
    throw new Error('Sender chain key not initialized');
  }
  const { ck, mk } = kdfCK(state.CKs);
  state.CKs = ck;
  
  const header = {
    dh: state.DHs.publicKey,
    n: state.Ns,
    pn: state.PN
  };
  
  state.Ns += 1;
  
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
    plaintext,
    ad,
    null,
    nonce,
    mk
  );
  
  return { header, ciphertext, nonce };
}

export function dhRatchet(state: RatchetState, headerDh: Uint8Array) {
  state.PN = state.Ns;
  state.Ns = 0;
  state.Nr = 0;
  state.DHr = headerDh;
  
  const dhOut1 = computeDH(state.DHs.privateKey, state.DHr);
  const { rk: rk1, ck: ck1 } = kdfRK(state.RK, dhOut1);
  state.RK = rk1;
  state.CKr = ck1;
  
  state.DHs = generateCurveKeyPair();
  const dhOut2 = computeDH(state.DHs.privateKey, state.DHr);
  const { rk: rk2, ck: ck2 } = kdfRK(state.RK, dhOut2);
  state.RK = rk2;
  state.CKs = ck2;
}

export function ratchetDecrypt(state: RatchetState, header: any, ciphertext: Uint8Array, nonce: Uint8Array, ad: Uint8Array) {
  // In a full implementation we should handle skipped keys
  if (state.DHr === null || !arraysEqual(state.DHr, header.dh)) {
    dhRatchet(state, header.dh);
  }
  
  if (!state.CKr) {
    throw new Error('Receiver chain key not initialized');
  }
  
  const { ck, mk } = kdfCK(state.CKr);
  state.CKr = ck;
  state.Nr += 1;
  
  const plaintext = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
    null,
    ciphertext,
    ad,
    nonce,
    mk
  );
  
  return plaintext;
}

function arraysEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
