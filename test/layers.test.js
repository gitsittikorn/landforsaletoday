'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { reorder, place, parse, serialize } = require('../web/layers');

const order = ['a', 'b', 'c', 'd']; // a อยู่หลังสุด d อยู่หน้าสุด

test('ลำดับ: นำไปหน้าสุด/หลังสุด และเลื่อนทีละระดับ', () => {
  assert.deepStrictEqual(reorder(order, 'b', 'front'), ['a', 'c', 'd', 'b']);
  assert.deepStrictEqual(reorder(order, 'c', 'back'), ['c', 'a', 'b', 'd']);
  assert.deepStrictEqual(reorder(order, 'b', 'forward'), ['a', 'c', 'b', 'd']);
  assert.deepStrictEqual(reorder(order, 'c', 'backward'), ['a', 'c', 'b', 'd']);
});

test('ลำดับ: ที่สุดแล้วไม่เปลี่ยน และไม่แก้อาร์เรย์เดิม', () => {
  assert.deepStrictEqual(reorder(order, 'd', 'forward'), order);
  assert.deepStrictEqual(reorder(order, 'a', 'backward'), order);
  assert.deepStrictEqual(reorder(order, 'x', 'front'), order);
  assert.deepStrictEqual(reorder(order, 'a', 'bogus'), order);
  assert.deepStrictEqual(order, ['a', 'b', 'c', 'd']);
});

test('ลำดับ: ข้ามวัตถุที่ไม่ได้อยู่บนแผนที่ตอนนี้', () => {
  const present = new Set(['a', 'c', 'd']); // b ไม่แสดง
  assert.deepStrictEqual(reorder(order, 'a', 'forward', present), ['b', 'c', 'a', 'd']);
  assert.deepStrictEqual(reorder(order, 'c', 'backward', present), ['c', 'a', 'b', 'd']);
});

test('ลากวาง: วางหน้าหรือหลังเป้าหมาย', () => {
  assert.deepStrictEqual(place(order, 'a', 'c', true), ['b', 'c', 'a', 'd']);
  assert.deepStrictEqual(place(order, 'd', 'b', false), ['a', 'd', 'b', 'c']);
  assert.deepStrictEqual(place(order, 'a', 'a', true), order);
});

test('บันทึก: อ่านค่าเสียได้ค่าว่าง และกรองค่าที่ผิดชนิด', () => {
  assert.deepStrictEqual(parse('not json'), { order: [], hidden: [], locked: [] });
  const state = { order: ['a', 'b'], hidden: new Set(['a']), locked: new Set(['b']) };
  assert.deepStrictEqual(parse(serialize(state)), { order: ['a', 'b'], hidden: ['a'], locked: ['b'] });
  assert.deepStrictEqual(parse('{"order":["a",1,"a",null],"hidden":"x"}'), { order: ['a'], hidden: [], locked: [] });
});
