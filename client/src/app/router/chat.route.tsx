import ChatLayout from '@/modules/chat/layouts/ChatLayout';
import ChatRoom from '@/pages/ChatRoom';
import EmptyChat from '@/pages/EmptyChat';

export const chatRoutes = {
  element: ChatLayout,
  children: [
    {
      index: true,
      element: <EmptyChat />
    },
    {
      path: 'c/:conversationId',
      element: <ChatRoom />
    }
  ]
};
