import { useEffect, useState } from "react";
import {
  Outlet,
  useNavigate,
  Link,
  useLocation,
  useParams,
} from "react-router-dom";
import { useAuthStore } from "@/store/auth.store";
import { socket } from "@/lib/socket";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/axios";
import { QUERY_KEYS } from "@/lib/query-keys";
import { initCrypto } from "@/crypto/x3dh";
import { initRatchetCrypto } from "@/crypto/ratchet";
import { db } from "@/db/db";
import { motion, AnimatePresence } from "motion/react";
import { Shield, Plus, LogOut, Menu, Search, Moon, Sun } from "lucide-react";
import {
  Avatar,
  AvatarFallback,
  AvatarOnlineIndicator,
} from "@/components/ui/avatar";
import { MotionButton } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider,
} from "@/components/ui/tooltip";
import { MotionBadge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  listVariants,
  listItemVariants,
  pageVariants,
} from "@/lib/motion-variants";

import { NewChatModal } from "@/components/NewChatModal";

export default function ChatLayout() {
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const location = useLocation();
  const { conversationId } = useParams();
  const queryClient = useQueryClient();

  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isNewChatModalOpen, setIsNewChatModalOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  const [lastMessagePreviews, setLastMessagePreviews] = useState<
    Record<string, string>
  >({});
  const [onlineUsers, setOnlineUsers] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [isDarkMode]);

  useEffect(() => {
    Promise.all([initCrypto(), initRatchetCrypto()]).catch(console.error);
    socket.connect();

    // Listen for new messages to refresh conversations list
    const handleReceiveMessage = () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CONVERSATIONS });
    };

    // Handle online status updates
    const handleOnlineUsers = (data: { userIds: string[] }) => {
      setOnlineUsers(new Set(data.userIds));
    };

    const handleUserOnline = (data: { userId: string }) => {
      setOnlineUsers((prev) => new Set([...prev, data.userId]));
    };

    const handleUserOffline = (data: { userId: string }) => {
      setOnlineUsers((prev) => {
        const next = new Set(prev);
        next.delete(data.userId);
        return next;
      });
    };

    socket.on("receiveMessage", handleReceiveMessage);
    socket.on("onlineUsers", handleOnlineUsers);
    socket.on("userOnline", handleUserOnline);
    socket.on("userOffline", handleUserOffline);

    return () => {
      socket.off("receiveMessage", handleReceiveMessage);
      socket.off("onlineUsers", handleOnlineUsers);
      socket.off("userOnline", handleUserOnline);
      socket.off("userOffline", handleUserOffline);
      socket.disconnect();
    };
  }, [queryClient]);

  const { data: conversationsData, isLoading } = useQuery({
    queryKey: QUERY_KEYS.CONVERSATIONS,
    queryFn: async () => {
      const { data } = await api.get("/conversations");
      return data.conversations;
    },
  });

  const { data: availableUsers } = useQuery({
    queryKey: ["users", "search", ""],
    queryFn: async () => {
      const { data } = await api.get("/users/search");
      return data.users.map((u: any) => ({ id: u.id, name: u.username }));
    },
    enabled: isNewChatModalOpen,
  });

  // Fetch decrypted last message previews from local cache
  useEffect(() => {
    async function fetchPreviews() {
      if (!conversationsData) return;

      const previews: Record<string, string> = {};

      for (const conv of conversationsData) {
        if (conv.lastMessage) {
          // Try to get the decrypted message from local cache
          const cachedMessages = await db.messages
            .where("conversationId")
            .equals(conv.id)
            .reverse()
            .sortBy("timestamp");

          const lastCached = cachedMessages[0];
          if (lastCached?.plaintext && !lastCached.plaintext.startsWith("[")) {
            // Truncate long messages for preview
            const preview =
              lastCached.plaintext.length > 30
                ? lastCached.plaintext.substring(0, 30) + "..."
                : lastCached.plaintext;
            previews[conv.id] = preview;
          }
        }
      }

      setLastMessagePreviews(previews);
    }

    fetchPreviews();
  }, [conversationsData]);

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const handleStartChat = async (selectedIds: string[]) => {
    if (selectedIds.length === 0) return;

    // For now, E2EE usually handles 1-on-1 chats.
    // If your app supports groups, adjust accordingly. We'll start a chat with the first selected user.
    const participantId = selectedIds[0];
    try {
      const { data } = await api.post("/conversations", { participantId });
      navigate(`/c/${data.conversationId}`);
      setIsMobileOpen(false);
      setIsNewChatModalOpen(false);
    } catch (err: any) {
      alert(err.response?.data?.error || "Failed to start conversation");
    }
  };

  const filteredConversations = conversationsData?.filter((c: any) =>
    c.participant?.username?.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const sidebarContent = (
    <div className="flex border-r flex-col h-full bg-background text-foreground">
      <div className="p-4 flex justify-between items-center">
        <div className="flex items-center gap-2 text-primary">
          <Shield className="w-6 h-6" />
          <span className="font-bold tracking-tight">SecureChat</span>
        </div>
        <div className="flex items-center gap-1">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger
                render={
                  <MotionButton
                    variant="ghost"
                    size="icon"
                    onClick={() => setIsDarkMode(!isDarkMode)}
                  >
                    {isDarkMode ? (
                      <Sun className="w-5 h-5" />
                    ) : (
                      <Moon className="w-5 h-5" />
                    )}
                  </MotionButton>
                }
              />
              <TooltipContent>Toggle Theme</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <MotionButton
                    variant="ghost"
                    size="icon"
                    onClick={() => setIsNewChatModalOpen(true)}
                  >
                    <Plus className="w-5 h-5" />
                  </MotionButton>
                }
              />
              <TooltipContent>New Chat</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <MotionButton
                    variant="ghost"
                    size="icon"
                    onClick={handleLogout}
                  >
                    <LogOut className="w-5 h-5 text-muted-foreground" />
                  </MotionButton>
                }
              />
              <TooltipContent>Logout</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>

      <div className="px-4 pb-4">
        <motion.div
          className={cn(
            "flex items-center gap-2 bg-muted px-3 py-2 rounded-full transition-colors",
            isSearchFocused ? "ring-1 ring-primary" : "",
          )}
          animate={{ scale: isSearchFocused ? 1.02 : 1 }}
          transition={{ type: "spring", stiffness: 400, damping: 25 }}
        >
          <Search className="w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search"
            className="bg-transparent border-none outline-none text-sm w-full text-foreground placeholder:text-muted-foreground"
            onFocus={() => setIsSearchFocused(true)}
            onBlur={() => setIsSearchFocused(false)}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </motion.div>
      </div>

      <ScrollArea className="flex-1 px-2">
        {isLoading ? (
          <div className="flex flex-col gap-3 p-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center gap-3 p-3">
                <Skeleton className="size-11 rounded-full shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <motion.div
            variants={listVariants}
            initial="initial"
            animate="animate"
            className="flex flex-col gap-1 pb-4"
          >
            {filteredConversations?.map((conv: any) => {
              const isActive = conversationId === conv.id;
              const unreadCount = conv.unreadCount || 0;
              const username = conv.participant?.username || "Unknown";
              const participantId = conv.participant?.id;
              const isOnline = participantId
                ? onlineUsers.has(participantId)
                : false;

              return (
                <motion.div key={conv.id} variants={listItemVariants}>
                  <Link
                    to={`/c/${conv.id}`}
                    onClick={() => setIsMobileOpen(false)}
                    className={cn(
                      "relative flex items-center gap-3 p-3 rounded-xl transition-colors hover:bg-accent/50 group",
                      isActive ? "bg-accent" : "",
                    )}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="active-conversation-bar"
                        className="absolute left-0 top-1/4 bottom-1/4 w-[3px] bg-primary rounded-r-full"
                        transition={{
                          type: "spring",
                          stiffness: 300,
                          damping: 30,
                        }}
                      />
                    )}

                    <Avatar size="md">
                      <AvatarFallback name={username} />
                      <AvatarOnlineIndicator isOnline={isOnline} />
                    </Avatar>

                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-center mb-0.5">
                        <span className="text-base font-semibold truncate pr-2">
                          {username}
                        </span>
                        {conv.lastMessageAt && (
                          <span className="text-xs text-muted-foreground shrink-0">
                            {new Date(conv.lastMessageAt).toLocaleTimeString(
                              [],
                              { hour: "2-digit", minute: "2-digit" },
                            )}
                          </span>
                        )}
                      </div>
                      <div className="flex justify-between items-center gap-2">
                        <p className="text-sm text-muted-foreground truncate">
                          {conv.lastMessage
                            ? lastMessagePreviews[conv.id] ||
                              "Encrypted message"
                            : "No messages yet"}
                        </p>
                        <AnimatePresence>
                          {unreadCount > 0 && (
                            <MotionBadge
                              key={unreadCount}
                              initial={{ scale: 1.5 }}
                              animate={{ scale: 1 }}
                              transition={{
                                type: "spring",
                                stiffness: 400,
                                damping: 18,
                              }}
                              className="bg-primary aspect-square text-primary-foreground shrink-0 rounded-full h-5 min-w-5 p-1.5 flex items-center justify-center text-[10px]"
                            >
                              {unreadCount}
                            </MotionBadge>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                  </Link>
                </motion.div>
              );
            })}

            {(!filteredConversations || filteredConversations.length === 0) && (
              <div className="p-8 text-center text-muted-foreground">
                <p className="text-sm">No conversations found</p>
              </div>
            )}
          </motion.div>
        )}
      </ScrollArea>
    </div>
  );

  return (
    <div className="flex h-screen bg-background overflow-hidden text-foreground">
      {/* Mobile Sidebar */}
      <div className="md:hidden">
        <Sheet open={isMobileOpen} onOpenChange={setIsMobileOpen}>
          <SheetContent
            side="left"
            className="p-0 w-[300px] border-r-[rgba(255,255,255,0.06)] bg-background"
          >
            <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
            {sidebarContent}
          </SheetContent>
        </Sheet>
      </div>

      {/* Desktop Sidebar */}
      <div className="hidden md:flex flex-col w-[240px] lg:w-[var(--sidebar-width)] border-r border-[rgba(255,255,255,0.06)] shrink-0 bg-background">
        {sidebarContent}
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 bg-background relative h-full">
        {/* Mobile Header Toggle */}
        <div className="md:hidden absolute top-4 left-4 z-20">
          {!conversationId && (
            <MotionButton
              variant="outline"
              size="icon"
              className="bg-background/80 backdrop-blur-md"
              onClick={() => setIsMobileOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </MotionButton>
          )}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={location.pathname}
            variants={pageVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            className="flex-1 flex flex-col min-h-0 h-full overflow-hidden"
          >
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </div>

      <NewChatModal
        isOpen={isNewChatModalOpen}
        onClose={() => setIsNewChatModalOpen(false)}
        contacts={availableUsers || []}
        onStartChat={handleStartChat}
      />
    </div>
  );
}
