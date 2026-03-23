import { describe, it, expect, beforeAll } from 'vitest';
import { 
  initCrypto, 
  generateIdentityKeyPair, 
  generateCurveKeyPair, 
  x3dhSender, 
  x3dhReceiver 
} from './x3dh';
import { initRatchetSender, initRatchetReceiver, ratchetEncrypt, ratchetDecrypt, initRatchetCrypto } from './ratchet';

describe('Crypto Module', () => {
  beforeAll(async () => {
    await initCrypto();
    await initRatchetCrypto();
  });

  it('should complete X3DH key agreement and derive same master secret', () => {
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
      recipientOPK.publicKey
    );

    // Receiver performs X3DH
    const { masterSecret: receiverSecret } = x3dhReceiver(
      recipientIK,
      recipientSPK,
      senderIK.publicKey,
      senderEK.publicKey,
      recipientOPK
    );

    expect(senderSecret).toEqual(receiverSecret);
  });

  it('should perform Double Ratchet encryption and decryption', () => {
    // 1. Initial X3DH to get shared secret
    const recipientIK = generateIdentityKeyPair();
    const recipientSPK = generateCurveKeyPair();
    const senderIK = generateIdentityKeyPair();

    const { masterSecret: senderSecret, senderEK } = x3dhSender(
      senderIK,
      recipientIK.publicKey,
      recipientSPK.publicKey
    );

    const { masterSecret: receiverSecret } = x3dhReceiver(
      recipientIK,
      recipientSPK,
      senderIK.publicKey,
      senderEK.publicKey
    );

    // 2. Init Ratchet
    const senderState = initRatchetSender(senderSecret, recipientSPK.publicKey);
    const receiverState = initRatchetReceiver(receiverSecret, recipientSPK);

    // 3. Encrypt message from Sender
    const plaintext = new TextEncoder().encode('Hello, World!');
    const ad = new Uint8Array();
    const { header, ciphertext, nonce } = ratchetEncrypt(senderState, plaintext, ad);

    // 4. Decrypt message at Receiver
    const decrypted = ratchetDecrypt(receiverState, header, ciphertext, nonce, ad);
    const decryptedText = new TextDecoder().decode(decrypted);

    expect(decryptedText).toBe('Hello, World!');
  });
});
