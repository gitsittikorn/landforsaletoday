'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseCsv, readXlsx, makeTemplate, check, apply, validate } = Object.assign({}, require('../web/importer'), { validate: require('../web/project').validate });

const project = () => ({
  schema: 1,
  groups: [{ id: 'A', name: 'ขาย', offered: true }],
  parcels: [
    { parcelNo: '1001', order: 1, deedTenths: 49184, parts: [{ group: 'A', color: '#123456', marker: [1, 1], tenths: 49184, details: [['พื้นที่ตามโฉนด', 49184]], extraGroups: ['A'] }] },
    { parcelNo: '1002', order: 2, deedTenths: 100, parts: [{ group: 'A', color: '#123456', marker: [1, 1], tenths: 100, details: [] }] },
  ],
  splitLines: [],
});

test('CSV: ตัวคั่นในเครื่องหมายคำพูด บรรทัดใหม่ และ BOM', () => {
  assert.deepStrictEqual(parseCsv('\uFEFFa,"b,c","d""e"\r\n1,2,3\n'), [['a', 'b,c', 'd"e'], ['1', '2', '3']]);
});

test('เทมเพลต: เขียนแล้วอ่านกลับได้ 3 ชีต และผ่านการตรวจกับโครงการที่ไม่มีแปลงตัวอย่างเป็นข้อผิดพลาดรายแถว', async () => {
  const buffer = await makeTemplate().arrayBuffer();
  const sheets = await readXlsx(buffer);
  assert.deepStrictEqual(Object.keys(sheets), ['โครงการ', 'กลุ่ม', 'แปลง']);
  assert.deepStrictEqual(sheets['แปลง'][0], ['เลขโฉนด', 'กลุ่ม', 'ราคาต่อไร่', 'ไร่', 'งาน', 'ตารางวา']);
  const { errors } = check({ ...project(), parcels: [] }, sheets);
  assert.ok(errors.some((e) => e.sheet === 'แปลง' && /ไม่พบโฉนด 1001/.test(e.message)));
});

test('ตรวจรายแถว: รายงานชีต แถว และเหตุผล ไม่สร้างแปลงใหม่', () => {
  const sheets = {
    'กลุ่ม': [['รหัสกลุ่ม', 'ชื่อกลุ่ม', 'สี', 'สถานะ', 'ราคาต่อไร่'], ['B', 'จองแล้ว', '#112233', 'จอง', '1,500,000'], ['b', 'x'], ['C', '', '', '', ''], ['D', 'ดี', 'red', 'ขาย', '-1']],
    'แปลง': [['เลขโฉนด', 'กลุ่ม', 'ราคาต่อไร่', 'ไร่', 'งาน', 'ตารางวา'], ['1001', 'B', '', '12', '1', '0'], ['9999', 'A'], ['1002', 'Z', 'abc']],
  };
  const { errors, warnings, plan } = check(project(), sheets);
  const text = errors.map((e) => `${e.sheet}:${e.line}:${e.message}`).join('\n');
  assert.match(text, /กลุ่ม:3:.*b/);
  assert.match(text, /กลุ่ม:4:กลุ่มใหม่ C ต้องมีชื่อ/);
  assert.match(text, /กลุ่ม:5:สี "red"/);
  assert.match(text, /กลุ่ม:5:ราคา "-1"/);
  assert.match(text, /แปลง:3:ไม่พบโฉนด 9999/);
  assert.match(text, /แปลง:4:ไม่พบกลุ่ม Z/);
  assert.match(text, /แปลง:4:ราคา "abc"/);
  assert.ok(warnings.some((w) => w.line === 2 && /ไม่ตรงกับเนื้อที่ตามโฉนด/.test(w.message)));
  assert.deepStrictEqual(plan.groups.map((g) => g.id), ['B']);
  assert.strictEqual(plan.groups[0].price, 1500000);
});

test('ใช้แผน: ไม่แก้ต้นฉบับ ผลลัพธ์ผ่าน validate และใช้เนื้อที่ตามโครงการ', () => {
  const original = project();
  const sheets = {
    'โครงการ': [['ชื่อโครงการ', 'แสดงราคาบนเว็บ public'], ['ชื่อใหม่', 'ใช่']],
    'กลุ่ม': [['รหัสกลุ่ม', 'ชื่อกลุ่ม', 'สถานะ', 'ราคาต่อไร่'], ['B', 'จอง', 'จอง', '2000000']],
    'แปลง': [['เลขโฉนด', 'กลุ่ม', 'ราคาต่อไร่'], ['1001', 'B', ''], ['1002', '', '900000']],
  };
  const { errors, plan } = check(original, sheets);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(plan.name, 'ชื่อใหม่');
  const next = apply(original, plan);
  assert.deepStrictEqual(original, project());
  assert.strictEqual(next.parcels[0].parts[0].group, 'B');
  assert.strictEqual(next.parcels[0].parts[0].extraGroups, undefined);
  assert.strictEqual(next.parcels[1].parts[0].price, 900000);
  assert.strictEqual(next.parcels[0].deedTenths, 49184);
  assert.strictEqual(next.showPrice, true);
  assert.doesNotThrow(() => validate(next));
});

test('ไม่มีคอลัมน์เลขโฉนด: ปฏิเสธทั้งชีต', () => {
  const { errors } = check(project(), { 'แปลง': [['กลุ่ม'], ['A']] });
  assert.match(errors[0].message, /เลขโฉนด/);
});

test('นำเข้าไม่ทำให้เนื้อที่รวมของแปลงเปลี่ยน แม้ย้ายกลุ่มและเนื้อที่ในไฟล์ต่างจากโครงการ', () => {
  const sum = (p) => p.parcels.reduce((n, x) => n + x.parts.reduce((m, part) => m + part.tenths, 0), 0);
  const original = project();
  const sheets = { 'แปลง': [['เลขโฉนด', 'กลุ่ม', 'ไร่'], ['1001', 'A', '99'], ['1002', 'A', '1']] };
  const { errors, plan } = check(original, sheets);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(sum(apply(original, plan)), sum(original));
});
