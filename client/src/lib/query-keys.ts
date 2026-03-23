export const QUERY_KEYS = {
  CONVERSATIONS: ['conversations'],
  CONVERSATION: (id: string) => ['conversations', id],
  MESSAGES: (conversationId: string) => ['messages', conversationId],
  USER_SEARCH: (q: string) => ['users', 'search', q],
  OPK_COUNT: (userId: string) => ['opk-count', userId],
};
