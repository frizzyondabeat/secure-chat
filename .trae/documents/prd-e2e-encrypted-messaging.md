## 1. Product Overview

A secure messaging application that provides end-to-end encryption using military-grade cryptographic protocols (X3DH and Double Ratchet), ensuring complete privacy for one-on-one text conversations. The app treats the server as untrusted, with all encryption/decryption happening exclusively on the client side.

Target users include privacy-conscious individuals, journalists, activists, and anyone requiring confidential communication. The product solves the problem of message interception and unauthorized access by implementing zero-trust architecture where even the service provider cannot read messages.

## 2. Core Features

### 2.1 User Roles

| Role | Registration Method | Core Permissions |
|------|---------------------|------------------|
| User | Username + password registration | Send/receive encrypted messages, manage conversations, view safety numbers, rotate security keys |

### 2.2 Feature Module

Our encrypted messaging application consists of the following main pages:

1. **Login page**: Username/password authentication, session management
2. **Register page**: Account creation with X3DH key generation
3. **Conversations page**: Chat list with previews, unread badges, last message timestamps
4. **New conversation page**: User search by username, X3DH handshake initiation
5. **Chat page**: Encrypted messaging interface, infinite scroll, delivery status indicators
6. **Contact info page**: Safety numbers display, security verification

### 2.3 Page Details

| Page Name | Module Name | Feature description |
|-----------|-------------|---------------------|
| Login page | Authentication form | Username/password input with validation, submit authentication request, handle JWT token storage, redirect to conversations on success |
| Register page | Registration form | Username/password input, client-side X3DH key generation, upload public keys to server, create encrypted local key storage, redirect to login after completion |
| Conversations page | Conversation list | Display all user conversations sorted by last message time, show unread message badges, display last message preview, navigate to specific chat on selection |
| New conversation page | User search | Search users by username, display search results, initiate X3DH key exchange when starting new conversation, show loading states during handshake |
| Chat page | Message interface | Display message history with infinite scroll, send encrypted messages with real-time delivery, show typing indicators, display message timestamps and delivery status |
| Contact info page | Security verification | Display safety numbers for identity verification, show contact details, provide manual security key verification option |

## 3. Core Process

### User Authentication Flow
1. User registers with username/password
2. Client generates X3DH key pairs (Identity Key, Signed PreKey, One-Time PreKeys)
3. Public keys uploaded to server, private keys encrypted and stored locally via Dexie
4. User logs in with credentials, receives JWT tokens
5. Client derives encryption key from password to unlock local key storage
6. Socket.IO connection established with JWT authentication

### Message Exchange Flow
1. User selects conversation or starts new one
2. For new conversations: X3DH handshake performed to establish shared secret
3. Double Ratchet algorithm initialized with shared secret
4. User types message, client encrypts using current message key
5. Encrypted message sent via Socket.IO to server
6. Server stores ciphertext and forwards to recipient
7. Recipient client decrypts using Double Ratchet algorithm
8. Message keys discarded after single use

### Key Rotation Process
1. Signed PreKeys automatically rotated every 7 days
2. One-Time PreKeys replenished when count drops below 10
3. Double Ratchet advances with each message, providing forward secrecy
4. Old keys securely deleted after rotation periods

```mermaid
graph TD
    A[Landing Page] --> B{Authenticated?}
    B -->|No| C[Login Page]
    B -->|Yes| D[Conversations Page]
    C --> E[Register Page]
    C --> D
    E --> C
    D --> F[New Conversation Page]
    D --> G[Chat Page]
    G --> H[Contact Info Page]
    F --> G
```

## 4. User Interface Design

### 4.1 Design Style
- **Primary colors**: Deep blue (#1E40AF) for headers, emerald (#10B981) for sent messages
- **Secondary colors**: Gray palette for backgrounds (#F9FAFB, #E5E7EB, #6B7280)
- **Button style**: Rounded corners (8px radius), subtle shadows, hover states
- **Font**: System-ui stack with 14px base size, 16px for messages, 12px for timestamps
- **Layout**: Card-based conversation list, full-height chat interface
- **Icons**: Minimalist line icons for actions, double checkmarks for delivery status

### 4.2 Page Design Overview

| Page Name | Module Name | UI Elements |
|-----------|-------------|-------------|
| Login page | Authentication form | Centered card layout with logo, username/password inputs with icons, primary blue submit button, link to registration |
| Register page | Registration form | Similar to login with additional password confirmation field, security information banner about key generation |
| Conversations page | Conversation list | Full-width list with avatar placeholders, contact names, last message preview in gray, unread count badges in blue, timestamp alignment |
| New conversation page | User search | Search input with magnifying glass icon, user results list with avatars and usernames, loading spinner during search |
| Chat page | Message interface | Full-height layout with header showing contact name and status, message bubbles with timestamps, input field with send button, typing indicator |
| Contact info page | Security verification | Card layout showing safety numbers in grouped format, verification instructions, contact details section |

### 4.3 Responsiveness
Desktop-first design approach with mobile adaptation. Chat interface adapts to full-screen on mobile with collapsible conversation list. Touch-optimized message input and scrolling. Responsive breakpoints at 768px and 1024px for optimal mobile and tablet experience.

### 4.4 3D Scene Guidance
Not applicable - this is a 2D messaging application with standard web interface components.