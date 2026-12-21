'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../web/collect');
const P = require('../web/project');

const base = () => ({
  ...P.empty().project,
  groups: [{ id: 'A', name: 'กลุ่ม A', status: 'sale', offered: true }],
  parcels: [{
    parcelNo: '1001', order: 1, deedTenths: 8000,
    parts: [{ group: 'A', offered: true, color: '#f9a825', marker: [13.7, 100.5], tag: '', tenths: 8000, details: [['พื้นที่ตามโฉนด', 8000]] }],
  }],
});
const rec = (over = {}) => ({ parcelNo: '2002', status: 'ok', province: 'สระบุรี', district: 'เมือง', subdistrict: 'ต.ก', latitude: 14.5, longitude: 100.9, areaTenths: 4000, ...over });
const results = (...records) => ({ format: 'landmap-results', version: 1, records });
// สี่เหลี่ยมประมาณ 40x40 ม. (= 400 ตร.ว. = 4000 หน่วย)
const square = [[14.5, 100.9], [14.5, 100.90038], [14.50036, 100.90038], [14.50036, 100.9]];

test('เพิ่มเข้าคิว: ข้ามโฉนดที่มีอยู่/ซ้ำ ปฏิเสธเลขผิดรูปแบบและไม่ระบุอำเภอ', () => {
  assert.deepEqual(C.parseDeeds('2002, 2003\n2002 2004;'), ['2002', '2003', '2004']);
  const r = C.enqueue(base(), { province: 'สระบุรี', district: 'เมือง', deeds: ['1001', '2002', '2003'] });
  assert.deepEqual(r.added, ['2002', '2003']);
  assert.deepEqual(r.skipped, ['1001']);
  assert.equal(r.project.queue.length, 2);
  const again = C.enqueue(r.project, { province: 'สระบุรี', district: 'เมือง', deeds: ['2002'] });
  assert.deepEqual(again.skipped, ['2002']);
  assert.ok(C.enqueue(base(), { province: '', district: 'เมือง', deeds: ['2'] }).problems.length);
  assert.ok(C.enqueue(base(), { province: 'ก', district: 'ข', deeds: ['<b>'] }).problems.length);
  P.validate(r.project);
});

test('ไฟล์คิวมีเฉพาะรายการที่ยังรอ และไม่มีข้อมูลอื่นของโครงการ', () => {
  let p = C.enqueue(base(), { province: 'ก', district: 'ข', deeds: ['1', '2', '3'] }).project;
  p = { ...p, queue: p.queue.map((q, i) => ({ ...q, status: ['done', 'failed', 'queued'][i] })) };
  const file = C.toQueueFile(p);
  assert.equal(file.format, 'landmap-queue');
  assert.deepEqual(file.items.map((i) => i.parcelNo), ['2', '3']);
  assert.deepEqual(Object.keys(file.items[0]).sort(), ['district', 'parcelNo', 'province']);
  assert.deepEqual(C.removeDone(p).queue.map((q) => q.parcelNo), ['2', '3']);
});

test('ผลลัพธ์: เพิ่มแปลงใหม่ด้วยค่าที่ได้รับจริง ไม่เขียนทับของเดิม และตรวจจังหวัด/อำเภอ', () => {
  let p = C.enqueue(base(), { province: 'สระบุรี', district: 'เมือง', deeds: ['2002', '2003', '2004', '1001'] }).project;
  p = { ...p, queue: [...p.queue, { parcelNo: '1001', province: 'สระบุรี', district: 'เมือง', status: 'queued' }] };
  const r = C.applyResults(p, results(
    rec(), rec({ parcelNo: '2003', district: 'อื่น' }), rec({ parcelNo: '2004', status: 'not_found', error: 'ไม่พบข้อมูล' }),
    rec({ parcelNo: '1001' }), rec({ parcelNo: '9', latitude: 40 }), { status: 'ok' },
  ), 'A');
  assert.deepEqual(r.added.map((a) => a.parcelNo), ['2002']);
  assert.deepEqual(r.skipped.map((a) => a.parcelNo), ['1001']);
  assert.equal(r.failed.length, 4);
  const added = r.project.parcels.find((x) => x.parcelNo === '2002');
  assert.equal(added.order, 2);
  assert.equal(added.deedTenths, 4000);
  assert.deepEqual(added.parts[0].marker, [14.5, 100.9]);
  assert.equal(added.source, 'landsmaps');
  assert.equal(r.project.parcels.find((x) => x.parcelNo === '1001').deedTenths, 8000);
  const status = Object.fromEntries(r.project.queue.map((q) => [q.parcelNo, q.status]));
  assert.deepEqual(status, { 2002: 'done', 2003: 'failed', 2004: 'failed', 1001: 'done' });
  P.validate(r.project);
  assert.equal(P.toBundle(r.project, { fills: {}, tiles: [] }).units.find((u) => u.parcelNo === '2002').offered, true);
});

test('ต้องเลือกกลุ่มที่มีจริง และไฟล์ที่ไม่ใช่ผลลัพธ์ถูกปฏิเสธ', () => {
  assert.equal(C.applyResults(base(), results(rec()), 'ZZ').added.length, 0);
  assert.throws(() => C.readResults({ format: 'x' }));
  assert.throws(() => C.readResults({ format: 'landmap-results', version: 1 }));
});

