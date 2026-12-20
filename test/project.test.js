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
