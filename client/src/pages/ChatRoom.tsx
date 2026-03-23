import { useEffect, useState, useRef } from "react";
import { useParams, Link } from "react-router-dom";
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
import { motion, AnimatePresence } from "motion/react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { MotionButton } from "@/components/ui/button";
import { Info, ArrowUp, ChevronLeft } from "lucide-react";
import { MessageBubble } from "@/components/chat/message-bubble";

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

  const {
    data: messages = [],
    refetch,
    isLoading: isMessagesLoading,
  } = useQuery({
    queryKey: QUERY_KEYS.MESSAGES(cid),
    queryFn: async () => {
      const { data } = await api.get(`/messages/${cid}`);
      const messageList = Array.isArray(data) ? data : data?.messages || [];
      const asc = (messageList as any[]).slice().reverse();

      if (!user?.id) return asc;

      // First, get all messages currently in Dexie for this conversation
      const localMessages = await db.messages
        .where("conversationId")
        .equals(cid)
        .toArray();

      // Create a map of server message IDs for fast lookup
      const serverMessageIds = new Set(asc.map((m) => m.id));

      // Find local messages (like optimistic ones) that aren't from the server yet
      const pendingLocalMessages = localMessages.filter(
        (m) =>
          !serverMessageIds.has(m.messageId) &&
          (m.status === "sending" || m.status === "error"),
      );

      const out: any[] = [];

      // Add server messages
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

        // If we ALREADY have this exact message ID in Dexie, trust the plaintext we have
        if (
          cached &&
          cached.plaintext &&
          cached.plaintext !== "[Unable to decrypt]"
        ) {
          out.push({
            ...msg,
            plaintext: cached.plaintext,
          });
          continue;
        }

        try {
          // If I am the sender, I should NOT try to decrypt my own message payload using E2EE
          // It should already be cached in Dexie via handleSend.
          if (msg.senderId === user.id) {
            out.push({
              ...msg,
              plaintext: "[Waiting for sync...]", // Fallback if the local device cleared its cache but sees its own message
            });
            continue;
          }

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

      // Add pending local messages to the output
      for (const pendingMsg of pendingLocalMessages) {
        out.push({
          id: pendingMsg.messageId,
          conversationId: pendingMsg.conversationId,
          senderId: pendingMsg.senderId,
          plaintext: pendingMsg.plaintext,
          timestamp: pendingMsg.timestamp,
          status: pendingMsg.status,
        });
      }

      // Sort combined array by timestamp ascending (or descending initially if needed)
      const sorted = out.sort((a, b) => a.timestamp - b.timestamp);

      const uniqueMessages = [];
      const seenMessageIds = new Set();
      const mySeenPayloads = new Set();

      // Process server messages first to establish truth
      for (const m of sorted) {
        if (!m.id.toString().startsWith("temp-")) {
          if (!seenMessageIds.has(m.id)) {
            uniqueMessages.push(m);
            seenMessageIds.add(m.id);
            if (m.senderId === user.id && m.plaintext) {
              mySeenPayloads.add(m.plaintext);
            }
          }
        }
      }

      // Then append temp messages ONLY if they don't match a payload we already have
      for (const m of sorted) {
        if (m.id.toString().startsWith("temp-")) {
          if (m.senderId === user.id && !mySeenPayloads.has(m.plaintext)) {
            uniqueMessages.push(m);
            mySeenPayloads.add(m.plaintext);
          }
        }
      }

      // Return in chronological order
      return uniqueMessages.sort((a, b) => a.timestamp - b.timestamp);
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
    const plaintextToStore = input.trim();
    if (!plaintextToStore || !cid) return;
    if (!user?.id) return;
    const recipientId = conversation?.participant?.id;
    if (!recipientId) return;

    // Clear input immediately so the UI feels responsive
    setInput("");

    // Clear typing indicators
    socket.emit("typing", { conversationId: cid, isTyping: false });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);

    // Generate a temporary unique ID for optimistic UI
    const tempMessageId = `temp-${Date.now()}`;

    try {
      // 1. Instantly write to Dexie as "sending"
      await db.messages.put({
        conversationId: cid,
        messageId: tempMessageId,
        senderId: user.id,
        plaintext: plaintextToStore,
        timestamp: Date.now(),
        status: "sending",
      } as any);

      // Force UI to show the sending bubble
      refetch();

      // 2. Perform the heavy E2E encryption
      const ciphertext = await encryptMessageForConversation({
        conversationId: cid,
        senderId: user.id,
        recipientId,
        plaintext: plaintextToStore,
      });

      const payload = {
        conversationId: cid,
        ciphertext,
        timestamp: Date.now(),
      };

      // 3. Emit via socket
      socket.emit("sendMessage", payload, async (response: any) => {
        if (response && response.success && response.messageId) {
          // Replace temp message with actual server confirmed message
          await db.messages.delete(tempMessageId);
          // Wait briefly to allow the optimistic query deduplication to resolve cleanly
          await db.messages.put({
            conversationId: cid,
            messageId: response.messageId,
            senderId: user.id,
            plaintext: plaintextToStore,
            timestamp: Date.now(),
            status: "sent",
          } as any);
          refetch();
        } else {
          // Mark as error if server rejected it
          await db.messages.update(tempMessageId, { status: "error" });
          refetch();
        }
      });
    } catch (err) {
      console.error("Encryption or send failed:", err);
      // Mark as error if encryption failed
      await db.messages.update(tempMessageId, { status: "error" });
      refetch();
    }
  };

  return (
    <div className="flex flex-col h-full bg-background relative">
      {/* Header */}
      <div className="px-4 py-2 border-b border-border bg-background/80 backdrop-blur-md z-10 flex items-center justify-between sticky top-0 h-14">
        <Link
          to="/"
          className="text-primary hover:text-primary/80 flex items-center -ml-2"
        >
          <ChevronLeft className="w-6 h-6" />
          <span className="hidden md:inline text-[15px]">Back</span>
        </Link>

        <div className="flex flex-col items-center absolute left-1/2 -translate-x-1/2">
          <Avatar size="sm" className="mb-0.5 size-7">
            <AvatarFallback
              name={conversation?.participant?.username || "Unknown"}
              className="text-[10px]"
            />
          </Avatar>
          <div className="flex flex-col items-center">
            <h3 className="font-medium text-[11px] leading-none">
              {conversation?.participant?.username || "Loading..."}
            </h3>
          </div>
        </div>

        <MotionButton
          variant="ghost"
          size="icon"
          className="text-primary hover:bg-transparent hover:text-primary/80"
        >
          <Info className="w-5 h-5" />
        </MotionButton>
      </div>

      {/* Message List */}
      <ScrollArea className="flex-1 px-4 py-6">
        <div className="flex flex-col max-w-3xl mx-auto pb-4">
          {isMessagesLoading ? (
            <div className="space-y-6">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className={`flex ${i % 2 === 0 ? "justify-end" : "justify-start"}`}
                >
                  <div className="flex flex-col gap-2 max-w-[65%] w-full">
                    <Skeleton className="h-16 w-full rounded-2xl" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <AnimatePresence initial={false}>
              {messages.map((msg: any, i: number) => {
                const isMine = msg.senderId === user?.id;
                const displayText = msg.plaintext ?? "[Encrypted]";
                const prevMsg = i > 0 ? messages[i - 1] : null;
                const isConsecutive =
                  prevMsg &&
                  prevMsg.senderId === msg.senderId &&
                  msg.timestamp - prevMsg.timestamp < 60000;

                return (
                  <MessageBubble
                    key={msg.id}
                    id={msg.id}
                    isMine={isMine}
                    text={displayText}
                    timestamp={msg.timestamp}
                    status={msg.status}
                    isConsecutive={isConsecutive}
                  />
                );
              })}
            </AnimatePresence>
          )}

          {/* Typing Indicator */}
          <AnimatePresence>
            {isRemoteTyping && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  scale: 0.9,
                  transition: { duration: 0.15 },
                }}
                className="flex justify-start mt-3"
              >
                <div className="bg-[var(--bubble-received)] text-foreground rounded-2xl rounded-bl-sm px-4 py-3 flex items-center gap-1.5 h-10 w-16">
                  {[0, 1, 2].map((i) => (
                    <motion.div
                      key={i}
                      className="w-1.5 h-1.5 bg-muted-foreground rounded-full"
                      animate={{ y: [0, -6, 0] }}
                      transition={{
                        repeat: Infinity,
                        duration: 0.6,
                        delay: i * 0.15,
                        ease: "easeInOut",
                      }}
                    />
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </ScrollArea>

      {/* Input Area */}
      <div className="p-3 bg-background/80 backdrop-blur-xl border-t border-border">
        <form
          className="flex items-end gap-2 max-w-3xl mx-auto"
          onSubmit={(e) => {
            e.preventDefault();
            // Allow submission on Enter without shift
            handleSend(e);
          }}
        >
          <div className="relative flex-1 flex items-end bg-muted border border-border/50 rounded-3xl p-1 shadow-sm">
            <Textarea
              value={input}
              onChange={(e) => handleInputChange(e as any)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend(e as any);
                }
              }}
              placeholder="iMessage"
              className="min-h-[32px] max-h-[120px] resize-none bg-transparent border-none focus-visible:ring-0 px-3 py-1.5 scrollbar-thin text-[15px]"
              rows={1}
            />
            <AnimatePresence>
              {input.trim() && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.5 }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    transition: { type: "spring", stiffness: 400, damping: 20 },
                  }}
                  exit={{ opacity: 0, scale: 0.5 }}
                  className="shrink-0 mr-1 mb-1"
                >
                  <MotionButton
                    type="submit"
                    variant="send"
                    size="icon"
                    className="h-7 w-7 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground flex items-center justify-center p-0"
                    disabled={!input.trim()}
                    onClick={(e) => {
                      e.preventDefault();
                      handleSend(e as any);
                    }}
                  >
                    <ArrowUp className="w-4 h-4 stroke-[3]" />
                  </MotionButton>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </form>
      </div>
    </div>
  );
}
