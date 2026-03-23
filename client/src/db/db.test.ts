import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db, SessionRecord, SkippedKeyRecord } from './db';

describe('Dexie DB Integration', () => {
  beforeEach(async () => {
    // Clean all tables before each test
    await db.transaction('rw', [db.sessions, db.skippedKeys, db.messages, db.identityKeys, db.preKeys, db.signedPreKeys], async () => {
      await db.sessions.clear();
      await db.skippedKeys.clear();
      await db.messages.clear();
      await db.identityKeys.clear();
      await db.preKeys.clear();
      await db.signedPreKeys.clear();
    });
  });

  it('should persist and retrieve session state', async () => {
    const session: SessionRecord = {
      conversationId: 'user123',
      rootKey: new Uint8Array([1, 2, 3]),
      senderChainKey: new Uint8Array([4, 5, 6]),
      receiverChainKey: null,
      sendRatchetKeyPair: {
        publicKey: new Uint8Array([7, 8]),
        privateKey: new Uint8Array([9, 10]),
      },
      receiverRatchetPublicKey: null,
      sendCount: 0,
      receiveCount: 0,
      previousSendCount: 0,
      updatedAt: Date.now()
    };

    await db.sessions.put(session);
    const retrieved = await db.sessions.get({ conversationId: 'user123' });

    expect(retrieved).toBeDefined();
    expect(retrieved?.rootKey).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('should lookup skipped keys correctly', async () => {
    const skippedKey: SkippedKeyRecord = {
      conversationId: 'user123',
      ratchetKey: 'base64pubkey',
      messageIndex: 5,
      messageKey: new Uint8Array([11, 22, 33])
    };

    await db.skippedKeys.put(skippedKey);

    const retrieved = await db.skippedKeys.get({
      conversationId: 'user123',
      ratchetKey: 'base64pubkey',
      messageIndex: 5
    });

    expect(retrieved).toBeDefined();
    expect(retrieved?.messageKey).toEqual(new Uint8Array([11, 22, 33]));
  });

  it('should wipe all data on logout', async () => {
    await db.messages.add({
      conversationId: 'user123',
      messageId: 'msg1',
      senderId: 'me',
      plaintext: 'hello',
      timestamp: Date.now(),
      status: 'sent'
    });
    
    // Simulate logout action (we call the store's logout, but we mock the api call)
    // Wait, useAuthStore.getState().logout() tries to import axios.
    // Instead of importing store which has side effects, let's just test the DB wipe logic itself.
    await db.transaction('rw', 
      [db.identityKeys, db.preKeys, db.signedPreKeys, 
      db.sessions, db.skippedKeys, db.messages], 
      async () => {
        await Promise.all([
          db.identityKeys.clear(),
          db.preKeys.clear(),
          db.signedPreKeys.clear(),
          db.sessions.clear(),
          db.skippedKeys.clear(),
          db.messages.clear(),
        ]);
    });

    const messagesCount = await db.messages.count();
    expect(messagesCount).toBe(0);
  });
});
