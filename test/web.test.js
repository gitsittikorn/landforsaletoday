'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { formatArea, tenthsFromSquareMeters } = require('../web/area');
const { parseView, buildQuery } = require('../web/view');
const { clipAccess } = require('../src/access');
const { selectRecords, buildBundle, checkTotals } = require('../src/bundle');

test('รวมเนื้อที่แบบไม่คลาดเคลื่อน', () => {
  assert.equal(tenthsFromSquareMeters(20800), 52000);
  assert.equal(formatArea(52000 + 18992), '17 ไร่ 2 งาน 99.2 ตารางวา');
});

test('พารามิเตอร์ URL', () => {
  const all = ['A', 'B', 'C'];
  assert.deepEqual(parseView('', all).groups, ['A']);
  assert.deepEqual(parseView('?groups=c,a', all).groups, ['A', 'C']);
  assert.deepEqual(parseView('?groups=', all).groups, []);
  assert.deepEqual(parseView('?groups=zzz', all).groups, ['A']);
  assert.deepEqual(parseView('?preset=all', ['A', 'B']).groups, ['A', 'B']);
  const view = parseView(buildQuery(['B'], [8.5, 98.5], 17.25), all);
  assert.deepEqual([view.center, view.zoom], [[8.5, 98.5], 17.25]);
  assert.equal(parseView('?c=abc&z=17', all).center, null);
});

test('ชุดข้อมูล public ไม่มีแปลงและข้อมูลที่ไม่ขาย', () => {
  const config = {
    expect: { province: 'ก', district: 'ข' },
    groups: [
      { id: 'A', name: 'ใหญ่', parcels: ['1'], expectedArea: '1-0-0' },
      { id: 'C', name: 'ไม่ขาย', offered: false, parcels: ['2'], expectedArea: '2-0-0' },
    ],
    splits: [{ parcelNo: '1', offeredSquareMeters: 1600 }],
    parcelOrder: { 1: 1, 2: 2 },
    publicGroups: ['A'],
  };
  const record = (parcelNo) => ({
    parcelNo, status: 'ok', province: 'ก', district: 'ข', subdistrict: 'ค', googleMapsUrl: 'u',
    area: { squareMeters: 3200 }, mapSheet: 'INTERNAL-ONLY',
  });
  const selected = selectRecords(config, [record('1'), record('2')]);
  const fill = (order) => ({
    order, fill: { url: 'all', partUrls: ['sale', 'rest'], bounds: [[1, 1], [1.001, 1.001]], label: [1, 1], restLabel: [1, 1], segments: [[[1, 1], [1, 1.001]]] },
  });
  const make = (build) => buildBundle({ config, selected, fills: [fill(1), fill(2)], tiles: [], build });

  const internal = make('internal');
  assert.equal(internal.units.length, 3);
  assert.ok(checkTotals(config, internal).find((t) => t.id === 'A').ok);
  const pub = make('public');
  assert.deepEqual(pub.units.map((u) => [u.parcelNo, u.tenths, u.fill.url]), [['1', 4000, 'sale']]);
  assert.doesNotMatch(JSON.stringify(pub), /rest|คงเหลือ|INTERNAL-ONLY|"2"/);
  assert.throws(() => selectRecords(config, [record('1')]), /ยังไม่มีข้อมูล/);
});

test('จัดประเภทข้อผิดพลาด', () => {
  const { classify, NOTICES } = require('../web/notice');
  assert.equal(classify(503, '{"error":"no-data"}'), 'nodata');
  assert.equal(classify(429, '{"error":"quota"}'), 'quota');
  assert.equal(classify(429, 'error code: 1027'), 'quota');
  assert.equal(classify(503, 'error code: 1102'), 'cpu');
  assert.equal(classify(500, '<html>'), 'server');
  for (const kind of ['quota', 'cpu', 'nodata', 'offline', 'server', 'tiles']) assert.ok(NOTICES[kind].action);
});

