// แฮชรหัสผ่านด้วย PBKDF2-SHA256 (Web Crypto ใช้ได้ทั้ง Workers และ Node)
const encoder = new TextEncoder();
export const ITERATIONS = 100000; // ค่าสูงสุดที่ Cloudflare Workers รองรับ

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password, iterations = ITERATIONS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return ['pbkdf2-sha256', iterations, toBase64(salt), toBase64(await derive(password, salt, iterations))].join('$');
}

function equal(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i % b.length];
  return diff === 0;
}

export async function verifyPassword(password, stored) {
  const [scheme, iterations, salt, hash] = String(stored).split('$');
  if (scheme !== 'pbkdf2-sha256' || !hash) return false;
  return equal(await derive(password, fromBase64(salt), Number(iterations)), fromBase64(hash));
}

export async function sha256(text) {
  return toBase64(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}
