'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { measure, SIDES } = require('../web/measure');

const LAT = 8.29, LON = 98.3;
const at = (x, y) => [LAT + y / 110574, LON + x / (111320 * Math.cos((LAT * Math.PI) / 180))];
const near = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 0.05, `${what}: ${actual} ควรเป็น ${expected}`);

test('สี่เหลี่ยม 200x50 ม.: ด้านทั้งสี่ ความกว้าง ความยาว และพื้นที่', () => {
  const corners = [at(0, 0), at(200, 0), at(200, 50), at(0, 50)];
  for (const ring of [corners, [...corners].reverse()]) { // ทิศการวนไม่มีผล
    const m = measure(ring);
    for (const [side, meters] of [['north', 200], ['south', 200], ['east', 50], ['west', 50]]) near(m.sides[side].meters, meters, side);
    near(m.area, 10000, 'area');
    near(m.length.meters, 200, 'length');
    near(m.width.meters, 50, 'width');
    assert.ok(m.sides.north.label[0] > m.sides.south.label[0]);
    assert.ok(m.sides.east.label[1] > m.sides.west.label[1]);
  }
});

test('ความกว้างวัดตั้งฉากกับความยาว ไม่ขึ้นกับการหมุนแปลง', () => {
  // สี่เหลี่ยมยาว 300 กว้าง 40 หมุน 30 องศา
  const turn = (x, y) => at(x * Math.cos(0.5236) - y * Math.sin(0.5236), x * Math.sin(0.5236) + y * Math.cos(0.5236));
  const m = measure([turn(0, 0), turn(300, 0), turn(300, 40), turn(0, 40)]);
  near(m.length.meters, 300, 'length');
  near(m.width.meters, 40, 'width');
});

test('แปลงโค้งงอ: ความกว้างเป็นช่วงภายในที่ดิน ไม่นับความโค้ง', () => {
  // แถบกว้าง 20 ม. ยาว 400 ม. หักกลางขึ้น 40 ม.
  const m = measure([[0, 0], [200, 40], [400, 0], [400, 20], [200, 60], [0, 20]].map(([x, y]) => at(x, y)));
  near(m.width.meters, 20, 'width');
  near(m.length.meters, 400, 'length');
});

test('ผลรวมสี่ด้านเท่าเส้นรอบรูป แม้รูปเว้า', () => {
  const points = [[0, 0], [100, 0], [100, 30], [40, 30], [40, 80], [0, 80]];
  const m = measure(points.map(([x, y]) => at(x, y)));
  near(SIDES.reduce((sum, s) => sum + m.sides[s].meters, 0), 360, 'perimeter');
  near(m.sides.north.meters, 100, 'north');
  near(m.sides.east.meters, 80, 'east');
});
