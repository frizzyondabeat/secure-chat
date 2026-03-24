---
marp: true
theme: default
paginate: true
style: |
  section {
    justify-content: flex-start;
  }
---

# E2E Encrypted Messaging Application
## Architecture & Implementation Deep Dive

---

## High-Level Architecture
- **Zero-trust server:** Acts as a blind relay and public key directory.
- **Client-side encryption:** All cryptographic operations and states are local.
- **Tech Stack:**
  - Frontend: React 18, Zustand, Dexie.js (IndexedDB)
  - Backend: Node.js, Express, Socket.IO, Prisma
  - Crypto: `libsodium-wrappers` (Ed25519, Curve25519, XChaCha20-Poly1305)

---

## Database Models: Server (PostgreSQL / Prisma)
- Stores users, conversation metadata, and encrypted messages.
- **Keys:** Identity Keys, Signed Pre-Keys, One-Time Pre-Keys.
- *The server never sees private keys or plaintext.*

## Database Models: Client (IndexedDB / Dexie.js)
- **Keys:** Local private/public key pairs.
- **Sessions:** Active Double Ratchet states.
- **Messages:** Decrypted plaintext history.

---

## E2E Encryption: Key Generation
When a user registers or recovers a session, they generate a bundle:
1. **Identity Key (IK):** Long-term Ed25519 keypair.
2. **Signed Pre-Key (SPK):** Medium-term Curve25519 keypair, signed by the IK.
3. **One-Time Pre-Keys (OPKs):** Batch of single-use Curve25519 keypairs.

---

## The X3DH Protocol
*Extended Triple Diffie-Hellman*
Alice fetches Bob's PreKey Bundle to compute a shared secret:
- `DH1` = `Alice_IK_priv` × `Bob_SPK_pub`
- `DH2` = `Alice_EK_priv` × `Bob_IK_pub`
- `DH3` = `Alice_EK_priv` × `Bob_SPK_pub`
- `DH4` = `Alice_EK_priv` × `Bob_OPK_pub`
- `MasterSecret` = HKDF(DH1 || DH2 || DH3 || DH4)

---

## Double Ratchet Algorithm
- **Asymmetric (DH) Ratchet:** Heals the channel if a key is compromised (Post-Compromise Security).
- **Symmetric Ratchet:** Hashes the Chain Key to produce Message Keys. Discards old keys (Forward Secrecy).
- **Header Encryption (HE):** Encrypts message headers (DH public key, counts) using a Header Key to prevent metadata leakage.

---

## Handling Skipped Messages
- Networks are unreliable (e.g., Message 3 arrives before Message 2).
- The Double Ratchet detects skipped message counters.
- Derives the skipped `MessageKey` and stores it securely in `skippedKeys`.
- When the delayed message arrives, it decrypts it instantly using the stored key.

---

## Client Implementation Details
- **State:** Zustand manages real-time arrays, synced with Dexie.js.
- **Logout:** Clears auth tokens but *keeps Dexie intact* to preserve keys and history.
- **Recovery:** If Dexie is wiped (new device), generates and uploads a new X3DH key bundle.
- **UX:** Undecryptable messages (e.g. self-sent from another device) fallback to "Encrypted Message" UI instead of raw errors.

---

## Backend Implementation Details
- **PreKey Distribution:** Distributes Identity, Signed, and one One-Time Pre-Key per request.
- **Message Routing:** Saves `dr1:....` ciphertexts to DB and emits via Socket.IO.
- **Authentication:** JWT tokens. Passwords hashed.
- *The backend is intentionally "dumb" about message contents.*
