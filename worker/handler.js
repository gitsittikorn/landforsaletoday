// ทุกคำขอผ่านที่นี่ก่อน (run_worker_first) ไฟล์และข้อมูลจะออกไปเมื่อมี session เท่านั้น
import LandArea from '../web/area.js';
import { SESSION_SECONDS } from './store.js';
import { isProjectPath, projectApi } from './api.js';
import { MAX_TEXT, translate } from './translate.js';

const COOKIE = '__Host-lm_session';
// ไอคอนไม่มีข้อมูล จึงเปิดได้เพื่อให้หน้า Login แสดงไอคอน
const PUBLIC_PATHS = new Set(['/login.css', '/login.js', '/favicon.svg', '/favicon.ico', '/apple-touch-icon.png']);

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

/** ข้อผิดพลาดจาก KV / Durable Object: บอกแค่ประเภท ไม่ส่งรายละเอียดภายในออกไป */
export const errorKind = (error) => (/limit|exceeded|quota/i.test(String(error?.message)) ? 'quota' : 'server');

export async function handle(request, env) {
  try {
    return await route(request, env);
  } catch (error) {
    // ปฏิเสธเสมอเมื่อระบบผิดพลาด ไม่ปล่อยไฟล์หรือข้อมูลออกไป
    const kind = errorKind(error);
    console.error(kind, error?.message);
    const status = kind === 'quota' ? 429 : 503;
    const message = kind === 'quota' ? 'ใช้งานถึงโควตาของวันนี้แล้ว กรุณาลองใหม่หลัง 07:00 น.' : 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่ภายหลัง';
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return loginPage(env, url, { status, message, next: '/' });
    return reply(JSON.stringify({ error: kind }), { status, headers: { 'Content-Type': 'application/json' } });
  }
}

async function route(request, env) {
  const url = new URL(request.url);
  // บังคับ HTTPS: ไม่ให้รหัสผ่านถูกส่งแบบไม่เข้ารหัส (ยกเว้นตอนพัฒนาในเครื่อง)
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return reply('HTTPS required', { status: 403 });
    url.protocol = 'https:';
    return reply(null, { status: 301, headers: { Location: url.href } });
  }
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
    if (path === '/api/translate') return translateRoute(request, env, store, token);
    if (isProjectPath(path)) {
      if (!(await store.session(token))) return reply('{"error":"unauthorized"}', { status: 401, headers: { 'Content-Type': 'application/json' } });
      return projectApi(request, env, path, reply);
    }
    return reply('Method Not Allowed', { status: 405 });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') return reply('Method Not Allowed', { status: 405 });
  if (PUBLIC_PATHS.has(path)) return withHeaders(await env.ASSETS.fetch(request));

  const seconds = await store.session(token);
  if (path === '/login') {
    if (seconds) return redirect(safeNext(url.searchParams.get('next')));
    const expired = url.searchParams.get('reason') === 'expired';
    return loginPage(env, url, { message: expired ? 'เซสชันหมดอายุ (เข้าใช้ได้ครั้งละ 14 วัน) กรุณาเข้าสู่ระบบใหม่' : '' });
  }
  if (!seconds) {
    const wantsPage = path === '/' || path === '/index.html';
    // มี cookie แต่ไม่มี session แล้ว = หมดอายุ
    if (wantsPage) return redirect('/login?' + (token ? 'reason=expired&' : '') + 'next=' + encodeURIComponent(safeNext(path + url.search)));
    return reply('{"error":"unauthorized"}', { status: 401, headers: { 'Content-Type': 'application/json' } });
  }

  const json = { 'Content-Type': 'application/json; charset=utf-8' };
  if (path === '/api/session') return reply(JSON.stringify({ expiresIn: seconds }), { headers: json });
  if (path === '/api/data') {
    const data = await env.MAP_DATA.get('data', 'stream');
    return data ? reply(data, { headers: json }) : reply('{"error":"no-data"}', { status: 503, headers: json });
  }
  if (isProjectPath(path)) return projectApi(request, env, path, reply);
  const assetPath = path === '/' ? '/index.html' : path;
  return withHeaders(await env.ASSETS.fetch(new Request(new URL(assetPath, url), request)));
}

/** POST {text} -> {zh, en} ต้อง Login และส่งจากเว็บนี้เท่านั้น */
async function translateRoute(request, env, store, token) {
  const json = (status, body) => reply(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  if (!(await store.session(token))) return json(401, { error: 'unauthorized' });
  if (!env.AI) return json(501, { error: 'unavailable' });
  if (Number(request.headers.get('Content-Length') || 0) > 8192) return json(413, { error: 'too-long' });
  const body = await request.json().catch(() => null);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text || LandArea.stripSquare(text).length > MAX_TEXT) return json(400, { error: 'bad-text' });
  try {
    return json(200, await translate(env, text));
  } catch (error) {
    console.error('translate', error?.message);
    return json(502, { error: 'translate' });
  }
}

function withHeaders(asset) {
  return reply(asset.body, { status: asset.status, headers: new Headers(asset.headers) });
}
