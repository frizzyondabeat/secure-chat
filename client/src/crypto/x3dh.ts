import _sodium from 'libsodium-wrappers';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

export interface KeyPair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

export interface IdentityKeyPair extends KeyPair {}

let sodium: typeof _sodium;

export async function initCrypto() {
  await _sodium.ready;
  sodium = _sodium;
}

export function generateIdentityKeyPair(): IdentityKeyPair {
  const kp = sodium.crypto_sign_keypair();
  return { publicKey: kp.publicKey, privateKey: kp.privateKey };
}

export function generateCurveKeyPair(): KeyPair {
  const kp = sodium.crypto_box_keypair();
  return { publicKey: kp.publicKey, privateKey: kp.privateKey };
}

export function sign(privateKey: Uint8Array, message: Uint8Array): Uint8Array {
  return sodium.crypto_sign_detached(message, privateKey);
}

export function verifySignature(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  return sodium.crypto_sign_verify_detached(signature, message, publicKey);
}

export function computeDH(privateKey: Uint8Array, publicKey: Uint8Array): Uint8Array {
  return sodium.crypto_scalarmult(privateKey, publicKey);
}

export function identityToCurve(keyPair: IdentityKeyPair): KeyPair {
  return {
    publicKey: sodium.crypto_sign_ed25519_pk_to_curve25519(keyPair.publicKey),
    privateKey: sodium.crypto_sign_ed25519_sk_to_curve25519(keyPair.privateKey)
  };
}

export function identityPkToCurve(publicKey: Uint8Array): Uint8Array {
  return sodium.crypto_sign_ed25519_pk_to_curve25519(publicKey);
}

export function x3dhSender(
  senderIK: IdentityKeyPair,
  recipientIKPub: Uint8Array,
  recipientSPKPub: Uint8Array,
  recipientOPKPub?: Uint8Array
) {
  const senderEK = generateCurveKeyPair();
  
  const senderIKCurve = identityToCurve(senderIK);
  const recipientIKCurvePub = identityPkToCurve(recipientIKPub);

  const dh1 = computeDH(senderIKCurve.privateKey, recipientSPKPub);
  const dh2 = computeDH(senderEK.privateKey, recipientIKCurvePub);
  const dh3 = computeDH(senderEK.privateKey, recipientSPKPub);
  
  let dh4 = new Uint8Array(0);
  if (recipientOPKPub) {
    dh4 = computeDH(senderEK.privateKey, recipientOPKPub) as any;
  }

  const secretLength = dh1.length + dh2.length + dh3.length + dh4.length;
  const km = new Uint8Array(secretLength);
  let offset = 0;
  km.set(dh1, offset); offset += dh1.length;
  km.set(dh2, offset); offset += dh2.length;
  km.set(dh3, offset); offset += dh3.length;
  if (dh4.length > 0) {
    km.set(dh4, offset);
  }

  const salt = new Uint8Array(32);
  salt.fill(0); // Standard X3DH usually uses 0s or a specific salt
  const info = new TextEncoder().encode('X3DH');
  
  const masterSecret = hkdf(sha256, km, salt, info, 32);
  
  return { masterSecret, senderEK };
}

export function x3dhReceiver(
  recipientIK: IdentityKeyPair,
  recipientSPK: KeyPair,
  senderIKPub: Uint8Array,
  senderEKPub: Uint8Array,
  recipientOPK?: KeyPair
) {
  const recipientIKCurve = identityToCurve(recipientIK);
  const senderIKCurvePub = identityPkToCurve(senderIKPub);

  const dh1 = computeDH(recipientSPK.privateKey, senderIKCurvePub);
  const dh2 = computeDH(recipientIKCurve.privateKey, senderEKPub);
  const dh3 = computeDH(recipientSPK.privateKey, senderEKPub);
  
  let dh4 = new Uint8Array(0);
  if (recipientOPK) {
    dh4 = computeDH(recipientOPK.privateKey, senderEKPub) as any;
  }

  const secretLength = dh1.length + dh2.length + dh3.length + dh4.length;
  const km = new Uint8Array(secretLength);
  let offset = 0;
  km.set(dh1, offset); offset += dh1.length;
  km.set(dh2, offset); offset += dh2.length;
  km.set(dh3, offset); offset += dh3.length;
  if (dh4.length > 0) {
    km.set(dh4, offset);
  }

  const salt = new Uint8Array(32);
  salt.fill(0);
  const info = new TextEncoder().encode('X3DH');
  
  const masterSecret = hkdf(sha256, km, salt, info, 32);
  
  return { masterSecret };
}