test('ขอบเขต: อ่านจาก GeoJSON เฉพาะ Polygon ไม่มีรู และเตือนเมื่อเนื้อที่ต่างจากโฉนดเกิน 3%', () => {
  const ok = { type: 'Polygon', coordinates: [[...square.map(([la, lo]) => [lo, la]), [100.9, 14.5]]] };
  assert.equal(C.ringFromGeometry(ok).length, 4);
  assert.equal(C.ringFromGeometry({ type: 'MultiPolygon', coordinates: [] }), null);
  assert.equal(C.ringFromGeometry({ type: 'Polygon', coordinates: [ok.coordinates[0], ok.coordinates[0]] }), null);
  const near = C.applyResults(base(), results(rec({ boundary: ok })), 'A');
  assert.equal(near.project.parcels[1].parts[0].boundary.length, 4);
  assert.equal(near.warnings.length, 0);
  const far = C.applyResults(base(), results(rec({ boundary: ok, areaTenths: 6000 })), 'A');
  assert.equal(far.warnings.length, 1);
  assert.match(far.warnings[0].message, /ต่าง/);
  const audit = C.auditAreas(far.project);
  assert.deepEqual([audit.mismatched.length, audit.matched.length, audit.unchecked], [1, 0, ['1001']]);
  P.validate(far.project);
});

test('กรอกเอง: ตรวจเนื้อที่ พิกัด ขอบเขต และไม่รับค่าที่ขาด', () => {
  const input = { parcelNo: '3003', lat: '14.5', lon: '100.9', rai: '1', ngan: '2', wa: '50.5', groupId: 'A', boundary: '' };
  const r = C.addManual(base(), input);
  assert.deepEqual(r.errors, []);
  assert.equal(r.parcel.deedTenths, 4000 + 2000 + 505);
  assert.equal(r.parcel.source, 'manual');
  P.validate(r.project);
  const bad = (over) => C.addManual(base(), { ...input, ...over }).errors.length > 0;
  assert.ok(bad({ parcelNo: '1001' }), 'ซ้ำ');
  assert.ok(bad({ lat: '' }), 'ไม่มีพิกัด');
  assert.ok(bad({ lat: '100.9', lon: '14.5' }), 'สลับพิกัด');
  assert.ok(bad({ rai: '0', ngan: '0', wa: '0' }), 'เนื้อที่ศูนย์');
  assert.ok(bad({ ngan: '4' }), 'งานเกิน 3');
  assert.ok(bad({ groupId: 'Q' }), 'ไม่มีกลุ่ม');
  assert.ok(bad({ boundary: '14.5,100.9\n14.6,100.9' }), 'ขอบเขตน้อยกว่า 3 จุด');
  assert.ok(bad({ boundary: '14.5,100.9\nabc\n14.6,100.9' }), 'ขอบเขตผิดรูปแบบ');
  const ring = C.addManual(base(), { ...input, boundary: square.map((p) => p.join(',')).join('\n') + '\n14.5,100.9' });
  assert.equal(ring.project.parcels[1].parts[0].boundary.length, 4);
  assert.equal(ring.warnings.length, 1, 'ขอบเขต ~400 ตร.ว. ต่างจากโฉนด 805 ตร.ว.');
});

test('validate ปฏิเสธคิวและขอบเขตที่ผิดรูปแบบ', () => {
  const p = C.enqueue(base(), { province: 'ก', district: 'ข', deeds: ['1'] }).project;
  assert.throws(() => P.validate({ ...p, queue: [{ ...p.queue[0], status: 'x' }] }));
  assert.throws(() => P.validate({ ...p, queue: 'x' }));
  const withBad = structuredClone(base());
  withBad.parcels[0].parts[0].boundary = [[1, 2], [3, 4]];
  assert.throws(() => P.validate(withBad));
  const badSource = structuredClone(base());
  badSource.parcels[0].source = 'x';
  assert.throws(() => P.validate(badSource));
});

test('ตัวเก็บข้อมูล: อ่านไฟล์คิว และผลลัพธ์ที่ได้นำเข้าเว็บได้โดยค่าตรงกับที่เว็บค้นหาส่งมา', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { readQueue, toResult } = require('../src/queue');
  const { buildRecord } = require('../src/parcel');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'q-')), 'q.json');
  const queue = C.enqueue(base(), { province: 'สระบุรี', district: 'เมือง', deeds: ['2002', '2003'] }).project;
  fs.writeFileSync(file, JSON.stringify(C.toQueueFile(queue)));
  const items = readQueue(file);
  assert.equal(items.length, 2);
  fs.writeFileSync(file, '{"format":"x"}');
  assert.throws(() => readQueue(file));

  const data = { result: [{ parcelno: '2002', provname: 'สระบุรี', amphurname: 'เมือง', tumbolname: 'ต.ก', parcellat: '14.5', parcellon: '100.9', rai: 1, ngan: 0, wa: 0, subwa: '5', owner: 'ห้ามเก็บ' }] };
  const result = toResult(buildRecord({ order: 1, requested: '2002', province: 'สระบุรี', district: 'เมือง', data }), items[0]);
  assert.equal(result.areaTenths, 4005);
  assert.equal(JSON.stringify(result).includes('ห้ามเก็บ'), false);
  const applied = C.applyResults(queue, { format: 'landmap-results', version: 1, records: [result, toResult({ status: 'error', error: 'หมดเวลา' }, items[1])] }, 'A');
  assert.deepEqual(applied.added.map((a) => a.parcelNo), ['2002']);
  assert.equal(applied.project.parcels[1].deedTenths, 4005);
  assert.equal(applied.project.queue.find((q) => q.parcelNo === '2003').status, 'failed');
});
