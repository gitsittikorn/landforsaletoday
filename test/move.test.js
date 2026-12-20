'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../web/move');

const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

test('เลื่อนการแสดงผลโดยไม่แก้จุดเดิม', () => {
  const points = [[8, 98], [8.5, 98.5]];
  assert.deepEqual(M.shiftAll(points, [1, 2]), [[9, 100], [9.5, 100.5]]);
  assert.deepEqual(M.shiftAll([points, points], [1, 2])[1][0], [9, 100]);
  assert.deepEqual(M.shiftAll(points, undefined), points);
  assert.deepEqual(points, [[8, 98], [8.5, 98.5]]);
});

test('จำตำแหน่ง ล้างบางส่วน และคืนค่าเริ่มต้น', () => {
  const storage = memory();
  const store = M.createStore(storage);
  let changes = 0;
  store.onChange(() => changes++);
  store.set('draw:a:seg:0', [0.1, 0.2]);
  store.set('draw:a:total', [0.3, 0.4]);
  store.save();
  assert.deepEqual(M.createStore(storage).get('draw:a:total'), [0.3, 0.4]);
  store.drop('draw:a:seg:');
  assert.equal(M.createStore(storage).size(), 1);
  store.reset();
  assert.equal(M.createStore(storage).size(), 0);
  assert.equal(changes, 3);
});

test('ข้อมูลเสียหรือเบราว์เซอร์ไม่ให้บันทึกไม่ทำให้พัง', () => {
  for (const raw of [null, 'x', '{}', '{"offsets":{"a":[1],"b":"x"}}']) assert.equal(M.parse(raw).size, 0);
  const blocked = M.createStore({ getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); } });
  blocked.set('a', [1, 1]);
  blocked.save();
  assert.equal(blocked.size(), 1);
});
