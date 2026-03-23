import { useEffect, useState, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import { QUERY_KEYS } from '@/lib/query-keys';
import { socket } from '@/lib/socket';
import { useAuthStore } from '@/store/auth.store';
import { toBase64 } from '@/crypto/base64';

export default function ChatRoom() {
  const { conversationId } = useParams();
  const [input, setInput] = useState('');
  const [isRemoteTyping, setIsRemoteTyping] = useState(false);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const user = useAuthStore((s) => s.user);

  const { data: messages = [], refetch } = useQuery({
    queryKey: QUERY_KEYS.MESSAGES(conversationId!),
    queryFn: async () => {
      const { data } = await api.get(`/messages/${conversationId}`);
      // In a real app, we'd decrypt these messages here using the local Double Ratchet state
      return data.messages.reverse();
    },
    enabled: !!conversationId
  });

  useEffect(() => {
    if (!conversationId) return;

    const handleReceiveMessage = (msg: any) => {
      if (msg.conversationId === conversationId) {
        setIsRemoteTyping(false);
        refetch();
      }
    };

    const handleTyping = (data: any) => {
      if (data.conversationId === conversationId && data.userId !== user?.id) {
        setIsRemoteTyping(data.isTyping);
      }
    };

    socket.on('receiveMessage', handleReceiveMessage);
    socket.on('typing', handleTyping);
    
    // Mark as read when entering room
    api.post(`/messages/${conversationId}/read`).catch(console.error);

    return () => {
      socket.off('receiveMessage', handleReceiveMessage);
      socket.off('typing', handleTyping);
    };
  }, [conversationId, refetch, user?.id]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInput(e.target.value);
    
    if (!conversationId) return;
    
    socket.emit('typing', { conversationId, isTyping: true });

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing', { conversationId, isTyping: false });
    }, 2000);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !conversationId) return;

    // Simulate encryption by generating random bytes
    // In a real app, this would use `ratchetEncrypt` with the session state
    const mockCiphertextBytes = new Uint8Array(32);
    crypto.getRandomValues(mockCiphertextBytes);
    const simulatedCiphertext = toBase64(mockCiphertextBytes);
    
    // We append the original input ONLY for local UI demonstration purposes
    // A real app would NEVER send the plaintext over the network
    const ciphertext = `encrypted(${input})::${simulatedCiphertext}`; 
    
    const payload = {
      conversationId,
      ciphertext,
      timestamp: Date.now()
    };

    socket.emit('sendMessage', payload, (response: any) => {
      if (response && response.success) {
        refetch();
      }
    });
    
    setInput('');
    socket.emit('typing', { conversationId, isTyping: false });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-zinc-200 bg-white shadow-sm z-10">
        <h3 className="font-medium">Conversation</h3>
      </div>
      
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-zinc-50">
        {messages.map((msg: any) => {
          const isMine = msg.senderId === user?.id;
          
          let displayText = msg.ciphertext;
          if (msg.ciphertext.startsWith('encrypted(')) {
            // Extract the original message hidden in the mock format
            const match = msg.ciphertext.match(/^encrypted\((.*?)\)::/);
            if (match) {
              displayText = match[1];
            } else if (msg.ciphertext.endsWith(')')) {
              // Fallback for old mock format before we added random bytes
              displayText = msg.ciphertext.slice(10, -1);
            }
          }
            
          return (
            <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[70%] rounded-lg p-3 ${
                isMine ? 'bg-blue-600 text-white rounded-br-none' : 'bg-white border border-zinc-200 rounded-bl-none'
              }`}>
                <p className="text-sm break-words">{displayText}</p>
                <span className={`text-[10px] mt-1 block ${isMine ? 'text-blue-100' : 'text-zinc-400'}`}>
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
