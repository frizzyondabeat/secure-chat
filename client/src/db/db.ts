import Dexie, { Table } from "dexie";

export interface IdentityKeyRecord {
  id?: number;
  userId: string;
  keyPair: {
    publicKey: Uint8Array;
    privateKey: Uint8Array;
  };
}

export interface PreKeyRecord {
  id?: number;
  keyId: number;
  keyPair: {
    publicKey: Uint8Array;
    privateKey: Uint8Array;
  };
  used: boolean;
}

export interface SignedPreKeyRecord {
  id?: number;
  keyId: number;
  keyPair: {
    publicKey: Uint8Array;
    privateKey: Uint8Array;
  };
  signature: Uint8Array;
  createdAt: number;
}

export interface SessionRecord {
  conversationId: string;
  rootKey: Uint8Array;
  senderChainKey: Uint8Array;
  receiverChainKey: Uint8Array | null;
  sendRatchetKeyPair: {
    publicKey: Uint8Array;
    privateKey: Uint8Array;
  };
  receiverRatchetPublicKey: Uint8Array | null;
  sendCount: number;
  receiveCount: number;
  previousSendCount: number;
  updatedAt: number;
}

export interface SkippedKeyRecord {
  conversationId: string;
  ratchetKey: string; // Base64 or Hex encoded public key
  messageIndex: number;
  messageKey: Uint8Array;
}

export interface MessageRecord {
  id?: number;
  conversationId: string;
  messageId: string;
  senderId: string;
  plaintext: string;
  timestamp: number;
  status: "pending" | "sending" | "sent" | "delivered" | "read" | "error";
  decryptedAt?: number;
  ciphertextHash?: string;
  replyToId?: string;
  reactions?: Record<string, string[]>; // emoji -> array of userIds
}

export class AppDB extends Dexie {
  identityKeys!: Table<IdentityKeyRecord>;
  preKeys!: Table<PreKeyRecord>;
  signedPreKeys!: Table<SignedPreKeyRecord>;
  sessions!: Table<SessionRecord>;
  skippedKeys!: Table<SkippedKeyRecord>;
  messages!: Table<MessageRecord>;

  constructor() {
    super("SignalDB");
    this.version(1).stores({
      identityKeys: "++id, userId",
      preKeys: "++id, keyId, used",
      signedPreKeys: "++id, keyId, createdAt",
      sessions: "&conversationId, updatedAt",
      skippedKeys: "[conversationId+ratchetKey+messageIndex]",
      messages: "++id, conversationId, timestamp, status",
    });

    this.version(2).stores({
      identityKeys: "++id, userId",
      preKeys: "++id, keyId, used",
      signedPreKeys: "++id, keyId, createdAt",
      sessions: "&conversationId, updatedAt",
      skippedKeys: "[conversationId+ratchetKey+messageIndex]",
      messages: "++id, &messageId, conversationId, timestamp, status",
    });

    this.version(3).stores({
      identityKeys: "++id, userId",
      preKeys: "++id, keyId, used",
      signedPreKeys: "++id, keyId, createdAt",
      sessions: "&conversationId, updatedAt",
      skippedKeys: "[conversationId+ratchetKey+messageIndex]",
      messages:
        "++id, &messageId, conversationId, timestamp, status, ciphertextHash",
    });

    this.version(4).stores({
      identityKeys: "++id, userId",
      preKeys: "++id, keyId, used",
      signedPreKeys: "++id, keyId, createdAt",
      sessions: "&conversationId, updatedAt",
      skippedKeys: "[conversationId+ratchetKey+messageIndex]",
      messages:
        "++id, &messageId, conversationId, timestamp, status, ciphertextHash, replyToId",
    });
  }
}

export const db = new AppDB();
