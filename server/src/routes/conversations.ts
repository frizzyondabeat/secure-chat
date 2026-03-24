import { Router } from "express";
import { prisma } from "../prisma";
import { requireAuth } from "../middleware/auth";

export const conversationsRouter = Router();

conversationsRouter.get("/", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.id;

    const participations = await prisma.conversationParticipant.findMany({
      where: { userId },
      include: {
        conversation: {
          include: {
            participants: {
              where: { userId: { not: userId } },
              include: { user: true },
            },
            messages: {
              orderBy: { timestamp: "desc" },
              take: 1,
            },
          },
        },
      },
    });

    const conversations = await Promise.all(
      participations.map(async (p) => {
        const otherParticipant = p.conversation.participants[0]?.user;
        const lastMessage = p.conversation.messages[0];

        const unreadCount = await prisma.message.count({
          where: {
            conversationId: p.conversationId,
            senderId: { not: userId },
            status: { not: "read" },
          },
        });

        return {
          id: p.conversationId,
          participant: otherParticipant
            ? {
                id: otherParticipant.id,
                username: otherParticipant.username,
              }
            : null,
          lastMessage: lastMessage
            ? {
                ciphertext: lastMessage.ciphertext,
                timestamp: lastMessage.timestamp,
                senderId: lastMessage.senderId,
              }
            : undefined,
          unreadCount,
        };
      }),
    );

    res.json({ conversations });
  } catch (err) {
    res.status(500).json({ error: "Internal server error" });
  }
});

conversationsRouter.get("/:conversationId", requireAuth, async (req, res) => {
  try {
    const conversationId = req.params.conversationId;
    const userId = (req as any).user.id;

    const convo = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        participants: {
          include: {
            user: {
              select: { id: true, username: true },
            },
          },
        },
      },
    });

    if (!convo) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    const isParticipant = convo.participants.some((p) => p.userId === userId);
    if (!isParticipant) {
      return res.status(403).json({ error: "Not a participant" });
    }

    const other = convo.participants.find((p) => p.userId !== userId)?.user;
    res.json({
      id: convo.id,
      participant: other ? { id: other.id, username: other.username } : null,
    });
  } catch {
    res.status(500).json({ error: "Internal server error" });
  }
});

conversationsRouter.post("/", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.id;
    const { participantId } = req.body;

    if (!participantId) {
      return res.status(400).json({ error: "participantId required" });
    }

    // Check if conversation already exists
    const existingConvos = await prisma.conversation.findMany({
      where: {
        AND: [
          { participants: { some: { userId } } },
          { participants: { some: { userId: participantId } } },
        ],
      },
    });

    if (existingConvos.length > 0) {
      return res.json({ conversationId: existingConvos[0].id });
    }

    const conversation = await prisma.conversation.create({
      data: {
        participants: {
          create: [{ userId }, { userId: participantId }],
        },
      },
    });

    res.json({ conversationId: conversation.id });
  } catch (err) {
    res.status(500).json({ error: "Internal server error" });
  }
});

export const usersRouter = Router();

usersRouter.get("/search", requireAuth, async (req, res) => {
  try {
    const q = req.query.q as string;
    const currentUserId = (req as any).user.id;

    let whereClause = {};
    if (q && q.length > 0) {
      whereClause = {
        username: {
          contains: q,
          mode: "insensitive",
        },
      };
    }

    // Don't include the current user in results
    const users = await prisma.user.findMany({
      where: {
        ...whereClause,
        id: { not: currentUserId },
      },
      take: 20,
      select: {
        id: true,
        username: true,
      },
    });

    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: "Internal server error" });
  }
});
