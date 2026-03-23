import { db } from '@/db/db';
import { fromBase64, toBase64 } from '@/crypto/base64';
import type { SkippedKeyStore } from '@/crypto/ratchet';

export const MAX_SKIP = 1000;

export const skippedKeyStore: SkippedKeyStore = {
  async count(conversationId) {
    return db.skippedKeys.where('conversationId').equals(conversationId).count();
  },
  async put(conversationId, hk, n, mk) {
    await db.skippedKeys.put({
      conversationId,
      ratchetKey: toBase64(hk),
      messageIndex: n,
      messageKey: mk,
    });
  },
  async take(conversationId, hk, n) {
    const key = toBase64(hk);
    const rec = await db.skippedKeys
      .where('[conversationId+ratchetKey+messageIndex]')
      .equals([conversationId, key, n])
      .first();

    if (!rec) return null;
    await db.skippedKeys
      .where('[conversationId+ratchetKey+messageIndex]')
      .equals([conversationId, key, n])
      .delete();

    return rec.messageKey;
  },
  async listHeaderKeys(conversationId) {
    const recs = await db.skippedKeys.where('conversationId').equals(conversationId).toArray();
    const uniq = new Set<string>();
    for (const r of recs) uniq.add(r.ratchetKey);
    return [...uniq].map(fromBase64);
  },
};

