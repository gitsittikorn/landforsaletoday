'use strict';
// ลำดับการซ้อนทับ Layer Manager ซ่อน ล็อก และเมนูคลิกขวา (เรียกจาก e2e.js)
const assert = require('assert');

module.exports = async function testLayers({ page, ready, shot }) {
  const BASE = new URL(page.url()).origin;
  await page.route('**/api/translate', (route) => route.fulfill({ json: { zh: 'z', en: 'e' } }));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '/?preset=big');
  await ready();
  await page.click('#tools-toggle');
  const addText = async (x, y, text) => {
    await page.click('#tool-text');
    await page.mouse.click(x, y);
    await page.fill('#text-th', text);
    await page.click('#text-save');
    await page.waitForTimeout(300);
  };
  // กล่องข้อความสองกล่องและเส้นวัดหนึ่งเส้นซ้อนกัน
  await addText(700, 300, 'AAA');
  await addText(705, 305, 'BBB');
  await page.click('#tool-line');
  await page.mouse.click(660, 340);
  await page.waitForTimeout(350);
  await page.mouse.click(780, 340);
  await page.waitForTimeout(300);
  await page.click('#tool-layers');
  const names = () => page.locator('#layer-list .layer-name').allInnerTexts();
  assert.deepEqual(await names(), ['เส้นวัดระยะ', 'BBB', 'AAA'], 'ใหม่สุดอยู่หน้าสุด');
  const z = (text) => page.evaluate((t) => {
    const box = [...document.querySelectorAll('.tool-text div')].find((d) => d.textContent === t);
    return Number(box.closest('.leaflet-pane[data-layer]').style.zIndex);
  }, text);
  const coords = () => page.evaluate(() => JSON.parse(localStorage.getItem('landmap.drawings')).items.map((i) => JSON.stringify(i.at ?? i.points)));
  const before = await coords();
  assert.ok((await z('BBB')) > (await z('AAA')));

  // ปุ่มเลื่อนและลากวาง
  await page.locator('#layer-list .layer-row', { hasText: 'AAA' }).locator('.layer-up').click();
  assert.deepEqual(await names(), ['เส้นวัดระยะ', 'AAA', 'BBB']);
  assert.ok((await z('AAA')) > (await z('BBB')));
  await page.locator('#layer-list .layer-row', { hasText: 'AAA' }).dragTo(page.locator('#layer-list .layer-row', { hasText: 'เส้นวัดระยะ' }), { targetPosition: { x: 20, y: 2 } });
  assert.deepEqual(await names(), ['AAA', 'เส้นวัดระยะ', 'BBB']);

  // เมนูคลิกขวาบนวัตถุ: ส่งไปไว้หลังสุด
  await page.locator('.tool-text div', { hasText: 'AAA' }).click({ button: 'right', force: true });
  assert.ok(await page.locator('#layer-menu').isVisible());
  assert.deepEqual(await page.locator('#layer-menu button').allInnerTexts(), ['นำไปไว้หน้าสุด', 'เลื่อนไปด้านหน้าหนึ่งระดับ', 'เลื่อนไปด้านหลังหนึ่งระดับ', 'ส่งไปไว้หลังสุด']);
  await page.click('#layer-menu button:has-text("ส่งไปไว้หลังสุด")');
  assert.deepEqual(await names(), ['เส้นวัดระยะ', 'BBB', 'AAA']);
  assert.deepEqual(await coords(), before, 'การจัดลำดับไม่เปลี่ยนพิกัด');

  // ซ่อน ล็อก
  await page.locator('#layer-list .layer-row', { hasText: 'BBB' }).locator('.layer-eye').click();
  assert.equal(await page.locator('.tool-text div', { hasText: 'BBB' }).isVisible(), false);
  await page.locator('#layer-list .layer-row', { hasText: 'BBB' }).locator('.layer-eye').click();
  await page.locator('#layer-list .layer-row', { hasText: 'AAA' }).locator('.layer-lock').click();
  assert.equal(await page.locator('.tool-text div', { hasText: 'AAA' }).evaluate((n) => getComputedStyle(n.closest('.tool-text')).pointerEvents), 'none');
  // คลิกรายการ = เลือกวัตถุบนแผนที่
  await page.locator('#layer-list .layer-name', { hasText: 'BBB' }).click();
  assert.ok(await page.locator('.tool-text.selected').count(), 'ไม่ได้เลือกกล่อง BBB');

  await page.locator('#layer-list .layer-row', { hasText: 'BBB' }).locator('.layer-down').click(); // ให้ต่างจากลำดับตอนสร้าง
  assert.deepEqual(await names(), ['เส้นวัดระยะ', 'AAA', 'BBB']);
  // ลำดับ ซ่อน ล็อก คงอยู่หลังโหลดใหม่ ซูม และเปลี่ยนภาษา
  await page.goto(BASE + '/?preset=big');
  await ready();
  await page.click('#tools-toggle');
  await page.click('#tool-layers');
  assert.deepEqual(await names(), ['เส้นวัดระยะ', 'AAA', 'BBB']);
  assert.ok(await page.locator('#layer-list .layer-row.locked').count() === 1);
  await page.click('.leaflet-control-zoom-in');
  await page.waitForTimeout(500);
  await page.selectOption('#lang', 'en');
  assert.deepEqual(await names(), ['Distance line', 'e', 'e'], 'ชื่อในรายการตามภาษา (คำแปลจำลอง)');
  await page.selectOption('#lang', 'th');
  assert.deepEqual(await names(), ['เส้นวัดระยะ', 'AAA', 'BBB']);
  assert.ok((await z('AAA')) > (await z('BBB')), 'ลำดับคงเดิมหลังเปลี่ยนภาษา');
  await shot('layers');
  await page.evaluate(() => { localStorage.removeItem('landmap.drawings'); localStorage.removeItem('landmap.layers'); });
  await page.unroute('**/api/translate');
  await page.goto(BASE + '/');
  await ready();
  console.log('ผ่าน: ลำดับชั้นวัตถุ');
};
