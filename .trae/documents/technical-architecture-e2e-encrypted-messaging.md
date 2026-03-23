## 1. Architecture design

```mermaid
graph TD
    A[User Browser] --> B[React Frontend Application]
    B --> C[Express Backend API]
    C --> D[PostgreSQL Database]
    B --> E[Socket.IO WebSocket]
    E --> C
    B --> F[Dexie.js IndexedDB]
    
    subgraph "Frontend Layer"
        B
        F
    end
    
    subgraph "Backend Layer"
        C
        E
    end
    
    subgraph "Data Layer"
        D
    end
```

## 2. Technology Description

- **Frontend**: React@18 + TypeScript + TailwindCSS@3 + Vite
- **Initialization Tool**: vite-init
- **Backend**: Node.js + Express@4 + TypeScript
- **Database**: PostgreSQL via Prisma ORM
- **Real-time**: Socket.IO WebSocket layer
- **Crypto**: libsodium-wrappers for X3DH and Double Ratchet
- **Client Storage**: Dexie.js for IndexedDB management
- **State Management**: Zustand for client state, TanStack Query v5 for server state
- **HTTP Client**: Axios with JWT refresh interceptors

## 3. Route definitions

| Route | Purpose |
|-------|---------|
| / | Landing page with authentication guard |
| /login | User authentication with username/password |
| /register | New user registration with X3DH key generation |
| /conversations | Main chat list interface |
| /conversations/new | User search and new conversation creation |
| /conversations/:conversationId | Active chat interface with message history |
| /conversations/:conversationId/info | Contact details and safety numbers |

## 4. API definitions

### 4.1 Authentication APIs

**POST /auth/register**
```
Request:
{
  username: string,
  password: string,
  identityKey: {
    publicKey: string,
    keyId: number
  },
  signedPreKey: {
    publicKey: string,
    signature: string,
    keyId: number
  },
  oneTimePreKeys: Array<{
    publicKey: string,
    keyId: number
  }>
}

Response:
{
  user: {
    id: string,
    username: string
  },
  accessToken: string
}
```

**POST /auth/login**
```
Request:
{
  username: string,
  password: string
}

Response:
{
  user: {
    id: string,
    username: string
  },
  accessToken: string
}
```

**POST /auth/refresh**
```
Request: (httpOnly cookie with refresh token)

Response:
{
  accessToken: string
}
```

**POST /auth/logout**
```
Request: Authorization header with access token

Response: 204 No Content
```

### 4.2 Key Management APIs

**GET /keys/bundle/:userId**
```
Response:
{
  identityKey: {
    publicKey: string,
    keyId: number
  },
  signedPreKey: {
    publicKey: string,
    signature: string,
    keyId: number
  },
  oneTimePreKey?: {
    publicKey: string,
    keyId: number
  }
}
```

**GET /keys/opk-count/:userId**
```
Response:
{
  count: number
}
```

**POST /keys/upload-opks**
```
Request:
{
  oneTimePreKeys: Array<{
    publicKey: string,
    keyId: number
  }>
}

Response: 201 Created
```

### 4.3 Message APIs

**GET /messages/:conversationId**
```
Query Parameters:
- before: string (messageId cursor)
- limit: number (default: 50)

Response:
{
  messages: Array<{
    id: string,
    senderId: string,
    ciphertext: string,
    timestamp: string,
    status: 'sent' | 'delivered' | 'read'
  }>,
  oldestMessageId?: string
}
```

**GET /messages/missed**
```
Response:
{
  messages: Array<{
    id: string,
    conversationId: string,
    senderId: string,
    ciphertext: string,
    timestamp: string
  }>
}
```

**POST /conversations/:conversationId/read**
```
Request: Empty body

Response: 204 No Content
```

### 4.4 Conversation APIs

**GET /conversations**
```
Response:
{
  conversations: Array<{
    id: string,
    participant: {
      id: string,
      username: string
    },
    lastMessage?: {
      ciphertext: string,
      timestamp: string,
      senderId: string
    },
    unreadCount: number
  }>
}
```

