import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as Client } from 'socket.io-client';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret';

describe('Socket.IO Integration', () => {
  let io: Server, serverSocket: any, clientSocket: any;
  let port: number;

  beforeAll(() => {
    return new Promise<void>((resolve) => {
      const httpServer = createServer();
      io = new Server(httpServer);
      
      // Simple auth middleware for test
      io.use((socket, next) => {
        const token = socket.handshake.auth.token;
        if (!token) return next(new Error('Unauthorized'));
        try {
          jwt.verify(token, JWT_SECRET);
          next();
        } catch (e) {
          next(new Error('Unauthorized'));
        }
      });

      io.on('connection', (socket) => {
        serverSocket = socket;
        socket.on('sendMessage', (data) => {
          // Echo back for test
          socket.emit('receiveMessage', data);
        });
      });

      httpServer.listen(() => {
        port = (httpServer.address() as any).port;
        resolve();
      });
    });
  });

  afterAll(() => {
    io.close();
    if (clientSocket) {
      clientSocket.close();
    }
  });

  it('should reject connection without token', () => {
    return new Promise<void>((resolve) => {
      clientSocket = Client(`http://localhost:${port}`);
      clientSocket.on('connect_error', (err: any) => {
        expect(err.message).toBe('Unauthorized');
        clientSocket.close();
        resolve();
      });
    });
  });

  it('should accept connection with valid token and deliver message', () => {
    return new Promise<void>((resolve) => {
      const token = jwt.sign({ sub: 'user1' }, JWT_SECRET);
      clientSocket = Client(`http://localhost:${port}`, {
        auth: { token }
      });

      clientSocket.on('connect', () => {
        clientSocket.emit('sendMessage', { text: 'hello' });
      });

      clientSocket.on('receiveMessage', (data: any) => {
        expect(data.text).toBe('hello');
        clientSocket.close();
        resolve();
      });
    });
  });
});
