'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { formatArea, tenthsFromSquareMeters } = require('../web/area');
const { parseView, buildQuery } = require('../web/view');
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
