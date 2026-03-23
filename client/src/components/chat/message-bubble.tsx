import { motion } from 'motion/react';
import { bubbleVariants, statusVariants } from '@/lib/motion-variants';
import { cn } from '@/lib/utils';
import { Check, CheckCheck, Clock, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface MessageBubbleProps {
  id: string;
  isMine: boolean;
  text: string;
  timestamp: number;
  status?: 'sending' | 'sent' | 'delivered' | 'read' | 'error';
  isConsecutive?: boolean;
  onRetry?: () => void;
}

export function MessageBubble({
  isMine,
  text,
  timestamp,
  status = 'sent',
  isConsecutive = false,
  onRetry,
}: MessageBubbleProps) {
  const timeString = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <motion.div
      variants={bubbleVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      layout
      className={cn(
        "flex w-full",
        isMine ? "justify-end" : "justify-start",
        isConsecutive ? "mt-0.5" : "mt-3"
      )}
    >
      <div className="flex flex-col max-w-[80%] md:max-w-[65%]">
        <div
          className={cn(
            "relative px-4 py-2 text-[15px] leading-snug",
            isMine 
              ? "bg-primary text-primary-foreground rounded-[22px] rounded-br-[4px]" 
              : "bg-muted text-foreground rounded-[22px] rounded-bl-[4px]",
            status === 'error' && "border border-destructive"
          )}
        >
          <p className="break-words mb-1">{text}</p>
          
          <div className={cn(
            "flex items-center justify-end gap-1 text-[10px] select-none opacity-80",
            isMine ? "text-primary-foreground" : "text-muted-foreground"
          )}>
            <span>{timeString}</span>
            {isMine && (
              <motion.div
                key={status}
                variants={statusVariants}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                {status === 'sending' && <Clock className="w-3 h-3" />}
                {status === 'sent' && <Check className="w-3 h-3" />}
                {(status === 'delivered' || status === 'read') && (
                  <CheckCheck className={cn("w-3 h-3", status === 'read' && "text-blue-300")} />
                )}
                {status === 'error' && <AlertCircle className="w-3 h-3 text-destructive-foreground" />}
              </motion.div>
            )}
          </div>
        </div>
        
        {status === 'error' && isMine && onRetry && (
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
