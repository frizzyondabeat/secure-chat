import { Router } from 'express';
import { prisma } from '../prisma';
import { requireAuth } from '../middleware/auth';

export const messagesRouter = Router();

// IMPORTANT: Static routes must come BEFORE dynamic routes
// Otherwise /missed would be matched by /:conversationId

messagesRouter.get('/missed', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.id;

    const messages = await prisma.message.findMany({
      where: {
        status: { in: ['sent', 'delivered'] },
        conversation: {
          participants: {
            some: { userId }
          }
        },
        senderId: { not: userId }
      },
      orderBy: { timestamp: 'asc' }
    });

    res.json({
      messages: messages.map(m => ({
        id: m.id,
        conversationId: m.conversationId,
        senderId: m.senderId,
        ciphertext: m.ciphertext,
        timestamp: m.timestamp
      }))
    });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

messagesRouter.get('/:conversationId', requireAuth, async (req, res) => {
  try {
    const conversationId = req.params.conversationId;
    const userId = (req as any).user.id;
    const limit = Number(req.query.limit) || 50;
    const before = req.query.before as string | undefined;

    // Verify participation
    const participant = await prisma.conversationParticipant.findUnique({
      where: {
        conversationId_userId: { conversationId, userId }
      }
    });

    if (!participant) {
      return res.status(403).json({ error: 'Not a participant' });
    }

    let query: any = { conversationId };
    if (before) {
      const cursorMessage = await prisma.message.findUnique({ where: { id: before } });
      if (cursorMessage) {
        query.timestamp = { lt: cursorMessage.timestamp };
      }
    }

    const messages = await prisma.message.findMany({
      where: query,
      orderBy: { timestamp: 'desc' },
      take: limit,
    });

    // Mark as read for messages not sent by me
    const unreadMessages = messages.filter(m => m.senderId !== userId && m.status !== 'read');
    if (unreadMessages.length > 0) {
      await prisma.message.updateMany({
        where: { id: { in: unreadMessages.map(m => m.id) } },
        data: { status: 'read' }
      });
    }

    const oldestMessage = messages[messages.length - 1];

    res.json({
      messages: messages.map(m => ({
        id: m.id,
        senderId: m.senderId,
        ciphertext: m.ciphertext,
        timestamp: m.timestamp,
        status: m.status
      })),
      oldestMessageId: messages.length === limit ? oldestMessage?.id : undefined
    });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

messagesRouter.post('/:conversationId/read', requireAuth, async (req, res) => {
  try {
    const conversationId = req.params.conversationId;
    const userId = (req as any).user.id;

    await prisma.message.updateMany({
      where: {
        conversationId,
        senderId: { not: userId },
        status: { not: 'read' }
      },
      data: { status: 'read' }
    });

    res.status(204).send();
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});