test('หมายเลขแปลงคงที่ตาม parcelOrder ไม่ขึ้นกับลำดับกลุ่ม', () => {
  // โครงสร้างเดียวกับของจริง: กลุ่มเล็กได้หมายเลขท้ายสุด แม้อยู่ก่อนกลุ่มไม่ขาย
  const sale = ['a', 'b', 'c', 'd', 'e'];
  const unsold = ['f', 'u1', 'u2', 'u3', 'u4', 'u5', 'u6'];
  const config = {
    expect: { province: 'ก', district: 'ข' },
    groups: [
      { id: 'A', name: 'A', parcels: sale },
      { id: 'B', name: 'B', parcels: ['s'] },
      { id: 'C', name: 'C', offered: false, parcels: unsold },
    ],
    splits: [{ parcelNo: 'e', offeredSquareMeters: 1600 }],
    publicGroups: ['A', 'B'],
    parcelOrder: Object.fromEntries([...sale, ...unsold, 's'].map((n, i) => [n, i + 1])),
    parcelColors: { s: '#123456' },
  };
  const records = [...sale, 's', ...unsold].map((parcelNo) => ({
    parcelNo, status: 'ok', province: 'ก', district: 'ข', area: { squareMeters: 3200 },
  }));
  const selected = selectRecords(config, records);
  assert.deepEqual(selected.map((s) => s.order), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  const fills = selected.map(({ order }) => ({
    order, fill: { url: 'x', partUrls: ['sale', 'rest'], bounds: [[1, 1], [1.001, 1.001]], label: [order, order], restLabel: [0, 0], segments: [] },
  }));
  const bundle = buildBundle({ config, selected, fills, tiles: [], build: 'internal' });
  const numbers = (groups) => bundle.units.filter((u) => groups.includes(u.group)).map((u) => u.order);
  assert.deepEqual(numbers(['A', 'B']), [1, 2, 3, 4, 5, 13]);
  assert.deepEqual(numbers(['B']), [13]);
  assert.deepEqual(numbers(['C']), [5, 6, 7, 8, 9, 10, 11, 12]);
  // ภาพและตำแหน่งตัวเลขต้องจับคู่กับแปลงเดิม
  for (const u of bundle.units.filter((x) => x.offered)) assert.deepEqual(u.marker, [u.order, u.order]);
  assert.equal(bundle.units.find((u) => u.parcelNo === 's').color, '#123456');

  assert.throws(() => selectRecords({ ...config, parcelOrder: { ...config.parcelOrder, s: 1 } }, records), /ซ้ำ/);
  assert.throws(() => selectRecords({ ...config, parcelOrder: {} }, records), /ยังไม่ได้กำหนดหมายเลข/);
});

test('รวม mask: ปิดรอยต่อแคบ ไม่เติมที่ว่างกว้างหรือแปลงที่ไม่ได้เลือก', () => {
  const U = require('../web/unify');
  const width = 40, height = 14;
  const rect = (x, w) => ({ alpha: new Uint8Array(w * 8).fill(1), width: w, height: 8, x, y: 3 });
  const count = (m) => m.reduce((a, b) => a + b, 0);
  const build = (parts, excluded) => U.close(U.compose(parts, width, height), width, height, 2, excluded);

  const touching = build([rect(3, 10), rect(16, 10)]); // ห่างกัน 3 พิกเซล = เส้นแปลง
  assert.equal(U.countPieces(touching, width, height, 1), 1);
  assert.equal(U.outline(touching, width, height).length, 1);

  const apart = build([rect(3, 10), rect(25, 10)]); // มีที่ดินอื่นคั่น
  assert.equal(U.countPieces(apart, width, height, 1), 2);
  assert.equal(count(apart), 160);

  const excluded = U.compose([rect(13, 3)], width, height); // แปลงที่ไม่ได้เลือกกว้างเท่ารอยต่อ
  assert.equal(count(build([rect(3, 10), rect(16, 10)], excluded)), 160);

  const ring = new Uint8Array(width * height);
  for (let y = 1; y < 13; y++) for (let x = 1; x < 30; x++) ring[y * width + x] = x > 5 && x < 25 && y > 3 && y < 10 ? 0 : 1;
  assert.equal(count(U.fillHoles(ring, width, height, 10)), count(ring)); // รูใหญ่คงไว้
  assert.equal(U.outline(ring, width, height).length, 2);
  assert.deepEqual(U.simplify(U.outline(U.compose([rect(3, 10)], width, height), width, height)[0], 1).length, 4);
});

test('พารามิเตอร์ unified', () => {
  assert.equal(parseView('', ['A']).unified, false);
  assert.equal(parseView('?unified=1', ['A']).unified, true);
  assert.equal(parseView(buildQuery(['A'], null, 0, true), ['A']).unified, true);
  assert.doesNotMatch(buildQuery(['A'], null, 0, false), /unified/);
});

test('spread แยกหมุดที่ซ้อนกันและไม่ขยับหมุดที่ห่างอยู่แล้ว', () => {
  const { spread } = require('../web/view');
  const points = [{ x: 0, y: 0, size: 22 }, { x: 0, y: 0, size: 22 }, { x: 5, y: 3, size: 22 }, { x: 200, y: 200, size: 18 }];
  const out = spread(points);
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(Math.hypot(out[i].x - out[j].x, out[i].y - out[j].y) >= 23.9);
  assert.deepEqual(out[3], { x: 200, y: 200 });
});

test('ทางเชื่อม: ตัดเฉพาะส่วนที่ทับแปลง และคิดเนื้อที่ตามสัดส่วน', () => {
  const mask = { alpha: new Array(100).fill(102), width: 10, height: 10, bounds: [[0, 0], [10, 10]] };
  // กรอบกว้างเกินแปลง เอาเฉพาะครึ่งตะวันออก
  const { rings, tenths } = clipAccess(mask, [[-5, 5], [15, 5], [15, 20], [-5, 20]], 1000);
  assert.equal(tenths, 500);
  const lons = rings.flat().map((p) => p[1]);
  assert.deepEqual([Math.min(...lons), Math.max(...lons)], [5, 10]);
  assert.throws(() => clipAccess(mask, [[20, 20], [21, 20], [21, 21]], 1000), /ไม่ทับ/);
  assert.equal(parseView('?access=1', ['A']).access, true);
  assert.match(buildQuery(['A'], null, 0, false, true), /&access=1$/);
});
