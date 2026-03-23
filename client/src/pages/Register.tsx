import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { api } from "@/lib/axios";
import { useAuthStore } from "@/store/auth.store";
import {
  generateIdentityKeyPair,
  generateCurveKeyPair,
  sign,
} from "@/crypto/x3dh";
import { db } from "@/db/db";
import { toBase64 } from "@/crypto/base64";
import { Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { motion } from "motion/react";
import { pageVariants } from "@/lib/motion-variants";

// Simple mock for password-based encryption of keys
// In a full implementation, we'd use @noble/hashes/scrypt to derive a key
// and AES-GCM to encrypt the private key material before saving to Dexie.
async function encryptPrivateKey(privateKey: Uint8Array, _password: string) {
  // For demonstration, we just store it as-is.
  // Real implementation must use scrypt + AES-GCM here.
  return privateKey;
}

export default function Register() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAccessToken);
  const setUser = useAuthStore((s) => s.setUser);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      // 1. Generate keys
      const ik = generateIdentityKeyPair();
      const spk = generateCurveKeyPair();

      // Sign SPK with IK
      // The SPK public key needs to be signed by the IK private key
      const signature = sign(ik.privateKey, spk.publicKey);

      // Generate OPKs
      const opks = Array.from({ length: 100 }).map((_, i) => {
        const kp = generateCurveKeyPair();
        return { keyId: i + 1, kp };
      });

      // 2. Prepare payload
      const payload = {
        username,
        password,
        identityKey: {
          publicKey: toBase64(ik.publicKey),
          keyId: 1,
        },
        signedPreKey: {
          publicKey: toBase64(spk.publicKey),
          signature: toBase64(signature),
          keyId: 1,
        },
        oneTimePreKeys: opks.map((o) => ({
          publicKey: toBase64(o.kp.publicKey),
          keyId: o.keyId,
        })),
      };

      // 3. API call
      const { data } = await api.post("/auth/register", payload);

      // 4. Save to Dexie
      // We assume user ID is available in data.user.id
      const userId = data.user.id;

      await db.transaction(
        "rw",
        [db.identityKeys, db.preKeys, db.signedPreKeys],
        async () => {
          await db.identityKeys.put({
            userId,
            keyPair: {
              publicKey: ik.publicKey,
              privateKey: await encryptPrivateKey(ik.privateKey, password),
            },
          });

          await db.signedPreKeys.put({
            keyId: 1,
            keyPair: {
              publicKey: spk.publicKey,
              privateKey: await encryptPrivateKey(spk.privateKey, password),
            },
            signature,
            createdAt: Date.now(),
          });

          for (const opk of opks) {
            await db.preKeys.put({
              keyId: opk.keyId,
              keyPair: {
                publicKey: opk.kp.publicKey,
                privateKey: await encryptPrivateKey(
                  opk.kp.privateKey,
                  password,
                ),
              },
              used: false,
            });
          }
        },
      );

      setAuth(data.accessToken);
      setUser(data.user);
      navigate("/");
    } catch (err: any) {
      console.error(err);
      setError(
        err.response?.data?.error || err.message || "Registration failed",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      variants={pageVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      className="flex h-screen items-center justify-center bg-background text-foreground px-4"
    >
      <div className="w-full max-w-[380px] p-8 bg-card rounded-[24px] shadow-sm border border-border">
        <div className="flex flex-col items-center mb-8">
          <div className="w-12 h-12 bg-primary/10 rounded-2xl flex items-center justify-center mb-4">
            <Shield className="w-6 h-6 text-primary" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-center">
            Create Account
          </h1>
          <p className="text-sm text-muted-foreground mt-2 text-center">
            Generate your secure E2E keys
          </p>
        </div>

        {error && (
          <div className="bg-destructive/15 text-destructive text-sm p-3 rounded-lg mb-6 text-center border border-destructive/20">
            {error}
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground ml-1">
              Username
            </label>
            <Input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              className="rounded-xl bg-muted/50 border-transparent focus-visible:ring-primary focus-visible:bg-transparent h-11"
              placeholder="Choose a username"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground ml-1">
              Password
            </label>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="rounded-xl bg-muted/50 border-transparent focus-visible:ring-primary focus-visible:bg-transparent h-11"
              placeholder="Create a password"
            />
          </div>
          <Button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl h-11 font-medium mt-6"
          >
            {loading ? "Generating keys..." : "Register"}
          </Button>
        </form>

        <p className="mt-8 text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link
            to="/login"
            className="text-primary hover:underline font-medium ml-1"
          >
            Login
          </Link>
        </p>
      </div>
    </motion.div>
  );
}
