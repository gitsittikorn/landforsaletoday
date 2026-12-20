// session และการจำกัดการลองรหัสผ่าน เก็บฝั่ง server (storage ของ Durable Object)
import { verifyPassword, sha256 } from './password.js';

export const SESSION_SECONDS = 14 * 24 * 60 * 60;
export const WINDOW_SECONDS = 15 * 60;
export const MAX_FAILURES_PER_IP = 5;
export const MAX_FAILURES_TOTAL = 100;

async function counter(storage, key, now) {
  const c = await storage.get(key);
  return c && c.resetAt > now ? c : { count: 0, resetAt: now + WINDOW_SECONDS * 1000 };
}

export async function login(storage, env, { ip, username, password }, now = Date.now()) {
  if (!env.ADMIN_PASSWORD_HASH) return { status: 'unconfigured' };
  const ipKey = 'fail:' + ip;
  const own = await counter(storage, ipKey, now);
  const total = await counter(storage, 'fail-total', now);
  const blocked = own.count >= MAX_FAILURES_PER_IP ? own : total.count >= MAX_FAILURES_TOTAL ? total : null;
  if (blocked) return { status: 'limited', retryAfter: Math.ceil((blocked.resetAt - now) / 1000) };

  // นับก่อนตรวจ เพื่อไม่ให้ยิงพร้อมกันหลายคำขอแล้วหลุดเพดาน
  await storage.put(ipKey, { ...own, count: own.count + 1 });
  await storage.put('fail-total', { ...total, count: total.count + 1 });

  // ตรวจรหัสผ่านเสมอแม้ชื่อผู้ใช้ผิด เพื่อไม่ให้เวลาตอบบอกใบ้
  const passwordOk = await verifyPassword(password, env.ADMIN_PASSWORD_HASH);
  if (!passwordOk || username !== (env.ADMIN_USERNAME || 'admin')) return { status: 'invalid' };

  await storage.delete(ipKey);
  const latest = await counter(storage, 'fail-total', now);
  await storage.put('fail-total', { ...latest, count: Math.max(0, latest.count - 1) });
  await removeExpired(storage, now);

  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  // เก็บเฉพาะแฮชของ token
  await storage.put('session:' + (await sha256(token)), { expiresAt: now + SESSION_SECONDS * 1000 });
  return { status: 'ok', token };
}

/** คืนจำนวนวินาทีที่เหลือ หรือ 0 เมื่อไม่มี session */
export async function sessionSeconds(storage, token, now = Date.now()) {
  if (!/^[0-9a-f]{64}$/.test(token || '')) return 0;
  const key = 'session:' + (await sha256(token));
  const session = await storage.get(key);
  if (!session) return 0;
  if (session.expiresAt <= now) {
    await storage.delete(key);
    return 0;
  }
  return Math.ceil((session.expiresAt - now) / 1000);
}

export async function logout(storage, token) {
  if (token) await storage.delete('session:' + (await sha256(token)));
}

async function removeExpired(storage, now) {
  for (const prefix of ['session:', 'fail:']) {
    for (const [key, value] of await storage.list({ prefix })) {
      if ((value.expiresAt ?? value.resetAt) <= now) await storage.delete(key);
    }
  }
}
