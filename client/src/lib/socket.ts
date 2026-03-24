import { io } from "socket.io-client";
import { useAuthStore } from "@/store/auth.store";
import { useChatStore } from "@/store/chat.store";
import { db } from "@/db/db";
import { api } from "./axios";
import { queryClient } from "./query-client";
import { QUERY_KEYS } from "./query-keys";

export const socket = io(import.meta.env.VITE_WS_URL || "/", {
  autoConnect: false,
  withCredentials: true,
  auth: (cb) => cb({ token: useAuthStore.getState().accessToken }),
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
});

const MAX_RETRY_COUNT = 3;

async function processOfflineQueue() {
  const { offlineQueue, dequeueMessage, incrementRetry } =
    useChatStore.getState();

  if (offlineQueue.length === 0) return;

  console.log(`Processing ${offlineQueue.length} queued messages`);

  for (const msg of offlineQueue) {
    if (msg.retryCount >= MAX_RETRY_COUNT) {
      console.log(`Message ${msg.id} exceeded max retries, marking as failed`);
      // Update Dexie to mark as error
      await db.messages
        .where("messageId")
        .equals(msg.id)
        .modify({ status: "error" });
      dequeueMessage(msg.id);
      continue;
    }

    incrementRetry(msg.id);

    try {
      await new Promise<void>((resolve, reject) => {
        socket.emit(
          "sendMessage",
          {
            conversationId: msg.conversationId,
            ciphertext: msg.ciphertext,
            timestamp: msg.timestamp,
          },
          async (response: any) => {
            if (response && response.success && response.messageId) {
              // Update Dexie: remove temp message and add real one
              await db.messages.where("messageId").equals(msg.id).delete();
              await db.messages.put({
                conversationId: msg.conversationId,
                messageId: response.messageId,
                senderId: msg.senderId,
                plaintext: msg.plaintext,
                timestamp: msg.timestamp,
                status: "sent",
                decryptedAt: msg.timestamp,
              } as any);

              dequeueMessage(msg.id);
              console.log(
                `Message ${msg.id} sent successfully as ${response.messageId}`,
              );
              resolve();
            } else {
              reject(new Error("Server rejected message"));
            }
          },
        );

        // Timeout after 10 seconds
        setTimeout(() => reject(new Error("Timeout")), 10000);
      });
    } catch (err) {
      console.error(`Failed to send queued message ${msg.id}:`, err);
      // Will retry on next reconnect
    }
  }

  // Refresh UI
  queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CONVERSATIONS });
}

socket.on("connect", async () => {
  console.log("Socket connected");
  try {
    // fetch all messages with status 'delivered' that arrived while offline
    const { data } = await api.get("/messages/missed");
    if (data.messages && data.messages.length > 0) {
      // Invalidate to trigger UI updates
      // Decryption will be handled by the chat component
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CONVERSATIONS });

      // Also invalidate any active message queries to refresh decryption
      const conversationIds = new Set<string>(
        data.messages.map((m: any) => m.conversationId),
      );
      for (const cid of conversationIds) {
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.MESSAGES(cid) });
      }
    }

    // Process any pending messages in the offline queue
    await processOfflineQueue();
  } catch (err) {
    console.error("Failed to fetch missed messages", err);
  }
});

socket.on("disconnect", (reason) => {
  console.log("Socket disconnected:", reason);
});

socket.on("connect_error", (error) => {
  console.error("Socket connection error:", error.message);
});
