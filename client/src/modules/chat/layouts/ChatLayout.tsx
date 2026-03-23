import { useEffect } from 'react';
import { Outlet, useNavigate, Link } from 'react-router-dom';
import { useAuthStore } from '@/store/auth.store';
import { socket } from '@/lib/socket';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import { QUERY_KEYS } from '@/lib/query-keys';
import { initCrypto } from '@/crypto/x3dh';
import { initRatchetCrypto } from '@/crypto/ratchet';

export default function ChatLayout() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();

  useEffect(() => {
    // Init crypto on app load
    Promise.all([initCrypto(), initRatchetCrypto()]).catch(console.error);
    
    socket.connect();
    return () => {
      socket.disconnect();
    };
  }, []);

  const { data: conversationsData } = useQuery({
    queryKey: QUERY_KEYS.CONVERSATIONS,
    queryFn: async () => {
      const { data } = await api.get('/conversations');
      return data.conversations;
    }
  });

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="flex h-screen bg-white">
      {/* Sidebar */}
      <div className="w-80 border-r border-zinc-200 flex flex-col">
        <div className="p-4 border-b border-zinc-200 flex justify-between items-center bg-zinc-50">
          <div>
            <h2 className="font-semibold text-lg">Chats</h2>
            <span className="text-xs text-zinc-500">@{user?.username}</span>
          </div>
          <div className="flex gap-2">
            <button 
              onClick={async () => {
                const username = prompt('Enter exact username to chat with:');
                if (username) {
                  try {
                    // Find user first
                    const { data: usersData } = await api.get(`/users/search?q=${username}`);
                    const user = usersData.users.find((u: any) => u.username === username);
                    if (!user) {
                      alert('User not found!');
                      return;
                    }
                    // Create conversation
                    const { data } = await api.post('/conversations', { participantId: user.id });
                    navigate(`/c/${data.conversationId}`);
                  } catch (err: any) {
                    alert(err.response?.data?.error || 'Failed to start conversation');
                  }
                }
              }}
              className="text-sm text-blue-600 hover:text-blue-800 font-medium"
            >
              New Chat
            </button>
            <button 
              onClick={handleLogout}
              className="text-sm text-zinc-600 hover:text-zinc-900"
            >
              Logout
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {conversationsData?.map((conv: any) => (
            <Link 
              key={conv.id} 
              to={`/c/${conv.id}`}
              className="block p-4 border-b border-zinc-100 hover:bg-zinc-50"
            >
              <div className="flex justify-between items-start">
                <span className="font-medium">{conv.participant?.username || 'Unknown'}</span>
                {conv.unreadCount > 0 && (
                  <span className="bg-blue-600 text-white text-xs rounded-full h-5 w-5 flex items-center justify-center">
                    {conv.unreadCount}
                  </span>
                )}
              </div>
              <p className="text-sm text-zinc-500 truncate mt-1">
                {conv.lastMessage ? 'Encrypted message' : 'No messages yet'}
              </p>
            </Link>
          ))}
          {(!conversationsData || conversationsData.length === 0) && (
            <div className="p-4 text-center text-zinc-500 text-sm">
              No conversations yet
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col">
        <Outlet />
      </div>
    </div>
  );
}
