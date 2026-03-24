import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence, useAnimation } from "motion/react";
import { bubbleVariants, statusVariants } from "@/lib/motion-variants";
import { cn } from "@/lib/utils";
import {
  Check,
  CheckCheck,
  Clock,
  AlertCircle,
  Lock,
  Reply,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { db } from "@/db/db";
import { useAuthStore } from "@/store/auth.store";
import { parseMessagePayload } from "@/pages/ChatRoom";
import EmojiPicker, { Theme, EmojiStyle } from "emoji-picker-react";

const QUICK_EMOJIS = ["❤️", "😂", "👍", "😮", "😢", "🔥"];

interface MessageBubbleProps {
  id: string;
  isMine: boolean;
  text: string;
  timestamp: number;
  status?: "sending" | "sent" | "delivered" | "read" | "error";
  isConsecutive?: boolean;
  onRetry?: () => void;
  replyToMessage?: any;
  onReply?: () => void;
}

export function MessageBubble({
  id,
  isMine,
  text,
  timestamp,
  status = "sent",
  isConsecutive = false,
  onRetry,
  replyToMessage,
  onReply,
}: MessageBubbleProps) {
  const timeString = new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  const SYSTEM_MESSAGES = [
    "[Encrypted Message]",
    "[Cannot decrypt old message]",
    "[Unable to decrypt]",
    "[Unsupported ciphertext]",
    "[Legacy message]",
    "[Waiting for sync...]",
  ];

  const isSystemEncrypted = SYSTEM_MESSAGES.includes(text);
  const user = useAuthStore((s) => s.user);

  // Reactions state
  const [showReactions, setShowReactions] = useState(false);
  const [showFullEmojiPicker, setShowFullEmojiPicker] = useState(false);
  const [reactions, setReactions] = useState<Record<string, string[]>>({});
  const controls = useAnimation();
  const holdTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // Load initial reactions from Dexie
    const loadReactions = async () => {
      try {
        const msg = await db.messages.where("messageId").equals(id).first();
        if (msg && msg.reactions) {
          setReactions(msg.reactions);
        }
      } catch (e) {
        console.error("Failed to load reactions", e);
      }
    };
    loadReactions();
  }, [id]);

  const toggleReaction = async (emoji: string) => {
    if (!user?.id) return;
    setShowReactions(false);

    setReactions((prev) => {
      const current = prev[emoji] || [];
      const hasReacted = current.includes(user.id);
      const updated = hasReacted
        ? current.filter((uid) => uid !== user.id)
        : [...current, user.id];

      const newReactions = { ...prev };
      if (updated.length > 0) {
        newReactions[emoji] = updated;
      } else {
        delete newReactions[emoji];
      }

      // Persist to Dexie
      db.messages
        .where("messageId")
        .equals(id)
        .modify({ reactions: newReactions })
        .catch(console.error);
      return newReactions;
    });
  };

  const handlePointerDown = () => {
    holdTimeoutRef.current = setTimeout(() => {
      setShowReactions(true);
      setShowFullEmojiPicker(false);
    }, 500); // 500ms long press
  };

  const handlePointerUp = () => {
    if (holdTimeoutRef.current) {
      clearTimeout(holdTimeoutRef.current);
    }
  };

  // Swipe to reply logic
  const handleDragEnd = (_event: any, info: any) => {
    if (info.offset.x < -50 || info.offset.x > 50) {
      if (onReply) {
        onReply();
      }
    }
    controls.start({
      x: 0,
      transition: { type: "spring", stiffness: 300, damping: 20 },
    });
  };

  return (
    <motion.div
      variants={bubbleVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      layout
      className={cn(
        "flex w-full relative group",
        isMine ? "justify-end" : "justify-start",
        isConsecutive ? "mt-0.5" : "mt-4",
      )}
    >
      <div className="flex flex-col max-w-[80%] md:max-w-[65%] relative">
        {/* Floating Reaction Picker */}
        <AnimatePresence>
          {showReactions && !showFullEmojiPicker && (
            <motion.div
              initial={{ opacity: 0, scale: 0.8, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.8, y: 10 }}
              className={cn(
                "absolute -top-14 z-50 flex gap-1 p-1.5 bg-background/80 backdrop-blur-xl border border-border/50 rounded-full shadow-xl overflow-x-auto scrollbar-hide max-w-[90vw]",
                isMine ? "right-0" : "left-0",
              )}
            >
              {QUICK_EMOJIS.map((emoji) => (
                <motion.button
                  key={emoji}
                  whileHover={{ scale: 1.2 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={() => toggleReaction(emoji)}
                  className="w-8 h-8 shrink-0 flex items-center justify-center rounded-full hover:bg-muted transition-colors text-lg"
                >
                  {emoji}
                </motion.button>
              ))}
              <motion.button
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.9 }}
                onClick={() => setShowFullEmojiPicker(true)}
                className="w-8 h-8 shrink-0 flex items-center justify-center rounded-full bg-muted/50 hover:bg-muted transition-colors text-muted-foreground"
              >
                <Plus className="w-5 h-5" />
              </motion.button>
              {/* <div
                className="fixed inset-0 w-screen h-screen z-[-1]"
                onClick={() => setShowReactions(false)}
              /> */}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Full Emoji Picker */}
        <AnimatePresence>
          {showFullEmojiPicker && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className={cn(
                "absolute bottom-[100%] mb-2 z-50 shadow-2xl rounded-xl border border-border overflow-hidden",
                isMine
                  ? "right-0 origin-bottom-right"
                  : "left-0 origin-bottom-left",
              )}
            >
              <EmojiPicker
                onEmojiClick={(emojiData) => {
                  toggleReaction(emojiData.emoji);
                  setShowFullEmojiPicker(false);
                }}
                autoFocusSearch={false}
                theme={Theme.AUTO}
                emojiStyle={EmojiStyle.APPLE}
                lazyLoadEmojis={true}
                searchPlaceHolder="Search emojis..."
                width={320}
                height={400}
              />
              <div
                className="fixed inset-0 w-screen h-screen z-[-1]"
                onClick={() => {
                  setShowFullEmojiPicker(false);
                  setShowReactions(false);
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.1}
          onDragEnd={handleDragEnd}
          animate={controls}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onContextMenu={(e) => {
            e.preventDefault();
            setShowReactions(true);
            setShowFullEmojiPicker(false);
          }}
          className={cn(
            "relative px-4 py-2 text-[15px] leading-snug cursor-pointer",
            isMine
              ? "bg-[var(--bubble-sent)] text-white rounded-[22px] rounded-br-[4px]"
              : "bg-[var(--bubble-received)] text-foreground rounded-[22px] rounded-bl-[4px]",
            status === "error" && "border border-destructive",
          )}
        >
          {/* Reply Quote Snippet */}
          {replyToMessage && (
            <div
              className={cn(
                "mb-2 p-2 rounded-xl text-sm border-l-4 opacity-90 relative overflow-hidden",
                isMine
                  ? "bg-white/20 border-white"
                  : "bg-foreground/10 border-primary",
              )}
            >
              <div className="font-semibold text-xs mb-0.5 opacity-80">
                {replyToMessage.senderId === user?.id ? "You" : "User"}
              </div>
              <p className="truncate max-w-full opacity-90">
                {parseMessagePayload(replyToMessage.plaintext).text}
              </p>
            </div>
          )}

          {isSystemEncrypted ? (
            <div className="flex items-center gap-1.5 mb-1 opacity-80 italic">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <p className="break-words text-sm">{text.slice(1, -1)}</p>
            </div>
          ) : (
            <p className="break-words mb-1">{text}</p>
          )}

          <div
            className={cn(
              "flex items-center justify-end gap-1 text-[10px] select-none opacity-80",
              isMine ? "text-white/80" : "text-muted-foreground",
            )}
          >
            <span>{timeString}</span>
            {isMine && (
              <motion.div
                key={status}
                variants={statusVariants}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                {status === "sending" && <Clock className="w-3 h-3" />}
                {status === "sent" && <Check className="w-3 h-3" />}
                {(status === "delivered" || status === "read") && (
                  <CheckCheck
                    className={cn(
                      "w-3 h-3",
                      status === "read" && "text-blue-300",
                    )}
                  />
                )}
                {status === "error" && (
                  <AlertCircle className="w-3 h-3 text-destructive-foreground" />
                )}
              </motion.div>
            )}
          </div>
        </motion.div>

        {/* Display Reactions Stacked Beneath/Overlapping */}
        {Object.keys(reactions).length > 0 && (
          <div
            className={cn(
              "flex flex-wrap gap-1 z-10 relative -mt-3.5",
              isMine ? "justify-end pr-2" : "justify-start pl-2",
            )}
          >
            {Object.entries(reactions).map(([emoji, uids]) => (
              <motion.button
                key={emoji}
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                onClick={() => toggleReaction(emoji)}
                className={cn(
                  "flex items-center aspect-square justify-center gap-1 p-1.5 min-w-[28px] h-[24px] rounded-full text-xs bg-background border border-border shadow-sm hover:scale-105 transition-transform",
                  uids.includes(user?.id || "")
                    ? "border-muted bg-muted-foreground text-primary"
                    : "",
                )}
              >
                <span>{emoji}</span>
                {uids.length > 1 && (
                  <span className="font-semibold text-[10px]">
                    {uids.length}
                  </span>
                )}
              </motion.button>
            ))}
          </div>
        )}

        {/* Hidden Reply Button for Hover */}
        {onReply && (
          <div
            className={cn(
              "absolute top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity",
              isMine ? "-left-10" : "-right-10",
            )}
          >
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-full bg-background/80 backdrop-blur-sm border border-border shadow-sm text-muted-foreground hover:text-foreground"
              onClick={onReply}
            >
              <Reply className="w-4 h-4" />
            </Button>
          </div>
        )}

        {status === "error" && isMine && onRetry && (
          <div className="mt-1 flex justify-end">
            <Button variant="ghost-muted" size="xs" onClick={onRetry}>
              Retry
            </Button>
          </div>
        )}
      </div>
    </motion.div>
  );
}
