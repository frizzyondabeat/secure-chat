import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export interface QueuedMessage {
  id: string;            // local temp ID
  conversationId: string;
  ciphertext: string;
  plaintext: string;     // for UI display
  senderId: string;
  timestamp: number;
  retryCount: number;
}

interface ChatState {
  typingUsers: Record<string, boolean>; // conversationId → isTyping
  offlineQueue: QueuedMessage[];        // messages pending send while offline
  setTyping: (conversationId: string, isTyping: boolean) => void;
  enqueueMessage: (msg: QueuedMessage) => void;
  dequeueMessage: (id: string) => void;
  incrementRetry: (id: string) => void;
  clearQueue: () => void;
  getQueueForConversation: (conversationId: string) => QueuedMessage[];
}

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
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
      incrementRetry: (id) =>
        set((state) => ({
          offlineQueue: state.offlineQueue.map(msg =>
            msg.id === id ? { ...msg, retryCount: msg.retryCount + 1 } : msg
          )
        })),
      clearQueue: () => set({ offlineQueue: [] }),
      getQueueForConversation: (conversationId) => 
        get().offlineQueue.filter(msg => msg.conversationId === conversationId),
    }),
    {
      name: 'chat-offline-queue',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ offlineQueue: state.offlineQueue }),
    }
  )
);
