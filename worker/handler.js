// ทุกคำขอผ่านที่นี่ก่อน (run_worker_first) ไฟล์และข้อมูลจะออกไปเมื่อมี session เท่านั้น
import { SESSION_SECONDS } from './store.js';

const COOKIE = '__Host-lm_session';
const PUBLIC_PATHS = new Set(['/login.css']);

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: https://server.arcgisonline.com; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Robots-Tag': 'noindex, nofollow',
};

function reply(body, init = {}) {
  const response = new Response(body, init);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v);
  return response;
}

const redirect = (location, headers = {}) => reply(null, { status: 303, headers: { Location: location, ...headers } });
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
const readCookie = (request) =>
  (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]*)`))?.[1];

/** รับเฉพาะ path ภายในเว็บ กัน open redirect */
export function safeNext(next) {
  const value = String(next || '/');
  return /^\/(?![/\\])[\w\-./?=&,%]*$/.test(value) && !value.startsWith('/login') ? value : '/';
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function loginPage(env, url, { status = 200, message = '', next, headers = {} } = {}) {
  const asset = await env.ASSETS.fetch(new Request(new URL('/login.html', url)));
  const html = (await asset.text())
    .replace('{{MESSAGE}}', () => escapeHtml(message))
    .replace('{{NEXT}}', () => escapeHtml(safeNext(next ?? url.searchParams.get('next'))));
  return reply(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });
}

export async function handle(request, env) {
  const url = new URL(request.url);
  const store = env.AUTH.get(env.AUTH.idFromName('auth'));
  const token = readCookie(request);
  const path = url.pathname;

  if (request.method === 'POST') {
    // กัน CSRF: ฟอร์มต้องส่งมาจากเว็บนี้เอง
    if (request.headers.get('Origin') !== url.origin) return reply('Forbidden', { status: 403 });
    if (path === '/logout') {
      await store.logout(token);
      return redirect('/login', { 'Set-Cookie': cookie('', 0) });
    }
    if (path === '/login') {
      if (Number(request.headers.get('Content-Length') || 0) > 4096) return reply('Payload Too Large', { status: 413 });
      const form = await request.formData().catch(() => null);
      const username = String(form?.get('username') ?? '').slice(0, 100);
      const password = String(form?.get('password') ?? '').slice(0, 200);
      const next = form?.get('next');
      const result = await store.login({ ip: request.headers.get('CF-Connecting-IP') || 'local', username, password });
      if (result.status === 'ok') return redirect(safeNext(next), { 'Set-Cookie': cookie(result.token, SESSION_SECONDS) });
      if (result.status === 'limited') {
        return loginPage(env, url, {
          status: 429, next, headers: { 'Retry-After': String(result.retryAfter) },
          message: `ลองผิดหลายครั้งเกินไป กรุณารอ ${Math.ceil(result.retryAfter / 60)} นาที`,
        });
      }
      if (result.status === 'unconfigured') return loginPage(env, url, { status: 503, next, message: 'ระบบยังไม่ได้ตั้งรหัสผ่าน' });
      return loginPage(env, url, { status: 401, next, message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
    }
    return reply('Method Not Allowed', { status: 405 });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') return reply('Method Not Allowed', { status: 405 });
  if (PUBLIC_PATHS.has(path)) return withHeaders(await env.ASSETS.fetch(request));

  const seconds = await store.session(token);
  if (path === '/login') return seconds ? redirect(safeNext(url.searchParams.get('next'))) : loginPage(env, url);
  if (!seconds) {
    const wantsPage = path === '/' || path === '/index.html';
    if (wantsPage) return redirect('/login?next=' + encodeURIComponent(safeNext(path + url.search)));
    return reply('{"error":"unauthorized"}', { status: 401, headers: { 'Content-Type': 'application/json' } });
  }

  const json = { 'Content-Type': 'application/json; charset=utf-8' };
  if (path === '/api/session') return reply(JSON.stringify({ expiresIn: seconds }), { headers: json });
  if (path === '/api/data') {
    const data = await env.MAP_DATA.get('data', 'stream');
    return data ? reply(data, { headers: json }) : reply('{"error":"ยังไม่ได้อัปโหลดข้อมูล"}', { status: 503, headers: json });
  }
  const assetPath = path === '/' ? '/index.html' : path;
  return withHeaders(await env.ASSETS.fetch(new Request(new URL(assetPath, url), request)));
}

function withHeaders(asset) {
  return reply(asset.body, { status: asset.status, headers: new Headers(asset.headers) });
}
