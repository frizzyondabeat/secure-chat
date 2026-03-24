import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { api } from "@/lib/axios";
import { useAuthStore } from "@/store/auth.store";
import { db } from "@/db/db";
import {
  generateIdentityKeyPair,
  generateCurveKeyPair,
  sign,
} from "@/crypto/x3dh";
import { toBase64 } from "@/crypto/base64";
import { clearAllSessions } from "@/crypto/e2ee";
import { Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { motion } from "motion/react";
import { pageVariants } from "@/lib/motion-variants";

// Simple mock for password-based encryption of keys
async function encryptPrivateKey(privateKey: Uint8Array, _password: string) {
  return privateKey;
}

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAccessToken);
  const setUser = useAuthStore((s) => s.setUser);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);
    try {
      const { data } = await api.post("/auth/login", { username, password });

      const userId = data.user.id;
      const existingKey = await db.identityKeys
        .where("userId")
        .equals(userId)
        .first();

      if (!existingKey) {
        // Missing keys in local storage (e.g. wiped browser or new device). Generate new ones.
        // Clear old sessions since they're invalid with new keys, but KEEP message cache
        // The message cache contains plaintext that was already decrypted - this is still valid
        console.log("Regenerating keys - clearing old sessions (keeping message cache)");
        await clearAllSessions();
        
        const ik = generateIdentityKeyPair();
        const spk = generateCurveKeyPair();
        const signature = sign(ik.privateKey, spk.publicKey);

        const opks = Array.from({ length: 100 }).map((_, i) => {
          const kp = generateCurveKeyPair();
          return { keyId: i + 1, kp };
        });

        const payload = {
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

        // Temporarily set the access token so api instance can use it for the upload request
        useAuthStore.getState().setAccessToken(data.accessToken);
        await api.post("/keys/upload-identity", payload);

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
      }

      setAuth(data.accessToken);
      setUser(data.user);
      navigate("/");
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.error || "Invalid credentials");
    } finally {
      setIsLoading(false);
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
            Welcome back
          </h1>
          <p className="text-sm text-muted-foreground mt-2 text-center">
            Sign in to continue to SecureChat
          </p>
        </div>

        {error && (
          <div className="bg-destructive/15 text-destructive text-sm p-3 rounded-lg mb-6 text-center border border-destructive/20">
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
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
              placeholder="Enter your username"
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
              placeholder="••••••••"
            />
          </div>
          <Button
            type="submit"
            className="w-full rounded-xl h-11 font-medium mt-6"
            disabled={isLoading}
          >
            {isLoading ? "Signing in..." : "Sign In"}
          </Button>
        </form>

        <p className="mt-8 text-center text-sm text-muted-foreground">
          Don't have an account?{" "}
          <Link
            to="/register"
            className="text-primary hover:underline font-medium ml-1"
          >
            Register
          </Link>
        </p>
      </div>
    </motion.div>
  );
}
