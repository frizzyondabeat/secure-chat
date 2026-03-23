import { motion } from "motion/react";
import { Lock } from "lucide-react";
import { pageVariants } from "@/lib/motion-variants";

export default function EmptyChat() {
  return (
    <motion.div
      variants={pageVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      className="flex-1 flex flex-col items-center justify-center bg-background text-muted-foreground h-full"
    >
      <div className="flex flex-col items-center justify-center text-center p-8 max-w-md">
        <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-6">
          <Lock className="w-8 h-8 text-muted-foreground" />
        </div>
        <h3 className="text-xl font-semibold text-foreground mb-2">
          E2E Secure Chat
        </h3>
        <p className="text-sm">
          Select a conversation from the sidebar or start a new one to begin
          messaging securely.
        </p>
      </div>
    </motion.div>
  );
}
