'use strict';
// คิวค้นหา นำผลเข้า กรอกเอง ตรวจเนื้อที่ และหน้าข้อจำกัด (เรียกจาก e2e-editor.js ก่อนคืนค่าข้อมูลเดิม)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = async function testCollect({ page, ready, shot }) {
  const BASE = new URL(page.url()).origin;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '/?preset=all');
  await ready();
  const pins = () => page.locator('.leaflet-marker-pane .num').count();
  const before = await pins();
  const reloaded = async (action) => {
    await Promise.all([page.waitForEvent('load'), action()]);
    await ready();
  };
  const setLang = (lang) => page.evaluate((v) => { const s = document.getElementById('lang'); s.value = v; s.dispatchEvent(new Event('change')); }, lang);

  // ----- ข้อจำกัด: เปิดได้จากหน้าจัดการโครงการ แยกกลุ่ม เรียงข้อ และเปลี่ยนภาษาได้ -----
  await page.click('#project-manage');
  await page.click('#project-limits');
  await page.locator('#collect[open]').waitFor();
  assert.equal(await page.locator('#collect-tabs .on').getAttribute('data-tab'), 'limits');
  assert.deepEqual(await page.locator('.limit-group').evaluateAll((groups) => groups.map((g) => g.querySelectorAll('ol > li').length)), [5, 7, 3, 2, 2, 2]);
  const headings = await page.locator('.limit-group h3').allInnerTexts();
  assert.equal(headings.length, 6);
  assert.ok(headings[0].startsWith('ก.'));
  await shot('collect-limits');
  await setLang('en');
  assert.ok((await page.locator('.limit-group h3').first().innerText()).startsWith('A. Searching'));
  assert.ok((await page.locator('.limit-group li').first().innerText()).includes('collector'));
  await setLang('zh');
  assert.ok((await page.locator('.limit-group h3').first().innerText()).includes('查询'));
  await setLang('th');
  assert.ok((await page.locator('#collect-tabs [data-tab=limits]').innerText()).includes('ข้อจำกัด'));
  await page.click('#collect-close');

  // ----- คิว: เพิ่ม ข้ามที่ซ้ำ ไฟล์คิวมีเฉพาะที่ยังรอ -----
  await page.click('#project-manage');
  await page.click('#project-collect');
  await page.fill('#queue-form [name=province]', 'สระบุรี');
  await page.fill('#queue-form [name=district]', 'เมือง');
  await page.fill('#queue-form [name=deeds]', '2002\n2003, 2002');
  await reloaded(() => page.click('#queue-form button[type=submit]'));
  await page.locator('#collect[open]').waitFor();
  assert.equal(await page.locator('#queue-list li').count(), 2);
  assert.ok((await page.locator('#collect-status').innerText()).includes('2'));
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#queue-download')]);
  const queue = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  assert.equal(queue.format, 'landmap-queue');
  assert.deepEqual(queue.items.map((i) => i.parcelNo), ['2002', '2003']);

  // ----- นำผลเข้า: เพิ่มแปลงใหม่ (ผลที่ไม่สำเร็จไม่ถูกเพิ่ม) แปลงมีขอบเขตแล้วเนื้อที่ไม่ตรงถูกเตือน -----
  await page.click('#collect-tabs [data-tab=results]');
  const square = [[14.5, 100.9], [14.5, 100.90038], [14.50036, 100.90038], [14.50036, 100.9]];
  const ring = (points) => ({ type: 'Polygon', coordinates: [[...points.map(([la, lo]) => [lo, la]), [points[0][1], points[0][0]]]] });
  const common = { province: 'สระบุรี', district: 'เมือง', subdistrict: 'ต.ก', latitude: 14.5, longitude: 100.9, status: 'ok' };
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'res-')), 'landmap-results.json');
  fs.writeFileSync(file, JSON.stringify({ format: 'landmap-results', version: 1, records: [
    { ...common, parcelNo: '2002', areaTenths: 4000 },
    { ...common, parcelNo: '2003', areaTenths: 9000, boundary: ring(square) },
    { parcelNo: '2004', status: 'error', error: 'หมดเวลา', province: 'สระบุรี', district: 'เมือง' },
  ] }));
  await page.setInputFiles('#results-file', file);
  await page.locator('#results-summary', { hasText: '2' }).waitFor();
  assert.equal(await page.locator('#results-summary').innerText(), 'เพิ่ม 2 · ข้าม 0 · ไม่สำเร็จ 1');
  assert.ok((await page.locator('#results-lists').innerText()).includes('คำเตือนเนื้อที่'));
  assert.ok(await page.locator('#results-run').isEnabled());
  await reloaded(() => page.click('#results-run'));
  await page.locator('#collect[open]').waitFor();
  assert.equal(await page.locator('#collect-tabs .on').getAttribute('data-tab'), 'check', 'หลังเพิ่มให้เปิดแท็บตรวจเนื้อที่');
  assert.equal(await pins(), before + 2);
  assert.equal(await page.locator('path.boundary').count(), 1, 'วาดขอบเขตเฉพาะแปลงที่มีขอบเขต');
  const mismatch = await page.locator('#check-body > div').first().innerText();
  assert.ok(mismatch.includes('2003') && !mismatch.includes('2002'), mismatch);
  await page.click('#collect-tabs [data-tab=queue]');
  const states = await page.locator('#queue-list li').allInnerTexts();
  assert.ok(states.some((s) => s.startsWith('2002') && s.includes('เสร็จแล้ว')), states.join('|'));
  assert.ok(states.some((s) => s.startsWith('2003') && s.includes('เสร็จแล้ว')), states.join('|'));
  await page.click('#collect-close');
  // ใช้ไฟล์เดิมซ้ำ ต้องไม่เพิ่มซ้ำ
  await page.click('#project-manage');
  await page.click('#project-collect');
  await page.click('#collect-tabs [data-tab=results]');
  await page.setInputFiles('#results-file', file);
  await page.locator('#results-summary', { hasText: 'ข้าม 2' }).waitFor();
  assert.ok(await page.locator('#results-run').isDisabled());

  // ----- กรอกเอง: ค่าไม่ถูกต้องไม่บันทึก ค่าถูกต้องเพิ่มแปลง -----
  await page.click('#collect-tabs [data-tab=manual]');
  assert.equal(await page.locator('#manual-rai').innerText(), 'ไร่');
  const fill = async (v) => {
    for (const [name, value] of Object.entries(v)) await page.fill(`#manual-form [name=${name}]`, value);
  };
  await fill({ parcelNo: '3003', lat: '100.9', lon: '14.5', rai: '1', ngan: '0', wa: '0', boundary: '' });
  await page.click('#manual-form button[type=submit]');
  assert.ok((await page.locator('#collect-errors li').first().innerText()).includes('พิกัด'));
  assert.equal(await pins(), before + 2);
  await fill({ lat: '14.5', lon: '100.9', boundary: '14.5,100.9\n14.6,100.9' });
  await page.click('#manual-form button[type=submit]');
  assert.ok((await page.locator('#collect-errors li').first().innerText()).includes('3 จุด'));
  await fill({ boundary: '' });
  await reloaded(() => page.click('#manual-form button[type=submit]'));
  assert.equal(await pins(), before + 3);
  await page.click('#collect-close');
  assert.deepEqual(errors, [], errors.join('|'));
  console.log('ผ่าน: คิวค้นหา นำผลเข้า กรอกเอง ตรวจเนื้อที่ และข้อจำกัด');
};
