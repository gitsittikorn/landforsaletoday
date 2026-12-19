'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { checkParcelNo, parseBoundary, buildRecord } = require('../src/parcel');
const { toCsv, toGeoJson, toKml } = require('../src/export');
const { redact } = require('../src/logger');

// ค่าจากผลค้นหาจริงของโฉนด 4106 (โหมดผู้เยี่ยมชม) ตัดเหลือเฉพาะฟิลด์ที่ใช้
const data = {
  result: [{
    parcelno: 'xxxx06', provname: 'พังงา', amphurname: 'ตะกั่วทุ่ง', tumbolname: 'โคกกลอย',
    parcellat: '8.29244256', parcellon: '98.29606407', rai: '20', ngan: '1', wa: '88', subwa: '1', parcelbound: '',
  }],
};
const args = { order: 1, requested: '4106', province: 'พังงา', district: 'ตะกั่วทุ่ง', data };

test('ตรวจเลขโฉนด', () => {
  assert.equal(checkParcelNo('4106', '4106'), 'exact');
  assert.equal(checkParcelNo('4106', 'xxxx06'), 'masked');
  assert.equal(checkParcelNo('4106', 'xxxx08'), 'mismatch');
  assert.equal(checkParcelNo('4106', ''), 'mismatch');
});

test('สร้างระเบียนและคำนวณเนื้อที่', () => {
  const r = buildRecord(args);
  assert.equal(r.status, 'ok');
  assert.equal(r.area.squareWa, 88.1);
  assert.equal(r.area.squareMeters, 32752.4);
  assert.equal(r.boundary, null);
  assert.match(r.googleMapsUrl, /query=8\.29244256,98\.29606407$/);
  assert.equal(buildRecord({ ...args, requested: '4108' }).status, 'invalid');
  assert.equal(buildRecord({ ...args, data: { result: [] } }), null);
});

test('ขอบเขตแปลงรับเฉพาะพิกัดที่ตีความได้แน่นอน', () => {
  const g = parseBoundary('POLYGON((98.1 8.1, 98.2 8.1, 98.2 8.2, 98.1 8.1))');
  assert.equal(g.type, 'Polygon');
  assert.deepEqual(g.coordinates[0][0], [98.1, 8.1]);
  assert.equal(parseBoundary(''), null);
  assert.equal(parseBoundary('POLYGON((422816 916397, 422817 916397, 422817 916398, 422816 916397))'), null);
  assert.equal(parseBoundary('abc'), null);
});

test('ส่งออก CSV, GeoJSON, KML', () => {
  const records = [buildRecord(args), { order: 2, parcelNo: '4108', status: 'not_found', problems: [], warnings: [] }];
  assert.equal(toCsv(records).trim().split('\r\n').length, 3);
  assert.deepEqual(toGeoJson(records).features.map((f) => f.geometry.coordinates), [[98.29606407, 8.29244256]]);
  assert.match(toKml(records), /<coordinates>98\.29606407,8\.29244256,0<\/coordinates>/);
});

test('log ไม่เก็บ token', () => {
  assert.doesNotMatch(redact('Authorization: Bearer abc.def x?token=zzz'), /abc|zzz/);
});

test('แปลงตารางเมตรเป็นไร่ งาน ตารางวา', () => {
  const { areaText } = require('../src/parcel');
  assert.equal(areaText(20800), '13 ไร่ 0 งาน 0 ตารางวา');
  assert.equal(areaText(7596.8), '4 ไร่ 2 งาน 99.2 ตารางวา');
  assert.equal(areaText(28396.8), '17 ไร่ 2 งาน 99.2 ตารางวา');
});
