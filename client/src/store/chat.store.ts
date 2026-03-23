import { create } from 'zustand';

export interface QueuedMessage {
  id: string;            // local temp ID
  conversationId: string;
  ciphertext: string;
  timestamp: number;
}

interface ChatState {
  typingUsers: Record<string, boolean>; // conversationId → isTyping
  offlineQueue: QueuedMessage[];        // messages pending send while offline
  setTyping: (conversationId: string, isTyping: boolean) => void;
  enqueueMessage: (msg: QueuedMessage) => void;
  dequeueMessage: (id: string) => void;
}

export const useChatStore = create<ChatState>((set) => ({
  typingUsers: {},
  offlineQueue: [],
  setTyping: (conversationId, isTyping) => 
    set((state) => ({
      typingUsers: {
        ...state.typingUsers,
        [conversationId]: isTyping
      }
    })),
  enqueueMessage: (msg) => 
    set((state) => ({
      offlineQueue: [...state.offlineQueue, msg]
    })),
  dequeueMessage: (id) => 
    set((state) => ({
      offlineQueue: state.offlineQueue.filter(msg => msg.id !== id)
    })),
}));
