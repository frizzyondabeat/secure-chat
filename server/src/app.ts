import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import cookieParser from 'cookie-parser';

const app = express();
const httpServer = createServer(app);

import { authRouter } from './routes/auth';
import { keysRouter } from './routes/keys';
import { messagesRouter } from './routes/messages';
import { conversationsRouter, usersRouter } from './routes/conversations';

app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true
}));
app.use(express.json());
app.use(cookieParser());

app.use('/auth', authRouter);
app.use('/keys', keysRouter);
app.use('/messages', messagesRouter);
app.use('/conversations', conversationsRouter);
app.use('/users', usersRouter);

export const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true
  }
});

// Socket.io Auth Middleware
io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) {
    return next(new Error('Unauthorized'));
  }
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET || 'fallback_secret') as jwt.JwtPayload;
    socket.data.userId = payload.sub;
    next();
  } catch (err) {
    next(new Error('Unauthorized'));
  }
});

export { httpServer, app };
