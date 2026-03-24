import { useEffect, useState, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/axios";
import { QUERY_KEYS } from "@/lib/query-keys";
import { socket } from "@/lib/socket";
import { useAuthStore } from "@/store/auth.store";
import { useChatStore } from "@/store/chat.store";
import { db } from "@/db/db";
import {
  decryptMessageForConversation,
  encryptMessageForConversation,
} from "@/crypto/e2ee";
import { motion, AnimatePresence } from "motion/react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { MotionButton } from "@/components/ui/button";
import { Info, ArrowUp, ChevronLeft, Smile, X } from "lucide-react";
import { MessageBubble } from "@/components/chat/message-bubble";
import EmojiPicker, { Theme, EmojiStyle } from "emoji-picker-react";

export function parseMessagePayload(rawText: string) {
  if (!rawText) return { text: "", replyToId: undefined };
  try {
    if (rawText.startsWith("{") && rawText.endsWith("}")) {
      const parsed = JSON.parse(rawText);
      if (parsed.text !== undefined) {
        return { text: parsed.text, replyToId: parsed.replyToId };
      }
    }
  } catch {
    // ignore
  }
  return { text: rawText, replyToId: undefined };
}

export default function ChatRoom() {
  const { conversationId } = useParams();
  const cid = conversationId ?? "";
  const [input, setInput] = useState("");
  const [isRemoteTyping, setIsRemoteTyping] = useState(false);
  const [replyingTo, setReplyingTo] = useState<any>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const queryClient = useQueryClient();
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const user = useAuthStore((s) => s.user);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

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

      // Create maps for fast lookup
      const localMessageMap = new Map(
        localMessages.map((m) => [m.messageId, m]),
      );
      const serverMessageIds = new Set(asc.map((m) => m.id));

      // Find local messages (like optimistic ones) that aren't from the server yet
      const pendingLocalMessages = localMessages.filter(
        (m) =>
          !serverMessageIds.has(m.messageId) &&
          (m.status === "sending" || m.status === "error"),
      );

      const out: any[] = [];

      // Process server messages
      for (const msg of asc) {
        const rawCiphertext: string = msg.ciphertext;
        const cached = localMessageMap.get(msg.id);

        // CRITICAL: Check cache FIRST before ANY decryption attempt
        // If we have a successfully decrypted message, use it
        if (
          cached &&
          cached.plaintext &&
          cached.decryptedAt &&
          !cached.plaintext.startsWith("[")
        ) {
          out.push({
            ...msg,
            plaintext: cached.plaintext,
            status: msg.status || cached.status,
          });
          continue;
        }

        // Handle legacy "encrypted(...)" format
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
            decryptedAt: Date.now(),
          } as any);
          out.push({ ...msg, plaintext });
          continue;
        }

        // Handle unsupported formats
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
            decryptedAt: Date.now(),
          } as any);
          out.push({ ...msg, plaintext });
          continue;
        }

        // For sender's own messages - they can't decrypt their own ciphertext
        // The plaintext should be cached from when they sent it
        if (msg.senderId === user.id) {
          if (cached && cached.plaintext && !cached.plaintext.startsWith("[")) {
            out.push({ ...msg, plaintext: cached.plaintext });
          } else {
            out.push({ ...msg, plaintext: "[Encrypted Message]" });
          }
          continue;
        }

        // If we have a cached result (even error), don't re-attempt decryption
        // unless it's a failed decryption that might succeed with session recovery
        if (cached && cached.decryptedAt) {
          out.push({
            ...msg,
            plaintext: cached.plaintext,
            status: msg.status || cached.status,
          });
          continue;
        }

        // Attempt decryption for received messages only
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
            decryptedAt: Date.now(),
          } as any);

          out.push({ ...msg, plaintext });
        } catch (e: any) {
          const reason = typeof e?.message === "string" ? e.message : "";
          let plaintext: string;

          if (
            reason.includes("Missing prekey data") ||
            reason.includes("Session missing")
          ) {
            plaintext = "[Cannot decrypt old message]";
          } else if (reason.includes("Header decryption failed")) {
            plaintext = "[Unable to decrypt]";
          } else {
            plaintext = "[Unable to decrypt]";
          }

          // Cache the failed decryption to prevent repeated attempts
          await db.messages.put({
            conversationId: cid,
            messageId: msg.id,
            senderId: msg.senderId,
            plaintext,
            timestamp: new Date(msg.timestamp).getTime(),
            status: msg.status,
            decryptedAt: Date.now(),
          } as any);

          out.push({ ...msg, plaintext });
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

      // Sort combined array by timestamp ascending
      const sorted = out.sort((a, b) => {
        const timeA =
          typeof a.timestamp === "number"
            ? a.timestamp
            : new Date(a.timestamp).getTime();
        const timeB =
          typeof b.timestamp === "number"
            ? b.timestamp
            : new Date(b.timestamp).getTime();
        return timeA - timeB;
      });

      const uniqueMessages: any[] = [];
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
      return uniqueMessages.sort((a, b) => {
        const timeA =
          typeof a.timestamp === "number"
            ? a.timestamp
            : new Date(a.timestamp).getTime();
        const timeB =
          typeof b.timestamp === "number"
            ? b.timestamp
            : new Date(b.timestamp).getTime();
        return timeA - timeB;
      });
    },
    enabled: !!cid,
  });

  useEffect(() => {
    scrollToBottom();
  }, [messages, isRemoteTyping]);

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

    // Mark as read when entering room and update sidebar
    api
      .post(`/messages/${cid}/read`)
      .then(() => {
        // Invalidate conversations to update unread count in sidebar
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CONVERSATIONS });
      })
      .catch(console.error);

    return () => {
      socket.off("receiveMessage", handleReceiveMessage);
      socket.off("typing", handleTyping);
    };
  }, [cid, refetch, user?.id, queryClient]);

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
    const textToStore = input.trim();
    if (!textToStore || !cid) return;
    if (!user?.id) return;
    const recipientId = conversation?.participant?.id;
    if (!recipientId) return;

    // Build the JSON payload for E2E
    const payloadObject = {
      text: textToStore,
      ...(replyingTo && { replyToId: replyingTo.id }),
    };
    const plaintextToStore = JSON.stringify(payloadObject);

    // Clear input immediately so the UI feels responsive
    setInput("");
    setReplyingTo(null);
    setShowEmojiPicker(false);

    // Clear typing indicators
    socket.emit("typing", { conversationId: cid, isTyping: false });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);

    // Generate a temporary unique ID for optimistic UI
    const tempMessageId = `temp-${Date.now()}`;
    const sendTimestamp = Date.now();

    try {
      // 1. Instantly write to Dexie as "sending" with decryptedAt to mark it as plaintext source
      await db.messages.put({
        conversationId: cid,
        messageId: tempMessageId,
        senderId: user.id,
        plaintext: plaintextToStore,
        timestamp: sendTimestamp,
        status: "sending",
        decryptedAt: sendTimestamp,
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

      // Check if socket is connected
      if (!socket.connected) {
        console.log("Socket disconnected, queueing message for later");
        // Add to offline queue
        useChatStore.getState().enqueueMessage({
          id: tempMessageId,
          conversationId: cid,
          ciphertext,
          plaintext: plaintextToStore,
          senderId: user.id,
          timestamp: sendTimestamp,
          retryCount: 0,
        });
        // Keep status as "sending" - will be processed on reconnect
        refetch();
        return;
      }

      const payload = {
        conversationId: cid,
        ciphertext,
        timestamp: sendTimestamp,
      };

      // 3. Emit via socket with timeout handling
      const sendPromise = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error("Socket timeout"));
        }, 10000);

        socket.emit("sendMessage", payload, async (response: any) => {
          clearTimeout(timeout);
          if (response && response.success && response.messageId) {
            // Replace temp message with actual server confirmed message
            await db.messages.where("messageId").equals(tempMessageId).delete();
            // Store with decryptedAt so we know we have the plaintext source
            await db.messages.put({
              conversationId: cid,
              messageId: response.messageId,
              senderId: user.id,
              plaintext: plaintextToStore,
              timestamp: sendTimestamp,
              status: "sent",
              decryptedAt: sendTimestamp,
            } as any);
            refetch();
            resolve();
          } else {
            reject(new Error("Server rejected message"));
          }
        });
      });

      try {
        await sendPromise;
      } catch (sendErr) {
        console.log("Send failed, queueing for retry:", sendErr);
        // Add to offline queue for retry
        useChatStore.getState().enqueueMessage({
          id: tempMessageId,
          conversationId: cid,
          ciphertext,
          plaintext: plaintextToStore,
          senderId: user.id,
          timestamp: sendTimestamp,
          retryCount: 0,
        });
        refetch();
      }
    } catch (err) {
      console.error("Encryption failed:", err);
      // Mark as error if encryption failed (can't queue without ciphertext)
      await db.messages
        .where("messageId")
        .equals(tempMessageId)
        .modify({ status: "error" });
      refetch();
    }
  };

  return (
    <div className="flex flex-col h-full bg-background relative overflow-hidden min-h-0 w-full">
      {/* Header */}
      <div className="px-4 py-2 border-b border-border bg-background/80 backdrop-blur-md z-10 flex items-center justify-between shrink-0 h-14 w-full">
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
      <div className="flex-1 overflow-y-auto overflow-x-hidden bg-background min-h-0 relative z-0">
        <div className="flex flex-col min-h-full max-w-3xl mx-auto w-full px-4 py-6">
          {/* Spacer to push messages to bottom when few messages */}
          <div className="flex-grow" />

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
                const prevMsg = i > 0 ? messages[i - 1] : null;
                const isConsecutive =
                  prevMsg &&
                  prevMsg.senderId === msg.senderId &&
                  msg.timestamp - prevMsg.timestamp < 60000;

                const parsedPayload = parseMessagePayload(msg.plaintext);
                const actualText = parsedPayload.text || "[Encrypted]";
                const replyToMessage = parsedPayload.replyToId
                  ? messages.find((m: any) => m.id === parsedPayload.replyToId)
                  : undefined;

                return (
                  <MessageBubble
                    key={msg.id}
                    id={msg.id}
                    isMine={isMine}
                    text={actualText}
                    timestamp={msg.timestamp}
                    status={msg.status}
                    isConsecutive={isConsecutive}
                    replyToMessage={replyToMessage}
                    onReply={() => setReplyingTo(msg)}
                    onRetry={() => {
                      if (
                        msg.status === "error" &&
                        msg.plaintext &&
                        msg.id.toString().startsWith("temp-")
                      ) {
                        setInput(actualText);
                        db.messages
                          .where("messageId")
                          .equals(msg.id)
                          .delete()
                          .then(() => refetch());
                      }
                    }}
                  />
                );
              })}
            </AnimatePresence>
          )}

          {/* Typing Indicator */}
          <div className="shrink-0">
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
          <div ref={messagesEndRef} className="h-4" />
        </div>
      </div>

      {/* Input Area */}
      <div className="shrink-0 p-3 bg-background/80 backdrop-blur-xl border-t border-border w-full z-10 relative mt-auto">
        <form
          className="flex flex-col gap-2 max-w-3xl mx-auto relative"
          onSubmit={(e) => {
            e.preventDefault();
            handleSend(e);
          }}
        >
          {/* Reply Preview */}
          <AnimatePresence>
            {replyingTo && (
              <motion.div
                initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                animate={{ opacity: 1, height: "auto", marginBottom: 4 }}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                className="overflow-hidden"
              >
                <div className="bg-muted/50 rounded-xl p-3 flex items-start justify-between relative">
                  <div className="flex flex-col gap-1 overflow-hidden pr-6 border-l-4 border-primary pl-3">
                    <span className="text-xs font-semibold text-primary">
                      Replying to{" "}
                      {replyingTo.senderId === user?.id
                        ? "yourself"
                        : conversation?.participant?.username || "user"}
                    </span>
                    <span className="text-sm text-muted-foreground truncate">
                      {parseMessagePayload(replyingTo.plaintext).text}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    className="text-muted-foreground hover:text-foreground absolute right-2 top-2 p-1 rounded-full bg-background/50 hover:bg-background/80 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Emoji Picker Popover */}
          <AnimatePresence>
            {showEmojiPicker && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                className="absolute bottom-[calc(100%+12px)] left-0 z-50 shadow-xl rounded-xl border border-border overflow-hidden"
              >
                <EmojiPicker
                  onEmojiClick={(emojiData) => {
                    setInput((prev) => prev + emojiData.emoji);
                  }}
                  autoFocusSearch={false}
                  theme={Theme.AUTO}
                  emojiStyle={EmojiStyle.APPLE}
                  lazyLoadEmojis={true}
                  searchPlaceHolder="Search emojis..."
                />
              </motion.div>
            )}
          </AnimatePresence>

          <div className="relative flex-1 flex items-end bg-muted border border-border/50 rounded-[22px] p-1 shadow-sm min-h-[44px]">
            <div className="flex items-center self-end h-[36px] pl-1">
              <button
                type="button"
                onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                className="p-1.5 text-muted-foreground hover:text-foreground transition-colors rounded-full flex items-center justify-center"
              >
                <Smile className="w-5 h-5" />
              </button>
            </div>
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
              className="min-h-[36px] max-h-[120px] resize-none bg-transparent border-none focus-visible:ring-0 px-2 py-[7px] scrollbar-thin text-[15px] flex-1 mb-0.5"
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
                  className="shrink-0 flex items-center self-end h-[36px] pr-1"
                >
                  <MotionButton
                    type="submit"
                    variant="send"
                    size="icon"
                    className="h-[28px] w-[28px] rounded-full bg-primary hover:bg-primary/90 text-primary-foreground flex items-center justify-center p-0"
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
