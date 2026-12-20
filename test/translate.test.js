'use strict';
const test = require('node:test');
const assert = require('node:assert');

const load = () => Promise.all([import('../worker/handler.js'), import('../worker/translate.js')]);
const ORIGIN = 'https://map.example';

async function call(env, body, { session = 60, origin = ORIGIN } = {}) {
  const [{ handle }] = await load();
  env.AUTH = { idFromName: (n) => n, get: () => ({ session: async () => session }) };
  return handle(new Request(ORIGIN + '/api/translate', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body }), env);
}
const ai = (response, calls = []) => ({ AI: { run: async (model, input) => (calls.push(input), { response }) } });

test('แปลได้เมื่อ Login แล้ว และส่งเฉพาะข้อความเป็นเนื้อหาของผู้ใช้', async () => {
  const calls = [];
  const r = await call(ai('ผลลัพธ์ {"zh":"主入口","en":"Main entrance"}', calls), '{"text":" ทางเข้าหลัก "}');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { zh: '主入口', en: 'Main entrance' });
  assert.deepEqual(calls[0].messages[1], { role: 'user', content: 'ทางเข้าหลัก' });
});

test('ปฏิเสธคำขอที่ไม่ Login ต่างเว็บ ข้อความผิด หรือโมเดลตอบใช้ไม่ได้', async () => {
  const calls = [];
  const env = ai({ zh: 'a', en: 'b' }, calls);
  assert.equal((await call(env, '{"text":"ก"}', { session: 0 })).status, 401);
  assert.equal((await call(env, '{"text":"ก"}', { origin: 'https://evil.example' })).status, 403);
  for (const body of ['x', '{}', '{"text":""}', JSON.stringify({ text: 'ก'.repeat(501) })]) assert.equal((await call(env, body)).status, 400);
  assert.equal(calls.length, 0, 'ไม่เรียกโมเดล');
  assert.equal((await call({}, '{"text":"ก"}')).status, 501);
  assert.equal((await call(ai('ไม่ใช่ JSON'), '{"text":"ก"}')).status, 502);
  assert.equal((await call(ai({ zh: 'a' }), '{"text":"ก"}')).status, 502);
});
