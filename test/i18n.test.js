'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const I18n = require('../web/i18n');
const { NOTICES } = require('../web/notice');
const { PRESETS } = require('../web/view');
const { formatArea, describeArea } = require('../web/area');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'web', name), 'utf8');

test('ทุกข้อความมีครบ 3 ภาษา และตัวแปรตรงกัน', () => {
  const holes = (s) => (s.match(/\{\d\}/g) || []).sort().join();
  for (const [key, list] of Object.entries(I18n.TEXT)) {
    assert.equal(list.length, 3, key);
    for (const text of list) assert.ok(text && holes(text) === holes(list[0]), key);
  }
  for (const lang of ['zh', 'en']) assert.deepEqual(Object.keys(I18n.NOTICES[lang]), Object.keys(NOTICES));
});

test('ข้อความในหน้าเว็บและชื่อมุมมองด่วนมีคำแปล และภาษาไทยตรงกับของเดิม', () => {
  const html = read('index.html');
  for (const [, key] of html.matchAll(/data-i18n(?:-label|-title)?="([^"]+)"/g)) assert.ok(I18n.TEXT[key], key);
  for (const [, key, text] of html.matchAll(/data-i18n="([^"]+)">([^<]+)</g)) assert.equal(text, I18n.t('th', key), key);
  for (const preset of PRESETS) assert.equal(I18n.t('th', 'preset.' + preset.id), preset.name);
});

test('หน่วยเนื้อที่มาจาก area.js ที่เดียว และเบราว์เซอร์ไม่แปลหน้าเว็บทับ', () => {
  for (const name of ['app.js', 'tools.js', 'move.js', 'draw.js', 'i18n.js', 'index.html']) {
    const code = read(name).replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
    assert.doesNotMatch(code, /ตารางวา|ตร\.ม|平方哇|平方米|Sq\. Wa/, name);
  }
  for (const name of ['index.html', 'login.html']) {
    assert.match(read(name), /<html[^>]*translate="no"/, name);
    assert.match(read(name), /name="google" content="notranslate"/, name);
  }
});

test('หน่วยเนื้อที่ตามภาษา ค่าเริ่มต้นเป็นไทย', () => {
  assert.equal(formatArea(81881), '20 ไร่ 1 งาน 88.1 ตารางวา');
  assert.equal(formatArea(4000 + 1000 + 5, 'en'), '1 Rai 1 Ngan 0.5 Sq. Wa');
  assert.equal(formatArea(4000, 'zh'), '1 莱 0 颜 0 平方哇');
});

test('เนื้อที่พร้อมตารางเมตร: ไร่×1600 + งาน×400 + ตารางวา×4', () => {
  const tenths = 12 * 4000 + 3 * 1000 + 224;
  assert.equal(describeArea(tenths), '12 ไร่ 3 งาน 22.4 ตารางวา (20,489.6 ตร.ม.)');
  assert.equal(describeArea(tenths, 'zh'), '12 莱 3 颜 22.4 平方哇（20,489.6 平方米）');
  assert.equal(describeArea(tenths, 'en'), '12 Rai 3 Ngan 22.4 Sq. Wa (20,489.6 m²)');
  assert.equal(describeArea(1), '0 ไร่ 0 งาน 0.1 ตารางวา (0.4 ตร.ม.)');
});

test('หน้า Login ก่อนเข้าระบบไม่มีข้อความเรื่องแปลงที่ดิน', () => {
  const login = read('login.js');
  for (const word of ['ไม่เสนอขาย', 'แปลงพิเศษ', 'ทางเชื่อม', 'คงเหลือ']) assert.ok(!login.includes(word), word);
});
