'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { fromBundle, toBundle, validate, toBackup, readBackup } = require('../web/project');

const png = 'data:image/png;base64,AA==';
const fill = { url: png, bounds: [[1, 1], [2, 2]] };
const unit = (parcelNo, group, tag, tenths, details) => ({
  order: Number(parcelNo), parcelNo, subdistrict: 'ค', googleMapsUrl: 'https://maps.example', group, offered: group === 'A',
  color: '#123456', marker: [1, 1], fill, tag, tenths, details,
});
const bundle = {
  groups: [{ id: 'A', name: 'ขาย', offered: true }, { id: 'C', name: 'ไม่ขาย', offered: false }],
  units: [
    unit('1', 'A', 'ส่วนเสนอขาย', 300, [['พื้นที่ตามโฉนด', 500], ['พื้นที่เสนอขาย', 300]]),
    unit('1', 'C', 'ส่วนคงเหลือ', 200, [['พื้นที่คงเหลือ', 200]]),
    unit('2', 'A', '', 100, [['พื้นที่ตามโฉนด', 100]]),
  ],
  splitLines: [{ groups: ['A', 'C'], segments: [] }],
  tiles: [{ bbox: [1, 1, 2, 2], url: png }],
  accessLink: { order: 1, tenths: 50, rings: [[[1, 1], [2, 2], [1, 2]]] },
};
const backupOf = () => {
  const { project, assets } = fromBundle(bundle);
  return structuredClone(toBackup('x', project, assets));
};

test('โครงการ: แปลงข้อมูลเดิมแล้วแปลงกลับได้ครบ และเก็บเนื้อที่ตามโฉนดไว้', () => {
  const { project, assets } = fromBundle(bundle);
  assert.deepEqual(project.parcels.map((p) => [p.parcelNo, p.deedTenths, p.parts.length]), [['1', 500, 2], ['2', 100, 1]]);
  assert.deepEqual(toBundle(project, assets), bundle);
  for (const input of [toBackup('x', project, assets), bundle]) {
    const read = readBackup(input);
    assert.deepEqual(toBundle(read.project, read.assets), bundle);
  }
});

test('โครงการ: ปฏิเสธไฟล์ที่ผิดรูปแบบหรือมีค่าที่แทรก HTML ได้', () => {
  const broken = (change) => {
    const copy = backupOf();
    change(copy);
    assert.throws(() => readBackup(copy), /ไม่ถูกต้อง/);
  };
  broken((b) => (b.project.parcels[0].parts[0].color = '"><img src=x>'));
  broken((b) => (b.project.parcels[0].googleMapsUrl = 'javascript:alert(1)'));
  broken((b) => (b.project.parcels[1].parcelNo = '1'));
  broken((b) => (b.project.parcels[0].parts[0].group = 'Z'));
  broken((b) => (b.assets.tiles[0].url = 'https://evil.example/x.png'));
  broken((b) => (b.format = 'other'));
  assert.throws(() => validate(null));
});

test('ข้อมูลจริงในเครื่อง (ถ้ามี): แปลงไปกลับแล้วเหมือนเดิมทุกค่า', { skip: !fs.existsSync('dist/data/internal.json') }, () => {
  for (const build of ['internal', 'public']) {
    const real = JSON.parse(fs.readFileSync(`dist/data/${build}.json`, 'utf8'));
    delete real.build;
    const { project, assets } = readBackup(real);
    assert.deepEqual(toBundle(project, assets), real);
  }
});

test('โครงการ: สร้าง เปลี่ยนชื่อ และโครงการหลักไม่ถูกเขียนทับ', async () => {
  const store = await import('../worker/projects.js');
  const map = new Map();
  const storage = {
    get: async (k) => map.get(k),
    put: async (k, v) => void map.set(k, v),
    list: async ({ prefix }) => new Map([...map].filter(([k]) => k.startsWith(prefix))),
  };
  assert.deepEqual(await store.list(storage), [{ id: 'default', name: 'โครงการปัจจุบัน' }]);
  const made = await store.create(storage, 'ใหม่');
  await store.rename(storage, 'default', 'หลัก');
  assert.deepEqual((await store.list(storage)).map((p) => p.name), ['หลัก', 'ใหม่']);
  assert.equal((await store.get(storage, 'default')).legacy, true);
  assert.equal((await store.get(storage, made.id)).project, null);
  assert.equal(await store.rename(storage, 'nope', 'x'), null);
  assert.equal(store.cleanName('  '), null);
  assert.equal(store.cleanName('a'.repeat(81)), null);
});

test('กลุ่ม: ย้ายแปลง เปลี่ยนสี/สถานะ แนวแบ่งและมุมมองด่วนตามไป ต้นฉบับไม่ถูกแก้', () => {
  const { prepareEdit, finishEdit, nextId } = require('../web/project');
  const { project, assets } = fromBundle(bundle);
  const original = structuredClone(project);
  const draft = prepareEdit(project);
  draft.groups.push({ id: nextId(draft.groups, 'G'), name: 'จอง', status: 'reserved', color: '#ff0000' });
  draft.parcels[0].parts[0].group = 'G1';
  draft.parcels[1].parts[0].extraGroups = ['G1', 'A', 'zz'];
  draft.presets = [{ id: 'v1', name: 'ของฉัน', groups: ['G1', 'gone'] }, { id: 'v2', name: 'ว่าง', groups: ['gone'] }];
  const saved = finishEdit(project, draft);
  assert.deepEqual(project, original);
  validate(saved);
  assert.deepEqual(saved.splitLines[0].groups, ['G1', 'C']);
  assert.deepEqual(saved.parcels[1].parts[0].extraGroups, ['G1']);
  assert.deepEqual(saved.presets, [{ id: 'v1', name: 'ของฉัน', groups: ['G1'] }]);
  const { units, presets } = toBundle(saved, assets);
  assert.deepEqual([units[0].color, units[0].offered, units[0].recolor], ['#ff0000', true, true]);
  assert.deepEqual([units[1].offered, units[1].color], [false, '#d9d9d9']);
  assert.equal(units[2].recolor, undefined);
  assert.equal(presets.length, 1);
  // ย้ายส่วนที่ไม่ขายเข้ากลุ่มขาย: ได้สีตามหมายเลขแปลงแทนสีเทา
  const grey = prepareEdit(project);
  grey.parcels[0].parts[1].color = '#d9d9d9';
  grey.parcels[0].parts[1].group = 'A';
  const back = toBundle(finishEdit(project, grey), assets).units[1];
  assert.deepEqual([back.offered, back.color], [true, '#f9a825']);
});