**POST /conversations**
```
Request:
{
  participantId: string
}

Response:
{
  conversationId: string
}
```

**GET /users/search**
```
Query Parameters:
- q: string (username search query)

Response:
{
  users: Array<{
    id: string,
    username: string
  }>
}
```

## 5. Server architecture diagram

```mermaid
graph TD
    A[Client Requests] --> B[Authentication Middleware]
    B --> C[Route Controllers]
    C --> D[Service Layer]
    D --> E[Prisma ORM]
    E --> F[(PostgreSQL)]
    
    G[Socket.IO Events] --> H[Socket Middleware]
    H --> I[Socket Handlers]
    I --> D
    
    subgraph "Express Server"
        B
        C
        D
        H
        I
    end
    
    subgraph "Data Access"
        E
        F
    end
```

## 6. Data model

### 6.1 Data model definition

```mermaid
erDiagram
    USER ||--o{ CONVERSATION : participates
    USER ||--o{ MESSAGE : sends
    USER ||--o{ IDENTITY_KEY : owns
    USER ||--o{ SIGNED_PRE_KEY : owns
    USER ||--o{ ONE_TIME_PRE_KEY : owns
    CONVERSATION ||--o{ MESSAGE : contains
    CONVERSATION }o--o{ USER : has_participants

    USER {
        string id PK
        string username UK
        string passwordHash
        datetime createdAt
        datetime updatedAt
    }
    
    CONVERSATION {
        string id PK
        datetime createdAt
        datetime updatedAt
    }
    
    MESSAGE {
        string id PK
        string conversationId FK
        string senderId FK
        string ciphertext
        string timestamp
        string status
    }
    
    IDENTITY_KEY {
        string id PK
        string userId FK
        string publicKey
        number keyId
        datetime createdAt
    }
    
    SIGNED_PRE_KEY {
        string id PK
        string userId FK
        string publicKey
        string signature
        number keyId
        datetime createdAt
    }
    
    ONE_TIME_PRE_KEY {
        string id PK
        string userId FK
        string publicKey
        number keyId
        boolean used
        datetime createdAt
    }
    
    CONVERSATION_PARTICIPANT {
        string conversationId FK
        string userId FK
        datetime joinedAt
    }
```

### 6.2 Data Definition Language

```sql
-- Users table
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Conversations table
CREATE TABLE conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Conversation participants
CREATE TABLE conversation_participants (
    conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    PRIMARY KEY (conversation_id, user_id)
);

-- Messages table
CREATE TABLE messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id UUID REFERENCES users(id) ON DELETE CASCADE,
    ciphertext TEXT NOT NULL,
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    status VARCHAR(20) DEFAULT 'sent' CHECK (status IN ('sent', 'delivered', 'read')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Identity keys
CREATE TABLE identity_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    public_key TEXT NOT NULL,
    key_id INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(user_id)
);

-- Signed pre-keys
CREATE TABLE signed_pre_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    public_key TEXT NOT NULL,
    signature TEXT NOT NULL,
    key_id INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(user_id)
);

-- One-time pre-keys
CREATE TABLE one_time_pre_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    public_key TEXT NOT NULL,
    key_id INTEGER NOT NULL,
    used BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(key_id, user_id)
);

-- Indexes for performance
CREATE INDEX idx_messages_conversation_timestamp ON messages(conversation_id, timestamp DESC);
CREATE INDEX idx_messages_sender ON messages(sender_id);
CREATE INDEX idx_conversation_participants_user ON conversation_participants(user_id);
CREATE INDEX idx_one_time_pre_keys_user_unused ON one_time_pre_keys(user_id, used) WHERE used = FALSE;
CREATE INDEX idx_signed_pre_keys_user ON signed_pre_keys(user_id);
CREATE INDEX idx_identity_keys_user ON identity_keys(user_id);