'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { findRegion, splitRegion } = require('../src/regions');

const grid = (rows) => {
  const cells = rows.join('').split('');
  return [Uint8Array.from(cells, (c) => (c === '.' ? 0 : 1)), Uint8Array.from(cells, (c) => (c === 'o' ? 1 : 0)), rows[0].length, rows.length];
};

test('ระบายเฉพาะพื้นที่ปิดรอบจุด', () => {
  const g = grid(['#########', '#...#...#', '#...#...#', '#...#...#', '#########']);
  const r = findRegion(...g, 2, 2, 100);
  assert.equal(r.pixels.length, 9);
  assert.deepEqual(r.label, [2, 2]);
  assert.equal(findRegion(...g, 4, 2, 100).pixels.length, 9); // หมุดตกบนเส้น
});

test('พื้นที่รั่วออกนอกภาพหรือใหญ่เกินจะไม่ระบาย', () => {
  assert.equal(findRegion(...grid(['#####', '#...o', '#####']), 1, 1, 100), null);
  assert.equal(findRegion(...grid(['#####', '#...#', '#####']), 1, 1, 2), null);
});

test('แบ่งพื้นที่จากตะวันตกตามสัดส่วน และแนวแบ่งไม่ออกนอกพื้นที่', () => {
  const width = 120;
  const pixels = [];
  for (let y = 10; y < 20; y++) for (let x = 10; x < 110; x++) pixels.push(y * width + x);
  const s = splitRegion(pixels, width, 0.7324768988, 1);
  const first = pixels.filter((p) => s.isFirst(p % width, Math.floor(p / width)));
  assert.ok(Math.abs(first.length / pixels.length - 0.7325) < 0.01);
  assert.ok(first.includes(10 * width + 10) && !first.includes(10 * width + 109));
  assert.equal(s.segments.length, 1);
  for (const [x, y] of s.segments[0]) assert.ok(x > 80 && x < 86 && Math.round(y) >= 10 && Math.round(y) <= 19);
});
