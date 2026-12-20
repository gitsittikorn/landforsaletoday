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

test('หน่วยที่ดินใช้คำตามพจนานุกรม และไม่แตะ "ไร่" "งาน" ที่ไม่ใช่หน่วย', async () => {
  const [, { translate }] = await load();
  const calls = [];
  const env = ai({ zh: '面积 [[A0]]（[[SQM]]）', en: 'Area [[A0]] ([[SQM]])' }, calls);
  assert.deepEqual(await translate(env, 'ที่ดิน 2 ไร่ 1งาน 50 ตร.ว. (ตารางเมตร)'),
    { zh: '面积 2 莱 1 颜 50 平方哇（平方米）', en: 'Area 2 Rai 1 Ngan 50 Sq. Wa (m²)' });
  assert.equal(calls[0].messages[1].content, 'ที่ดิน [[A0]] ([[SQM]])');

  calls.length = 0;
  await translate(ai({ zh: 'a', en: 'b' }, calls), 'โรงงานใกล้ไร่ข้าวโพด');
  assert.equal(calls[0].messages[1].content, 'โรงงานใกล้ไร่ข้าวโพด');

  // โมเดลทำโทเคนหาย: แปลซ้ำจากข้อความเดิม
  calls.length = 0;
  assert.deepEqual(await translate(ai({ zh: 'a', en: 'b' }, calls), 'ไร่ละ 2 ล้าน'), { zh: 'a', en: 'b' });
  assert.deepEqual(calls.map((c) => c.messages[1].content), ['[[RAI]]ละ 2 ล้าน', 'ไร่ละ 2 ล้าน']);
});

test('เนื้อที่ในคำแปลคำนวณด้วยโค้ด แม้โมเดลทำโทเคนหายหรือคิดเลขผิด', async () => {
  const [, { translate }] = await load();
  const th = 'แปลง A 12 ไร่ 3 งาน 22.4 ตารางวา (20,489.6 ตร.ม.) แปลง B 2 งาน (800 ตร.ม.)';
  const calls = [];
  assert.deepEqual(await translate(ai({ zh: 'A [[A0]] B [[A1]]', en: 'A [[A0]], B [[A1]].' }, calls), th), {
    zh: 'A 12 莱 3 颜 22.4 平方哇（20,489.6 平方米） B 2 颜（800 平方米）',
    en: 'A 12 Rai 3 Ngan 22.4 Sq. Wa (20,489.6 m²), B 2 Ngan (800 m²).',
  });
  assert.equal(calls[0].messages[1].content, 'แปลง A [[A0]] แปลง B [[A1]]');
  assert.deepEqual(await translate(ai({ zh: '2 颜（999 平方米）', en: '2 Ngan' }), '2 งาน (800 ตร.ม.)'),
    { zh: '2 颜（800 平方米）', en: '2 Ngan (800 m²)' });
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
