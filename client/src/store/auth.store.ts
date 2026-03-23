import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { db } from '@/db/db';

interface AuthState {
  user: { id: string; username: string } | null;
  accessToken: string | null;
  setUser: (user: AuthState['user']) => void;
  setAccessToken: (token: string) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      setUser: (user) => set({ user }),
      setAccessToken: (accessToken) => set({ accessToken }),
      logout: async () => {
        try {
          const { api } = await import('@/lib/axios');
          await api.post('/auth/logout');
        } catch (err) {
          console.error('Logout API call failed', err);
        }

        set({ user: null, accessToken: null });
        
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
      },
    }),
    {
      name: 'auth-storage',
      storage: createJSONStorage(() => localStorage),
    }
  )
);
