import { Router } from "express";
import { prisma } from "../prisma";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";

export const keysRouter = Router();

keysRouter.get("/bundle/:userId", requireAuth, async (req, res) => {
  try {
    const userId = req.params.userId;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        identityKey: true,
        signedPreKey: true,
      },
    });

    if (!user || !user.identityKey || !user.signedPreKey) {
      return res.status(404).json({ error: "Key bundle not found" });
    }

    // Get one unused OPK
    const opk = await prisma.oneTimePreKey.findFirst({
      where: { userId, used: false },
      orderBy: { createdAt: "asc" },
    });

    if (opk) {
      // Mark as used
      await prisma.oneTimePreKey.update({
        where: { id: opk.id },
        data: { used: true },
      });
    }

    res.json({
      identityKey: {
        publicKey: user.identityKey.publicKey,
        keyId: user.identityKey.keyId,
      },
      signedPreKey: {
        publicKey: user.signedPreKey.publicKey,
        signature: user.signedPreKey.signature,
        keyId: user.signedPreKey.keyId,
      },
      oneTimePreKey: opk
        ? {
            publicKey: opk.publicKey,
            keyId: opk.keyId,
          }
        : undefined,
    });
  } catch (err) {
    res.status(500).json({ error: "Internal server error" });
  }
});

keysRouter.get("/opk-count/:userId", requireAuth, async (req, res) => {
  try {
    const userId = req.params.userId;
    const count = await prisma.oneTimePreKey.count({
      where: { userId, used: false },
    });
    res.json({ count });
  } catch (err) {
    res.status(500).json({ error: "Internal server error" });
  }
});

const uploadIdentitySchema = z.object({
  identityKey: z.object({
    publicKey: z.string(),
    keyId: z.number(),
  }),
  signedPreKey: z.object({
    publicKey: z.string(),
    signature: z.string(),
    keyId: z.number(),
  }),
  oneTimePreKeys: z.array(
    z.object({
      publicKey: z.string(),
      keyId: z.number(),
    }),
  ),
});

keysRouter.post("/upload-identity", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const data = uploadIdentitySchema.parse(req.body);

    // Delete old keys to reset identity
    await prisma.oneTimePreKey.deleteMany({ where: { userId } });
    await prisma.signedPreKey.deleteMany({ where: { userId } });
    await prisma.identityKey.deleteMany({ where: { userId } });

    // Insert new keys
    await prisma.identityKey.create({
      data: {
        userId,
        publicKey: data.identityKey.publicKey,
        keyId: data.identityKey.keyId,
      },
    });

    await prisma.signedPreKey.create({
      data: {
        userId,
        publicKey: data.signedPreKey.publicKey,
        signature: data.signedPreKey.signature,
        keyId: data.signedPreKey.keyId,
      },
    });

    await prisma.oneTimePreKey.createMany({
      data: data.oneTimePreKeys.map((k) => ({
        userId,
        publicKey: k.publicKey,
        keyId: k.keyId,
      })),
    });

    res.status(201).send();
  } catch (err) {
    res.status(400).json({ error: "Invalid request" });
  }
});

const uploadOpkSchema = z.object({
  oneTimePreKeys: z.array(
    z.object({
      publicKey: z.string(),
      keyId: z.number(),
    }),
  ),
});

keysRouter.post("/upload-opks", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const data = uploadOpkSchema.parse(req.body);

    await prisma.oneTimePreKey.createMany({
      data: data.oneTimePreKeys.map((k) => ({
        userId,
        publicKey: k.publicKey,
        keyId: k.keyId,
      })),
    });

    res.status(201).send();
  } catch (err) {
    res.status(400).json({ error: "Invalid request" });
  }
});
