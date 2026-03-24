import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

interface AuthState {
  user: { id: string; username: string } | null;
  accessToken: string | null;
  setUser: (user: AuthState["user"]) => void;
  setAccessToken: (token: string) => void;
  logout: () => Promise<void>;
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
          const { api } = await import("@/lib/axios");
          await api.post("/auth/logout");
        } catch (err) {
          console.error("Logout API call failed", err);
        }

        // Only clear auth state on logout
        // DO NOT clear encryption keys, sessions, or message cache
        // Keys are tied to the device, not the login session (Signal/WhatsApp behavior)
        // This allows the user to log back in and see their message history
        set({ user: null, accessToken: null });
      },
    }),
    {
      name: "auth-storage",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
