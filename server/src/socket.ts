import { io } from "./app";
import { prisma } from "./prisma";

const onlineUsers = new Map<string, string>(); // userId -> socketId

io.on("connection", async (socket) => {
  const userId = socket.data.userId;
  if (userId) {
    onlineUsers.set(userId, socket.id);
    
    // Broadcast to all users that this user is now online
    socket.broadcast.emit("userOnline", { userId });
    
    // Send the current online users list to the newly connected user
    socket.emit("onlineUsers", { userIds: Array.from(onlineUsers.keys()) });
  }

  socket.on("disconnect", () => {
    if (userId) {
      onlineUsers.delete(userId);
      // Broadcast to all users that this user is now offline
      io.emit("userOffline", { userId });
    }
  });
  
  // Allow clients to request the current online users list
  socket.on("getOnlineUsers", () => {
    socket.emit("onlineUsers", { userIds: Array.from(onlineUsers.keys()) });
  });

  socket.on("sendMessage", async (data, callback) => {
    try {
      const { conversationId, ciphertext, timestamp } = data;

      const message = await prisma.message.create({
        data: {
          conversationId,
          senderId: userId,
          ciphertext,
          timestamp: new Date(timestamp),
          status: "sent",
        },
      });

      if (typeof callback === "function") {
        callback({ success: true, messageId: message.id });
      }

      // Find recipient
      const participant = await prisma.conversationParticipant.findFirst({
        where: {
          conversationId,
          userId: { not: userId },
        },
      });

      if (participant) {
        const recipientSocketId = onlineUsers.get(participant.userId);
        if (recipientSocketId) {
          io.to(recipientSocketId).emit("receiveMessage", {
            id: message.id,
            conversationId,
            senderId: userId,
            ciphertext,
            timestamp: message.timestamp,
          });

          await prisma.message.update({
            where: { id: message.id },
            data: { status: "delivered" },
          });

          // Ack to sender
          socket.emit("messageStatus", { id: message.id, status: "delivered" });
        } else {
          // Keep as sent/delivered
          await prisma.message.update({
            where: { id: message.id },
            data: { status: "delivered" },
          });
        }
      }
    } catch (err) {
      console.error("sendMessage error", err);
      if (typeof callback === "function") {
        callback({ success: false });
      }
    }
  });

  socket.on("typing", async (data) => {
    const { conversationId, isTyping } = data;

    const participant = await prisma.conversationParticipant.findFirst({
      where: {
        conversationId,
        userId: { not: userId },
      },
    });

    if (participant) {
      const recipientSocketId = onlineUsers.get(participant.userId);
      if (recipientSocketId) {
        io.to(recipientSocketId).emit("typing", {
          conversationId,
          userId,
          isTyping,
        });
      }
    }
  });
});
