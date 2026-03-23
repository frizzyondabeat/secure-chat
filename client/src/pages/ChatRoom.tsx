import { useEffect, useState, useRef } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/axios";
import { QUERY_KEYS } from "@/lib/query-keys";
import { socket } from "@/lib/socket";
import { useAuthStore } from "@/store/auth.store";
import { db } from "@/db/db";
import {
  decryptMessageForConversation,
  encryptMessageForConversation,
} from "@/crypto/e2ee";

export default function ChatRoom() {
  const { conversationId } = useParams();
  const cid = conversationId ?? "";
  const [input, setInput] = useState("");
  const [isRemoteTyping, setIsRemoteTyping] = useState(false);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const user = useAuthStore((s) => s.user);

  const { data: conversation } = useQuery({
    queryKey: QUERY_KEYS.CONVERSATION(cid),
    queryFn: async () => {
      const { data } = await api.get(`/conversations/${cid}`);
      return data;
    },
    enabled: !!cid,
  });

  const { data: messages = [], refetch } = useQuery({
    queryKey: QUERY_KEYS.MESSAGES(cid),
    queryFn: async () => {
      const { data } = await api.get(`/messages/${cid}`);
      const asc = (data.messages as any[]).slice().reverse();

      if (!user?.id) return asc;

      const out: any[] = [];
      for (const msg of asc) {
        const rawCiphertext: string = msg.ciphertext;

        if (
          typeof rawCiphertext === "string" &&
          rawCiphertext.startsWith("encrypted(")
        ) {
          const match = rawCiphertext.match(/^encrypted\((.*)\)$/);
          const plaintext = match ? match[1] : "[Legacy message]";
          await db.messages.put({
            conversationId: cid,
            messageId: msg.id,
            senderId: msg.senderId,
            plaintext,
            timestamp: new Date(msg.timestamp).getTime(),
            status: msg.status,
          } as any);
          out.push({
            ...msg,
            plaintext,
          });
          continue;
        }

        if (
          typeof rawCiphertext === "string" &&
          !rawCiphertext.startsWith("dr1:") &&
          !rawCiphertext.trim().startsWith("{")
        ) {
          const plaintext = "[Unsupported ciphertext]";
          await db.messages.put({
            conversationId: cid,
            messageId: msg.id,
            senderId: msg.senderId,
            plaintext,
            timestamp: new Date(msg.timestamp).getTime(),
            status: msg.status,
          } as any);
          out.push({
            ...msg,
            plaintext,
          });
          continue;
        }

        const cached = await db.messages
          .where("messageId")
          .equals(msg.id)
          .first();

        if (cached) {
          out.push({
            ...msg,
            plaintext: cached.plaintext,
          });
          continue;
        }

        try {
          const plaintext = await decryptMessageForConversation({
            conversationId: cid,
            myUserId: user.id,
            senderId: msg.senderId,
            ciphertext: rawCiphertext,
          });

          await db.messages.put({
            conversationId: cid,
            messageId: msg.id,
            senderId: msg.senderId,
            plaintext,
            timestamp: new Date(msg.timestamp).getTime(),
            status: msg.status,
          } as any);

          out.push({
            ...msg,
            plaintext,
          });
        } catch (e: any) {
          const reason = typeof e?.message === "string" ? e.message : "";
          const plaintext =
            reason.includes("Missing prekey data") ||
            reason.includes("Session missing")
              ? "[Cannot decrypt old messages. Send a new message to re-establish E2EE.]"
              : "[Unable to decrypt]";

          out.push({
            ...msg,
            plaintext,
          });
        }
      }

      return out;
    },
    enabled: !!cid,
  });

  useEffect(() => {
    if (!cid) return;

    const handleReceiveMessage = (msg: any) => {
      if (msg.conversationId === cid) {
        setIsRemoteTyping(false);
        refetch();
      }
    };

    const handleTyping = (data: any) => {
      if (data.conversationId === cid && data.userId !== user?.id) {
        setIsRemoteTyping(data.isTyping);
      }
    };

    socket.on("receiveMessage", handleReceiveMessage);
    socket.on("typing", handleTyping);

    // Mark as read when entering room
    api.post(`/messages/${cid}/read`).catch(console.error);

    return () => {
      socket.off("receiveMessage", handleReceiveMessage);
      socket.off("typing", handleTyping);
    };
  }, [cid, refetch, user?.id]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInput(e.target.value);

    if (!cid) return;

    socket.emit("typing", { conversationId: cid, isTyping: true });

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    typingTimeoutRef.current = setTimeout(() => {
      socket.emit("typing", { conversationId: cid, isTyping: false });
    }, 2000);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !cid) return;
    if (!user?.id) return;
    const recipientId = conversation?.participant?.id;
    if (!recipientId) return;

    const plaintextToStore = input;

    const ciphertext = await encryptMessageForConversation({
      conversationId: cid,
      senderId: user.id,
      recipientId,
      plaintext: input,
    });

    const payload = {
      conversationId: cid,
      ciphertext,
      timestamp: Date.now(),
    };

    socket.emit("sendMessage", payload, (response: any) => {
      if (response && response.success) {
        if (response.messageId) {
          db.messages.put({
            conversationId: cid,
            messageId: response.messageId,
            senderId: user.id,
            plaintext: plaintextToStore,
            timestamp: Date.now(),
            status: "sent",
          } as any);
        }
        refetch();
      }
    });

    setInput("");
    socket.emit("typing", { conversationId: cid, isTyping: false });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-zinc-200 bg-white shadow-sm z-10">
        <h3 className="font-medium">
          {conversation?.participant?.username || "Conversation"}
        </h3>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-zinc-50">
        {messages.map((msg: any) => {
          const isMine = msg.senderId === user?.id;
          const displayText = msg.plaintext ?? "[Encrypted]";

          return (
            <div
              key={msg.id}
              className={`flex ${isMine ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[70%] rounded-lg p-3 ${
                  isMine
                    ? "bg-blue-600 text-white rounded-br-none"
                    : "bg-white border border-zinc-200 rounded-bl-none"
                }`}
              >
                <p className="text-sm break-words">{displayText}</p>
                <span
                  className={`text-[10px] mt-1 block ${isMine ? "text-blue-100" : "text-zinc-400"}`}
                >
                  {new Date(msg.timestamp).toLocaleTimeString()}
                </span>
              </div>
            </div>
          );
        })}
        {isRemoteTyping && (
          <div className="flex justify-start">
            <div className="bg-white border border-zinc-200 rounded-lg p-3 rounded-bl-none flex gap-1 items-center h-10 shadow-sm">
              <div className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
              <div className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
              <div className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce"></div>
            </div>
          </div>
        )}
      </div>

      <div className="p-4 bg-white border-t border-zinc-200">
        <form onSubmit={handleSend} className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={handleInputChange}
            className="flex-1 border border-zinc-300 rounded-full px-4 py-2 focus:outline-none focus:border-blue-500"
            placeholder="Type a secure message..."
          />
          <button
            type="submit"
            className="bg-blue-600 text-white rounded-full px-6 py-2 font-medium hover:bg-blue-700 transition-colors"
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
