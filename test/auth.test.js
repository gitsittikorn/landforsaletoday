'use strict';
const test = require('node:test');
const assert = require('node:assert');

const load = () =>
  Promise.all([import('../worker/handler.js'), import('../worker/store.js'), import('../worker/password.js')]);

function memoryStorage() {
  const map = new Map();
  return {
    map,
    get: async (k) => map.get(k),
    put: async (k, v) => void map.set(k, v),
    delete: async (k) => map.delete(k),
    list: async ({ prefix }) => new Map([...map].filter(([k]) => k.startsWith(prefix))),
  };
}

const PASSWORD = 'test-only-' + Math.random().toString(36).slice(2);

async function setup() {
  const [{ handle, safeNext }, store, password] = await load();
  const storage = memoryStorage();
  const env = {
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD_HASH: await password.hashPassword(PASSWORD, 1000),
    MAP_DATA: { get: async () => '{"secret":"map-data"}' },
    ASSETS: {
      fetch: async (request) => {
        const path = new URL(request.url).pathname;
        return new Response(path === '/login.html' ? '<p>{{MESSAGE}}</p><input value="{{NEXT}}">' : `asset:${path}`);
      },
    },
  };
  env.AUTH = {
    idFromName: (n) => n,
    get: () => ({
      login: (c) => store.login(storage, env, c),
      session: (t) => store.sessionSeconds(storage, t),
      logout: (t) => store.logout(storage, t),
    }),
  };
  const ORIGIN = 'https://map.example';
  const get = (path, cookie) => handle(new Request(ORIGIN + path, { headers: cookie ? { Cookie: cookie } : {} }), env);
  const post = (path, body, { cookie, origin = ORIGIN, ip = '1.1.1.1' } = {}) =>
    handle(
      new Request(ORIGIN + path, {
        method: 'POST',
        headers: { Origin: origin, 'CF-Connecting-IP': ip, 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie && { Cookie: cookie }) },
        body: new URLSearchParams(body).toString(),
      }),
      env
    );
  return { get, post, storage, store, env, safeNext };
}

const good = { username: 'admin', password: PASSWORD };

test('ไม่มี session เข้าถึงหน้าแผนที่และข้อมูลไม่ได้', async () => {
  const { get } = await setup();
  for (const path of ['/', '/index.html']) {
    const r = await get(path);
    assert.equal(r.status, 303);
    assert.match(r.headers.get('Location'), /^\/login\?next=/);
  }
  for (const path of ['/api/data', '/api/session', '/app.js', '/vendor/leaflet.js', '/login.html', '/%61pp.js']) {
    const r = await get(path);
    assert.equal(r.status, 401, path);
    assert.doesNotMatch(await r.text(), /map-data|asset:/);
  }
  const forged = await get('/api/data', '__Host-lm_session=' + 'a'.repeat(64));
  assert.equal(forged.status, 401);
});

