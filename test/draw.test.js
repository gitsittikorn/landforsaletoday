'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../web/draw');

test('ระยะคิดจากพิกัดจริง', () => {
  // 1 องศาละติจูด ≈ 111.195 กม.
  assert.ok(Math.abs(D.distance([8, 98], [9, 98]) - 111195) < 2);
  assert.ok(Math.abs(D.distance([8.29, 98.3], [8.29, 98.301]) - 110.03) < 0.1);
  const points = [[8.29, 98.3], [8.29, 98.301], [8.291, 98.301]];
  assert.equal(D.segments(points).length, 2);
  assert.ok(Math.abs(D.total(points) - (110.03 + 111.2)) < 0.2);
  assert.equal(D.formatMeters(1234.56), '1,234.6');
});

test('Undo / Redo และการปรับคำแปลทุกชุดในประวัติ', () => {
  const h = D.createHistory([]);
  assert.ok(!h.undo() && !h.redo());
  h.commit([{ n: 1 }]);
  h.commit([{ n: 1 }, { n: 2 }]);
  assert.ok(h.undo());
  assert.equal(h.items().length, 1);
  assert.ok(h.redo());
  assert.equal(h.items().length, 2);
  h.patch((item) => ({ ...item, done: true }));
  h.undo();
  assert.ok(h.items()[0].done);
  h.commit([]);
  assert.ok(!h.canRedo(), 'แก้ใหม่หลัง Undo ล้างรายการ Redo');
});

const text = (over) => ({ id: 'a', type: 'text', at: [8, 98], text: { th: 'ถนน', zh: '', en: '' }, auto: { zh: false, en: false }, ...D.DEFAULT_STYLE, ...over });

test('คำแปลเติมเฉพาะช่องว่าง และไม่มีคำแปลให้แสดงต้นฉบับ', () => {
  const item = text({ text: { th: 'ถนน', zh: '手动', en: '' } });
  assert.equal(D.textFor(item, 'en'), 'ถนน');
  const done = D.withTranslation(item, 'ถนน', { zh: '路', en: 'Road' });
  assert.deepEqual(done.text, { th: 'ถนน', zh: '手动', en: 'Road' });
  assert.deepEqual(done.auto, { zh: false, en: true });
  assert.equal(D.withTranslation(item, 'ข้อความเก่า', { en: 'Old' }), item, 'ต้นฉบับเปลี่ยนแล้วไม่ใส่');
  assert.equal(D.textFor(text({ text: { th: '', zh: '', en: 'Only' } }), 'zh'), 'Only');
  assert.deepEqual(D.missing(text({ text: { th: '', zh: '', en: 'x' } })), []);
});

test('ขนาดกล่องข้อความ: เก็บเมื่อกำหนดเอง และจำกัดช่วง', () => {
  const [box] = D.parse(D.serialize(true, [text({ w: 5, h: 9999 })])).items;
  assert.deepEqual([box.w, box.h], [40, 600]);
  const [auto] = D.parse(D.serialize(true, [text()])).items;
  assert.ok(!('w' in auto) && !('h' in auto));
});

test('LocalStorage: อ่านกลับได้ และข้อมูลเสียไม่ทำให้พัง', () => {
  const items = [{ id: 'l', type: 'line', points: [[8, 98], [8.1, 98]] }, text()];
  assert.deepEqual(D.parse(D.serialize(false, items)), { visible: false, items });
  for (const raw of [null, '', 'x', '{}', '{"items":5}']) assert.deepEqual(D.parse(raw), { visible: true, items: [] });
  const bad = [{ id: 'x', type: 'line', points: [[8, 98]] }, { id: 'y', type: 'polyline', points: [[999, 0], [8, 98]] }, { type: 'text' }, text({ size: 999, color: 'red;x', opacity: -1 })];
  const [only, ...rest] = D.parse(JSON.stringify({ items: bad })).items;
  assert.equal(rest.length, 0);
  assert.deepEqual([only.size, only.color, only.opacity], [48, D.DEFAULT_STYLE.color, 0]);
});

test('คำแปลล้าสมัย: อัตโนมัติถูกล้าง ที่แก้เองคงไว้และจำต้นฉบับเดิม', () => {
  const D = require('../web/draw');
  const text = { th: 'ใหม่', zh: '旧', en: 'Mine' };
  const basis = { zh: 'เก่า', en: 'เก่า' };
  assert.equal(D.isStale(text, basis), true);
  assert.equal(D.isStale(text, { zh: 'ใหม่', en: 'ใหม่' }), false);
  const saved = D.settle(text, { zh: true, en: false }, basis);
  assert.deepEqual(saved, { text: { th: 'ใหม่', zh: '', en: 'Mine' }, auto: { zh: false, en: false }, src: { en: 'เก่า' } });
  const item = { id: 'a', type: 'text', at: [8, 98], ...saved };
  assert.deepEqual(D.parse(D.serialize(true, [item])).items[0].src, { en: 'เก่า' });
});