test('กลุ่ม: ปฏิเสธสี สถานะ และรหัสกลุ่มที่ไม่ถูกต้อง และคิดเนื้อที่วงปิด', () => {
  const { ringTenths } = require('../web/project');
  const bad = (change) => {
    const { project } = fromBundle(bundle);
    const copy = structuredClone(project);
    change(copy);
    assert.throws(() => validate(copy), /ไม่ถูกต้อง/);
  };
  bad((p) => (p.groups[0].color = 'red;x'));
  bad((p) => (p.groups[0].status = 'other'));
  bad((p) => (p.parcels[0].parts[0].extraGroups = ['Z']));
  bad((p) => (p.presets = [{ id: '"><', groups: [] }]));
  bad((p) => (p.presets = [{ id: 'v1', groups: ['Z'] }]));
  // สี่เหลี่ยมด้านละ 40 ม. = 1,600 ตร.ม. = 4,000 หน่วย (คลาดจากเส้นโค้งโลกได้เล็กน้อย)
  const lat = 8, dy = 40 / 110574, dx = 40 / (111320 * Math.cos((lat * Math.PI) / 180));
  assert.equal(ringTenths([[lat, 98], [lat, 98 + dx], [lat + dy, 98 + dx], [lat + dy, 98]]), 4000);
});

test('โครงการ: บันทึกการแก้ไขตาม rev และคืนค่าข้อมูลเดิมได้', async () => {
  const store = await import('../worker/projects.js');
  const map = new Map();
  const storage = { get: async (k) => map.get(k), put: async (k, v) => void map.set(k, v), list: async () => new Map() };
  const data = { project: { a: 1 }, assetsKey: 'k' };
  assert.equal((await store.get(storage, 'default')).rev, 0);
  assert.equal((await store.save(storage, 'default', 0, data)).rev, 1);
  assert.deepEqual(await store.save(storage, 'default', 0, data), { conflict: true });
  assert.equal((await store.get(storage, 'default')).assetsKey, 'k');
  await store.save(storage, 'default', 1, null);
  assert.equal((await store.get(storage, 'default')).legacy, true);
  assert.equal((await store.get(storage, 'default')).rev, 2);
  assert.equal(await store.save(storage, 'nope', 0, data), null);
});

test('ราคา: รายแปลงมาก่อนกลุ่ม ขายบางส่วน แยกตามสถานะ และไม่นับส่วนไม่ขาย', () => {
  const { summarize, prepareEdit, finishEdit } = require('../web/project');
  const { project, assets } = fromBundle(bundle);
  const draft = prepareEdit(project);
  draft.groups[0].price = 1000000;
  draft.parcels[1].parts[0].price = 2000000;
  draft.parcels[1].parts[0].saleTenths = 40;
  const saved = finishEdit(project, draft);
  validate(saved);
  const { units } = toBundle(saved, assets);
  assert.deepEqual(units.map((u) => u.price), [1000000, undefined, 2000000]);
  const sum = summarize(units, () => 'sale');
  // 300 หน่วย x 1,000,000/4000 + 40 หน่วย x 2,000,000/4000
  assert.deepEqual(sum.sale, { count: 2, tenths: 340, value: 75000 + 20000, unpriced: 0 });
  assert.equal(summarize(units, () => 'sold').sold.value, 95000);
  for (const change of [(p) => (p.groups[0].price = -1), (p) => (p.parcels[1].parts[0].saleTenths = 101), (p) => (p.showPrice = 'yes')]) {
    const copy = structuredClone(saved);
    change(copy);
    assert.throws(() => validate(copy), /ไม่ถูกต้อง/);
  }
});

test('เผยแพร่: เฉพาะกลุ่มที่เลือก ไม่มีราคาหรือพื้นที่คงเหลือหลุดออกไป', () => {
  const { toPublic } = require('../web/project');
  const source = structuredClone(bundle);
  source.units[0].price = 5;
  source.units[0].extraGroups = ['C'];
  source.units[0].details.push(['พื้นที่คงเหลือ', 200]);
  source.presets = [{ id: 'v1', name: 'ลับ', groups: ['A', 'C'] }];
  const out = toPublic(source, { groupIds: ['A'] });
  assert.equal(out.build, 'public');
  assert.deepEqual(out.groups.map((g) => g.id), ['A']);
  assert.deepEqual(out.units.map((u) => u.parcelNo), ['1', '2']);
  assert.doesNotMatch(JSON.stringify(out), /"price"|extraGroups|คงเหลือ",200|ลับ/);
  assert.equal(toPublic(source, { groupIds: ['A'], showPrice: true }).units[0].price, 5);
  validate(fromBundle(out).project);
});
