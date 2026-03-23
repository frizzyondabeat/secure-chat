import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '@/lib/axios';
import { useAuthStore } from '@/store/auth.store';
import { generateIdentityKeyPair, generateCurveKeyPair, sign } from '@/crypto/x3dh';
import { db } from '@/db/db';
import { toBase64 } from '@/crypto/base64';

// Simple mock for password-based encryption of keys
// In a full implementation, we'd use @noble/hashes/scrypt to derive a key
// and AES-GCM to encrypt the private key material before saving to Dexie.
async function encryptPrivateKey(privateKey: Uint8Array, _password: string) {
  // For demonstration, we just store it as-is. 
  // Real implementation must use scrypt + AES-GCM here.
  return privateKey; 
}

export default function Register() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAccessToken);
  const setUser = useAuthStore((s) => s.setUser);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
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
          keyId: 1
        },
        signedPreKey: {
          publicKey: toBase64(spk.publicKey),
          signature: toBase64(signature),
          keyId: 1
        },
        oneTimePreKeys: opks.map(o => ({
          publicKey: toBase64(o.kp.publicKey),
          keyId: o.keyId
        }))
      };

      // 3. API call
      const { data } = await api.post('/auth/register', payload);

      // 4. Save to Dexie
      // We assume user ID is available in data.user.id
      const userId = data.user.id;
      
      await db.transaction('rw', [db.identityKeys, db.preKeys, db.signedPreKeys], async () => {
        await db.identityKeys.put({
          userId,
          keyPair: {
            publicKey: ik.publicKey,
            privateKey: await encryptPrivateKey(ik.privateKey, password)
          }
        });

        await db.signedPreKeys.put({
          keyId: 1,
          keyPair: {
            publicKey: spk.publicKey,
            privateKey: await encryptPrivateKey(spk.privateKey, password)
          },
          signature,
          createdAt: Date.now()
        });

        for (const opk of opks) {
          await db.preKeys.put({
            keyId: opk.keyId,
            keyPair: {
              publicKey: opk.kp.publicKey,
              privateKey: await encryptPrivateKey(opk.kp.privateKey, password)
            },
            used: false
          });
        }
      });

      setAuth(data.accessToken);
      setUser(data.user);
      navigate('/');
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.error || err.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-screen items-center justify-center bg-zinc-50">
      <div className="w-full max-w-md p-8 bg-white rounded-lg shadow-md">
        <h1 className="text-2xl font-bold mb-6 text-center">Register</h1>
        {error && <p className="text-red-500 mb-4">{error}</p>}
        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-zinc-700">Username</label>
            <input 
              type="text" 
              className="mt-1 block w-full rounded-md border-zinc-300 shadow-sm p-2 border" 
              value={username}
              onChange={e => setUsername(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-zinc-700">Password</label>
            <input 
              type="password" 
              className="mt-1 block w-full rounded-md border-zinc-300 shadow-sm p-2 border" 
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
          </div>
          <button 
            type="submit" 
            disabled={loading}
            className="w-full py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? 'Generating keys...' : 'Register'}
          </button>
        </form>
        <p className="mt-4 text-center text-sm text-zinc-600">
          Already have an account? <Link to="/login" className="text-blue-600 hover:underline">Login</Link>
        </p>
      </div>
    </div>
  );
}
