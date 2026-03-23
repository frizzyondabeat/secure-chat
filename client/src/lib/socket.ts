import { io } from 'socket.io-client';
import { useAuthStore } from '@/store/auth.store';
import { api } from './axios';
import { queryClient } from './query-client';
import { QUERY_KEYS } from './query-keys';

export const socket = io(import.meta.env.VITE_WS_URL || '/', {
  autoConnect: false,
  withCredentials: true,
  auth: (cb) => cb({ token: useAuthStore.getState().accessToken }),
});

socket.on('connect', async () => {
  try {
    // fetch all messages with status 'delivered' that arrived while offline
    const { data } = await api.get('/messages/missed');
    if (data.messages && data.messages.length > 0) {
      // Invalidate to trigger UI updates
      // Decryption will be handled by the chat component or a background worker
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CONVERSATIONS });
    }
  } catch (err) {
    console.error('Failed to fetch missed messages', err);
  }
});
