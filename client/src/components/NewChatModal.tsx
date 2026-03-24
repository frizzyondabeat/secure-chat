import { useState, useMemo, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";

export interface Contact {
  id: string;
  name: string;
  avatarUrl?: string;
}

export interface NewChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  contacts?: Contact[];
  onStartChat: (selectedIds: string[]) => void;
}

const DEFAULT_CONTACTS: Contact[] = [
  { id: "1", name: "Alice Smith" },
  { id: "2", name: "Bob Jones" },
  { id: "3", name: "Charlie Brown" },
  { id: "4", name: "Diana Prince" },
  { id: "5", name: "Ethan Hunt" },
  { id: "6", name: "Fiona Gallagher" },
  { id: "7", name: "George Miller" },
  { id: "8", name: "Hannah Abbott" },
];

export function NewChatModal({
  isOpen,
  onClose,
  contacts = DEFAULT_CONTACTS,
  onStartChat,
}: NewChatModalProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      setSearchQuery("");
      setSelectedIds(new Set());
      // Small delay to ensure modal is mounted and animation started before focusing
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    }
  }, [isOpen]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const filteredContacts = useMemo(() => {
    if (!searchQuery.trim()) return contacts;
    const query = searchQuery.toLowerCase();
    return contacts.filter((c) => c.name.toLowerCase().includes(query));
  }, [contacts, searchQuery]);

  const triggerHaptic = () => {
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(50);
    }
  };

  const toggleContact = (id: string) => {
    triggerHaptic();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleStartChat = () => {
    if (selectedIds.size > 0) {
      onStartChat(Array.from(selectedIds));
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-0">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden="true"
            data-testid="modal-backdrop"
          />

          {/* Modal Card */}
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-chat-modal-title"
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{
              type: "spring",
              damping: 25,
              stiffness: 300,
              mass: 1.2,
            }}
            className={cn(
              "relative z-50 flex w-full max-w-[414px] min-w-[320px] flex-col overflow-hidden rounded-[20px] shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.5)] border border-border",
              "bg-background/95 backdrop-blur-xl supports-[backdrop-filter]:bg-background/80",
              "max-h-[85vh] sm:max-h-[600px]",
            )}
            style={{
              fontFamily: "var(--font-sans)",
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <h2
                id="new-chat-modal-title"
                className="text-base font-semibold tracking-tight text-foreground"
              >
                New Message
              </h2>
              <button
                onClick={onClose}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-muted/80 text-muted-foreground transition-colors hover:bg-muted"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Search Field */}
            <div className="flex items-center border-b border-border px-5 py-2.5">
              <span className="text-sm font-medium text-muted-foreground mr-2.5">
                To:
              </span>
              <input
                ref={inputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
                placeholder="Type a name..."
                aria-label="Search contacts"
              />
            </div>

            {/* Contact List */}
            <div className="flex-1 overflow-y-auto p-2 scroll-smooth">
              {filteredContacts.length === 0 ? (
                <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
                  No contacts found
                </div>
              ) : (
                <ul
                  className="space-y-0.5"
                  role="listbox"
                  aria-label="Contacts"
                >
                  {filteredContacts.map((contact) => {
                    const isSelected = selectedIds.has(contact.id);
                    return (
                      <li
                        key={contact.id}
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => toggleContact(contact.id)}
                        className={cn(
                          "group flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 transition-all duration-200",
                          "hover:bg-accent/50",
                          isSelected && "bg-accent",
                        )}
                      >
                        <div className="flex items-center gap-3.5">
                          {/* Avatar Component from UI Library */}
                          <Avatar size="sm" className="h-9 w-9">
                            <AvatarFallback
                              name={contact.name}
                              className="text-sm"
                            />
                          </Avatar>
                          <span className="text-sm font-medium text-foreground">
                            {contact.name}
                          </span>
                        </div>

                        {/* Checkbox (iMessage style circle) */}
                        <div
                          className={cn(
                            "flex h-5 w-5 items-center justify-center rounded-full border transition-all duration-200",
                            isSelected
                              ? "border-primary bg-primary"
                              : "border-muted-foreground/30 group-hover:border-muted-foreground/50",
                          )}
                          aria-hidden="true"
                        >
                          {isSelected && (
                            <Check
                              className="h-3.5 w-3.5 text-white"
                              strokeWidth={3}
                            />
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Footer Buttons */}
            <div className="border-t border-border p-4">
              <button
                onClick={handleStartChat}
                disabled={selectedIds.size === 0}
                className={cn(
                  "w-full rounded-xl py-2.5 text-sm font-semibold text-white transition-all duration-200",
                  selectedIds.size > 0
                    ? "bg-primary hover:bg-primary/90 active:scale-[0.98]"
                    : "bg-muted text-muted-foreground cursor-not-allowed",
                )}
                aria-label="Start Chat"
              >
                Start Chat
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
