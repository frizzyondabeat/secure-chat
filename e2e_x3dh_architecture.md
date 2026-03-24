# E2E Encrypted Messaging Application - Architecture Deep Dive

This is a comprehensive breakdown of the **E2E Encrypted Messaging Application** (`e2e_x3dh`). This project is a highly secure, real-time chat application built as a full-stack monorepo. It leverages modern cryptographic protocols—specifically the **X3DH (Extended Triple Diffie-Hellman)** key agreement and the **Double Ratchet Algorithm with Header Encryption**—to guarantee forward secrecy and post-compromise security.

---

## 1. High-Level Architecture

The application follows a client-server architecture with an emphasis on "zero-trust" on the server side. The server acts as a blind relay for messages and a public key directory, while all cryptographic operations and message states are maintained locally on the clients.

```mermaid
graph TD
    subgraph Client Application [Frontend - React + Vite]
        UI[UI Components & Pages]
        State[Zustand & TanStack Query]
        Crypto[libsodium E2EE Engine]
        LocalDB[(Dexie.js IndexedDB)]
        
        UI <--> State
        State <--> Crypto
        Crypto <--> LocalDB
        State <--> LocalDB
    end

    subgraph Backend Server [Node.js + Express]
        API[REST API Controllers]
        WS[Socket.IO Real-time Relay]
        Auth[JWT Authentication]
        Prisma[Prisma ORM]
        
        API <--> Auth
        API <--> Prisma
        WS <--> Prisma
    end

    Database[(PostgreSQL Database)]

    State -- REST Axios --> API
    State -- WebSocket --> WS
    Prisma --> Database
```

### Tech Stack
- **Frontend:** React 18, TypeScript, TailwindCSS, Vite, Zustand (state), React Query (data fetching), Dexie.js (local IndexedDB).
- **Backend:** Node.js, Express, Socket.IO, Prisma ORM.
- **Database:** PostgreSQL.
- **Cryptography:** `libsodium-wrappers` (Ed25519, Curve25519, XChaCha20-Poly1305).

---

## 2. Database Schema & Models

The system utilizes two distinct databases: the Server Database (PostgreSQL) for routing and key distribution, and the Client Database (IndexedDB) for securing local cryptographic states and decrypted messages.

### Server-Side Data Model (Prisma / PostgreSQL)
The server stores user credentials, encrypted messages (temporarily or permanently as ciphertext), and the public keys required to initiate chats. **The server never sees private keys or plaintext.**

```mermaid
erDiagram
    USER ||--o{ CONVERSATION_PARTICIPANT : "participates in"
    USER ||--o{ MESSAGE : "sends"
    USER ||--o{ IDENTITY_KEY : "publishes"
    USER ||--o{ SIGNED_PRE_KEY : "publishes"
    USER ||--o{ ONE_TIME_PRE_KEY : "publishes"
    
    CONVERSATION ||--o{ MESSAGE : "contains"
    CONVERSATION ||--o{ CONVERSATION_PARTICIPANT : "has"

    USER {
        uuid id PK
        string username UK
        string passwordHash
    }
    
    CONVERSATION {
        uuid id PK
        datetime createdAt
    }
    
    MESSAGE {
        uuid id PK
        uuid conversationId FK
        uuid senderId FK
        string ciphertext "Encrypted RatchetPacketV1"
        string status "sent/delivered/read"
    }
    
    IDENTITY_KEY {
        uuid id PK
        uuid userId FK
        string publicKey "Base64 Ed25519"
        int keyId
    }
    
    SIGNED_PRE_KEY {
        uuid id PK
        uuid userId FK
        string publicKey
        string signature "Ed25519 Sig"
    }
    
    ONE_TIME_PRE_KEY {
        uuid id PK
        uuid userId FK
        string publicKey
        boolean used
    }
```

- **Users:** Stores authentication credentials (hashed passwords).
- **Conversations:** Metadata for chat threads.
- **Messages:** Stores the `dr1:...` ciphertext payload.
- **Keys:** `IdentityKey`, `SignedPreKey`, and `OneTimePreKey` records for each user.

### Client-Side Data Model (Dexie.js / IndexedDB)
Because messages can only be decrypted locally, the client must persist the Ratchet state, keys, and decrypted message history in the browser using Dexie.js.

- **`identityKeys` / `preKeys` / `signedPreKeys`**: Stores the local user's **Private + Public Key Pairs**.
- **`sessions`**: Stores the active Double Ratchet state for every conversation (Root Keys, Chain Keys, Header Keys, Send/Receive counts).
- **`skippedKeys`**: Stores Message Keys for messages that arrived out of order, allowing them to be decrypted when they finally arrive.
- **`messages`**: Stores the **decrypted plaintext** of messages, as well as sending status.

---

## 3. E2E Encryption Implementation to the Minute Detail

The cryptography implementation uses `@noble/hashes` for KDFs and `libsodium` for elliptic curve operations. It perfectly mirrors the Signal Protocol.

