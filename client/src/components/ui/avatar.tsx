"use client"

import { Avatar as AvatarPrimitive } from "@base-ui/react/avatar"
import { motion, AnimatePresence } from "motion/react"

import { cn } from "@/lib/utils"

// Hash function for gradient colors
const stringToColorHash = (str: string) => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const h1 = Math.abs(hash) % 360;
  const h2 = (Math.abs(hash) + 40) % 360;
  return `linear-gradient(135deg, hsl(${h1}, 70%, 50%), hsl(${h2}, 70%, 40%))`;
}

// Generate initials
const getInitials = (name: string) => {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .substring(0, 2)
    .toUpperCase();
}

function Avatar({
  className,
  size = "md",
  ...props
}: AvatarPrimitive.Root.Props & {
  size?: "sm" | "md" | "lg" | "xl"
}) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      data-size={size}
      className={cn(
        "group/avatar relative flex shrink-0 rounded-full select-none after:absolute after:inset-0 after:rounded-full after:border after:border-border after:mix-blend-darken dark:after:mix-blend-lighten",
        size === "sm" && "size-8",
        size === "md" && "size-11", // 44px
        size === "lg" && "size-14", // 56px
        size === "xl" && "size-20", // 80px
        className
      )}
      {...props}
    />
  )
}

function AvatarImage({ className, ...props }: AvatarPrimitive.Image.Props) {
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn(
        "aspect-square size-full rounded-full object-cover",
        className
      )}
      {...props}
    />
  )
}

function AvatarFallback({
  className,
  name,
  ...props
}: AvatarPrimitive.Fallback.Props & { name?: string }) {
  const gradient = name ? stringToColorHash(name) : undefined;
  
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        "flex size-full items-center justify-center rounded-full bg-muted text-white font-semibold",
        className
      )}
      style={gradient ? { background: gradient } : undefined}
      {...props}
    >
      {name ? getInitials(name) : props.children}
    </AvatarPrimitive.Fallback>
  )
}

function AvatarOnlineIndicator({ isOnline }: { isOnline: boolean }) {
  return (
    <AnimatePresence>
      {isOnline && (
        <motion.span
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1, transition: { type: 'spring', stiffness: 400, damping: 20 } }}
          exit={{ scale: 0, opacity: 0 }}
          className="absolute right-0 bottom-0 z-10 size-2.5 rounded-full bg-success ring-2 ring-background"
        />
      )}
    </AnimatePresence>
  )
}

export {
  Avatar,
  AvatarImage,
  AvatarFallback,
  AvatarOnlineIndicator,
}