test('Login สำเร็จได้ cookie ตามเงื่อนไข และ Logout ล้าง session ฝั่ง server', async () => {
  const { get, post, storage } = await setup();
  const r = await post('/login', { ...good, next: '/?groups=A,B' });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('Location'), '/?groups=A,B');
  const header = r.headers.get('Set-Cookie');
  for (const part of ['__Host-lm_session=', 'Max-Age=1209600', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(header.includes(part), part);
  assert.ok(!header.includes(PASSWORD));
  const cookie = header.split(';')[0];
  assert.ok(![...storage.map.keys()].some((k) => k.includes(cookie.split('=')[1])), 'ไม่เก็บ token ตรง ๆ');

  assert.match(await (await get('/api/data', cookie)).text(), /map-data/);
  assert.equal((await get('/app.js', cookie)).headers.get('Cache-Control'), 'no-store');

  const out = await post('/logout', {}, { cookie });
  assert.match(out.headers.get('Set-Cookie'), /Max-Age=0/);
  assert.equal((await get('/api/data', cookie)).status, 401);
});

test('session หมดอายุใน 14 วัน', async () => {
  const { store, storage, env } = await setup();
  const start = Date.now();
  const { token } = await store.login(storage, env, { ip: 'x', ...good }, start);
  assert.equal(await store.sessionSeconds(storage, token, start + 1_209_599_000), 1);
  assert.equal(await store.sessionSeconds(storage, token, start + 1_209_600_000), 0);
});

test('จำกัดการลองรหัสผ่าน', async () => {
  const { post } = await setup();
  for (let i = 0; i < 5; i++) assert.equal((await post('/login', { username: 'admin', password: 'x' })).status, 401);
  const blocked = await post('/login', good);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
  assert.equal(blocked.headers.get('Set-Cookie'), null);
  assert.equal((await post('/login', good, { ip: '2.2.2.2' })).status, 303);
});

test('ยิงพร้อมกันหลายคำขอก็ไม่เกินเพดาน', async () => {
  const { post } = await setup();
  let chain = Promise.resolve();
  const results = [];
  for (let i = 0; i < 8; i++) chain = chain.then(async () => results.push((await post('/login', { username: 'admin', password: 'x' })).status));
  await chain;
  assert.equal(results.filter((s) => s === 401).length, 5);
});

test('ชื่อผู้ใช้ผิด, ต่าง origin, ยังไม่ตั้งรหัส, open redirect', async () => {
  const { post, env, safeNext } = await setup();
  assert.equal((await post('/login', { ...good, username: 'root' })).status, 401);
  assert.equal((await post('/login', good, { origin: 'https://evil.example' })).status, 403);
  for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', '/login']) assert.equal(safeNext(bad), '/');
  env.ADMIN_PASSWORD_HASH = undefined;
  assert.equal((await post('/login', good, { ip: '3.3.3.3' })).status, 503);
});

test('โควตาหรือระบบขัดข้อง: บอกประเภท และไม่ปล่อยข้อมูล', async () => {
  const { get, post, env } = await setup();
  const cookie = (await post('/login', good)).headers.get('Set-Cookie').split(';')[0];
  env.MAP_DATA.get = async () => { throw new Error('KV get() limit exceeded for the day.'); };
  const quota = await get('/api/data', cookie);
  assert.equal(quota.status, 429);
  assert.deepEqual(await quota.json(), { error: 'quota' });
  env.AUTH.get = () => ({ session: async () => { throw new Error('internal secret detail'); } });
  for (const path of ['/api/data', '/', '/app.js']) {
    const r = await get(path, cookie);
    assert.equal(r.status, 503, path);
    assert.doesNotMatch(await r.text(), /map-data|asset:|internal secret/);
  }
});

test('แจ้งเมื่อ session หมดอายุ', async () => {
  const { get } = await setup();
  assert.match((await get('/', '__Host-lm_session=' + 'a'.repeat(64))).headers.get('Location'), /reason=expired/);
  assert.match(await (await get('/login?reason=expired')).text(), /เซสชันหมดอายุ|&#/);
});

test('บังคับ HTTPS', async () => {
  const [{ handle }] = await load();
  const { env } = await setup();
  const get = await handle(new Request('http://map.example/login?next=/'), env);
  assert.equal(get.status, 301);
  assert.equal(get.headers.get('Location'), 'https://map.example/login?next=/');
  assert.equal((await handle(new Request('http://map.example/login', { method: 'POST' }), env)).status, 403);
});

test('ไอคอนเปิดได้โดยไม่ Login และทุกหน้าอ้างถึงไอคอนที่มีอยู่จริง', async () => {
  const fs = require('fs');
  const { get } = await setup();
  for (const name of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png']) {
    assert.equal((await get('/' + name)).status, 200, name);
    assert.ok(fs.statSync('web/' + name).size > 0);
    for (const page of ['web/index.html', 'web/login.html']) assert.ok(fs.readFileSync(page, 'utf8').includes('href="/' + name + '"'), page);
  }
});