### A. Key Generation & Types
When a user registers (or recovers their session), the client generates a bundle of keys:
1. **Identity Key (IK):** A long-term Ed25519 keypair. It is converted to Curve25519 for Diffie-Hellman operations.
2. **Signed Pre-Key (SPK):** A medium-term Curve25519 keypair, signed by the Identity Key to prove ownership.
3. **One-Time Pre-Keys (OPKs):** A batch of single-use Curve25519 keypairs.

### B. The X3DH Protocol (Extended Triple Diffie-Hellman)
When Alice wants to message Bob for the first time, she fetches Bob's PreKey Bundle from the server and performs X3DH to establish a shared secret without Bob needing to be online.

1. Alice generates an Ephemeral Keypair (`EK`).
2. She performs up to 4 Diffie-Hellman (DH) calculations using libsodium's `crypto_scalarmult`:
   - `DH1` = `Alice_IK_private` × `Bob_SPK_public`
   - `DH2` = `Alice_EK_private` × `Bob_IK_public`
   - `DH3` = `Alice_EK_private` × `Bob_SPK_public`
   - `DH4` = `Alice_EK_private` × `Bob_OPK_public` (if Bob has an OPK available)
3. She concatenates these 4 shared secrets: `KM = DH1 || DH2 || DH3 || DH4`.
4. She derives a **Master Secret** using HKDF (HMAC-based Key Derivation Function) with SHA-256: `MasterSecret = HKDF(KM)`.

### C. Double Ratchet with Header Encryption (HE)
The `MasterSecret` from X3DH is immediately fed into the Double Ratchet initialization to generate the Root Key (`RK`), Header Keys (`HK`), and Next Header Keys (`NHK`). 

**The Ratchet has two layers:**
1. **Asymmetric (DH) Ratchet:** Every time a message includes a new ephemeral public key in its header, a new DH shared secret is computed. This secret is fed into the Root Key KDF to generate new Chain Keys (`CKs`, `CKr`). This provides **Post-Compromise Security**.
2. **Symmetric Ratchet:** For every message sent, the Chain Key is hashed to produce a Message Key (`MK`) and the *next* Chain Key. The old `MK` is discarded. This provides **Forward Secrecy**.

**Header Encryption (HE):**
To prevent network eavesdroppers from knowing which devices are communicating within a stream, message headers (which contain the DH public key and message numbers) are encrypted using the Header Key (`HKs`).

### D. Skipped Message Keys
Networks are unreliable. Message #3 might arrive before Message #2. 
When the Double Ratchet detects a jump in the message counter, it mathematically derives the `MessageKey` for #2, stores it securely in Dexie's `skippedKeys` table, and proceeds to decrypt #3. When #2 eventually arrives via Socket.IO, it fetches the skipped key and decrypts it instantly.

---

## 4. Client Implementation Details

- **State Management:** Zustand handles real-time message arrays (`chat.store.ts`), synced with local DB.
- **Handling E2EE Edge Cases (Logout/Recovery):**
  - The logout function clears auth tokens but **intentionally does not wipe the Dexie database**. Wiping it would destroy the user's private keys and unrecoverable message history.
  - On login, the app checks if Dexie has an `IdentityKey`. If empty (e.g., new device), it immediately generates a new X3DH bundle and uploads it to `/keys/upload-identity`.
  - If a user sends a message from another device, this device might fetch the ciphertext but lack the session state to decrypt it. The UI gracefully falls back to styling these as an "Encrypted Message" with a lock icon.

---

## 5. Backend Implementation Details

The backend is intentionally "dumb" regarding message contents—it is a secure router.

- **PreKey Distribution:** Distributes keys on demand. Pops *one* `OneTimePreKey` off the stack (marking it as `used = true`).
- **Message Routing:** Saves the `dr1:....` ciphertext to PostgreSQL and emits the message via Socket.IO to the recipient's connected room.
- **Authentication:** JWTs are used for authentication. Passwords are hashed before entering PostgreSQL.

---

## 6. Summary of Data Flow

```mermaid
sequenceDiagram
    participant A as Alice (Client)
    participant S as Server
    participant B as Bob (Client)

    Note over B: 1. Registration
    B->>S: Upload IK, SPK, and batch of OPKs

    Note over A: 2. Initiating Chat
    A->>S: GET /keys/bundle/Bob
    S-->>A: Bob's IK, SPK, and 1 OPK
    
    Note over A: 3. X3DH & First Message
    A->>A: Compute MasterSecret via X3DH
    A->>A: Initialize Double Ratchet
    A->>A: Encrypt "Hello" -> Ciphertext
    A->>S: Send Ciphertext (includes Alice's public keys in payload)
    
    S->>B: WebSocket Emit: Ciphertext
    
    Note over B: 4. Receiving First Message
    B->>B: Parse Ciphertext PreKey info
    B->>B: Compute MasterSecret via X3DH (Bob side)
    B->>B: Initialize Double Ratchet
    B->>B: Decrypt Ciphertext -> "Hello"
```
