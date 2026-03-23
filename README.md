# End-to-End Encrypted Chat App (X3DH + Double Ratchet)

This project is a minimal, proof-of-concept web-based chat application demonstrating state-of-the-art End-to-End Encryption (E2EE) using the **X3DH** (Extended Triple Diffie-Hellman) key agreement protocol and the **Double Ratchet** algorithm, inspired by the Signal Protocol.

## Tech Stack

- **Monorepo**: Turborepo (or pnpm workspaces)
- **Frontend**: React, TypeScript, Vite, Tailwind CSS, Zustand, TanStack Query, Dexie.js (IndexedDB)
- **Backend**: Node.js, Express, TypeScript, Socket.IO, Prisma, PostgreSQL
- **Cryptography**: `libsodium-wrappers` (XChaCha20-Poly1305, Ed25519), `@noble/hashes` (HKDF, SHA-256)

## Architecture Overview

- **Key Management**: Users generate Identity Keys, Signed Pre-Keys, and One-Time Pre-Keys locally. The public parts are uploaded to the backend.
- **Session Setup**: X3DH is used to establish a shared master secret asynchronously, even if the recipient is offline.
- **Message Encryption**: The Double Ratchet algorithm provides Forward Secrecy and Post-Compromise Security.
- **Local Storage**: All private key material is encrypted at rest in IndexedDB (using Dexie.js) and never leaves the client device.

## Getting Started

### Prerequisites

- Node.js (v18+)
- pnpm
- Docker and Docker Compose (for PostgreSQL)

### Setup

1. Start the PostgreSQL database:

   ```bash
   docker-compose up -d
   ```

2. Install dependencies:

   ```bash
   pnpm install
   ```

3. Setup the database schema:

   ```bash
   cd server
   npx prisma migrate dev
   ```

4. Start the development servers:
   ```bash
   # From the root directory
   pnpm run dev
   ```

## Testing

The repository includes unit tests for the cryptographic functions and integration tests for the database and Socket.IO layers.

```bash
# Run client tests (Crypto, Dexie DB)
cd client
npx vitest run

# Run server tests (Socket.IO integration)
cd server
npx vitest run
```

## Security Disclaimer

This project is an educational demonstration of E2EE concepts. While it uses robust primitives (libsodium), it has not been audited by security professionals. Do not use this implementation for transmitting sensitive data in production without a thorough security review.
