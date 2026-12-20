'use strict';
// เครื่องมือบนแผนที่ (เรียกจาก e2e.js) คำแปลใช้คำตอบจำลอง ไม่เรียก Workers AI จริง
const assert = require('assert');
const { distance, total, formatMeters } = require('../web/draw');

module.exports = async function testTools({ page, ready, shot }) {
  const BASE = new URL(page.url()).origin;
  let calls = 0, fail = false;
  await page.route('**/api/translate', (route) => {
    calls++;
    const { text } = route.request().postDataJSON();
    return fail ? route.fulfill({ status: 502, body: '{"error":"translate"}' })
      : route.fulfill({ json: { zh: '中:' + text, en: 'EN:' + text } });
  });
  page.on('dialog', (d) => d.accept());
  const open = async (query = '/?preset=big') => {
    await page.goto(BASE + query);
    await ready();
    await page.click('#tools-toggle');
  };
  const items = () => page.evaluate(() => JSON.parse(localStorage.getItem('landmap.drawings') || '{"items":[]}').items);
  const click = async (x, y) => {
    await page.mouse.click(x, y);
    await page.waitForTimeout(350); // ไม่ให้นับเป็นดับเบิลคลิก
  };
  const texts = (selector) => page.locator(selector).allInnerTexts();
  const drag = async (locator, dx, dy) => {
    const b = await locator.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  };

  await open();
  const zoom = () => page.evaluate(() => document.querySelector('.leaflet-proxy').style.transform);
  const before = await page.locator('#total').innerText();
  const fills = await page.locator('img.fill').evaluateAll((l) => l.map((i) => i.src.length));

  // เส้นตรง: ระยะมาจากพิกัด ลากปลายแล้วคำนวณใหม่
  await page.click('#tool-line');
  await click(600, 300);
  await click(900, 500);
  let [line] = await items();
  assert.equal(line.type, 'line');
  const shown = async () => (await texts('.tool-label.segment span'))[0];
  assert.equal(await shown(), formatMeters(distance(...line.points)) + ' ม.');
  assert.equal(await page.locator('.tool-handle.vertex').count(), 2);
  assert.equal(await page.locator('.leaflet-popup').count(), 0, 'วาดแล้วไม่เปิดข้อมูลแปลง');
  for (const i of [0, 1]) {
    const old = await shown();
    await drag(page.locator('.tool-handle.vertex').nth(i), 40, -30);
    [line] = await items();
    assert.notEqual(await shown(), old);
    assert.equal(await shown(), formatMeters(distance(...line.points)) + ' ม.');
  }
  // ระยะไม่ขึ้นกับการซูม
  const meters = await shown();
  await page.click('.leaflet-control-zoom-in');
  await page.waitForTimeout(600);
  assert.equal(await shown(), meters);
  await page.click('.leaflet-control-zoom-out');
  await page.waitForTimeout(600);
  assert.ok(await zoom() !== undefined);

  // หลายมุม: Undo จุดล่าสุด เสร็จสิ้น ลาก เพิ่ม และลบจุด
  await page.click('#tool-polyline');
  for (const [x, y] of [[500, 650], [650, 700], [800, 640], [950, 720]]) await click(x, y);
  assert.equal(await page.locator('.tool-label.segment').count(), 1 + 3);
  await page.click('#draw-undo-point');
  await page.keyboard.press('Control+z');
  await click(820, 650);
  await click(1000, 700);
  await click(1100, 620);
  await page.click('#draw-finish');
  const poly = async () => (await items()).find((i) => i.type === 'polyline');
  assert.equal((await poly()).points.length, 5);
  assert.equal((await texts('.tool-label.total span'))[0], `รวม ${formatMeters(total((await poly()).points))} ม.`);
  await drag(page.locator('.tool-handle.middle').first(), 0, 60);
  assert.equal((await poly()).points.length, 6, 'ลากจุดกลางช่วงเพิ่มจุด');
  await drag(page.locator('.tool-handle.vertex').first(), -30, 0);
  await page.locator('.tool-handle.vertex').nth(2).click();
  await page.click('#edit-point-delete');
  assert.equal((await poly()).points.length, 5);
  await page.click('#tool-undo');
  assert.equal((await poly()).points.length, 6);
  await page.click('#tool-redo');
  assert.equal((await poly()).points.length, 5);
  // ดับเบิลคลิกจบเส้นได้ และไม่ซูม
  await page.click('#tool-polyline');
  await click(1050, 300);
  await click(1100, 420);
  await page.mouse.dblclick(1180, 350);
  await page.waitForTimeout(400);
  assert.equal((await items()).length, 3);
  assert.equal((await items())[2].points.length, 3);

  // กล่องข้อความ: แปลอัตโนมัติ สลับภาษา แก้คำแปล และแคช
  await page.click('#tool-text');
  await click(760, 200);
  await page.fill('#text-th', 'ทางเข้าหลัก\nติดถนน');
  await page.fill('#text-size', '20');
  await page.fill('#text-color', '#ffffff');
  await page.fill('#text-bg', '#1f4d3a');
  await page.fill('#text-opacity', '80');
  await page.click('#text-save');
  const note = async () => (await items()).find((i) => i.type === 'text');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('landmap.drawings')).items.some((i) => i.text?.en));
  assert.equal(calls, 1);
  const box = page.locator('.tool-text div');
  assert.equal(await box.innerText(), 'ทางเข้าหลัก\nติดถนน');
  assert.deepEqual(await box.evaluate((n) => [n.style.fontSize, n.style.color, n.style.background]), ['20px', 'rgb(255, 255, 255)', 'rgba(31, 77, 58, 0.8)']);
  await page.selectOption('#lang', 'en');
  assert.equal(await box.innerText(), 'EN:ทางเข้าหลัก\nติดถนน');
  assert.equal((await texts('.tool-label.total span'))[0], `Total ${formatMeters(total((await poly()).points))} m`);
  await page.selectOption('#lang', 'zh');
  assert.equal(await box.innerText(), '中:ทางเข้าหลัก\nติดถนน');
  assert.ok(!/[\u0E00-\u0E7F]/.test(await page.locator('#tools-bar').innerText()));
  await page.selectOption('#lang', 'th');
  const at = (await note()).at;
  await drag(box, 60, 40);
  assert.notDeepEqual((await note()).at, at);
  // แก้คำแปลเอง แล้วเปลี่ยนต้นฉบับ: คำที่แก้เองคงไว้ คำแปลอัตโนมัติแปลใหม่
  await page.click('#edit-text');
  await page.fill('#text-en', 'My own words');
  await page.click('#text-save');
  await page.click('#edit-text');
  await page.fill('#text-th', 'ที่จอดรถ');
  await page.click('#text-save');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('landmap.drawings')).items.some((i) => i.text?.zh === '中:ที่จอดรถ'));
  assert.equal((await note()).text.en, 'My own words');
  assert.equal(calls, 2);
  // ข้อความเดิมซ้ำใช้แคช
  await page.click('#tool-text');
  await click(560, 200);
  await page.fill('#text-th', 'ที่จอดรถ');
  await page.click('#text-save');
  await page.waitForTimeout(300);
  assert.equal(calls, 2, 'ใช้แคช');
  // ปุ่มแปลในหน้าต่าง: เห็นผลทันที สถานะล้าสมัย บันทึกแล้วกล่องอัปเดต
  const stale = page.locator('#text-stale');
  await page.click('#tool-text');
  await click(760, 330);
  await page.locator('#text-editor[open]').waitFor();
  assert.ok(await page.locator('#text-translate').isDisabled(), 'ยังไม่มีต้นฉบับ');
  await page.fill('#text-th', 'ขายด่วน');
  await page.click('#text-translate');
  await page.waitForFunction(() => document.querySelector('#text-en').value === 'EN:ขายด่วน');
  assert.equal(await page.inputValue('#text-zh'), '中:ขายด่วน');
  assert.equal(await stale.isVisible(), false);
  await page.fill('#text-th', 'ขายแล้ว');
  assert.ok(await stale.isVisible(), 'คำแปลยังไม่อัปเดต');
  await page.click('#text-translate');
  await page.waitForFunction(() => document.querySelector('#text-en').value === 'EN:ขายแล้ว');
  assert.equal(await stale.isVisible(), false);
  await page.fill('#text-th', 'ขาย 12ไร่3งาน22.4ตารางวา');
  await page.click('#text-translate');
  const annotated = 'ขาย 12ไร่3งาน22.4ตารางวา (20,489.6 ตร.ม.)';
  await page.waitForFunction((v) => document.querySelector('#text-en').value === 'EN:' + v, annotated);
  assert.equal(await page.inputValue('#text-th'), annotated);
  assert.equal(await stale.isVisible(), false);
  fail = true;
  await page.click('#text-translate');
  await page.waitForFunction(() => document.querySelector('#text-error').textContent);
  assert.ok(await page.locator('#text-translate').isEnabled(), 'ลองใหม่ได้');
  fail = false;
  await page.fill('#text-en', 'Sold');
  await page.click('#text-save');
  await page.selectOption('#lang', 'en');
  assert.ok((await texts('.tool-text div')).includes('Sold'));
  await page.selectOption('#lang', 'th');
  await page.click('#tool-undo');
  // แปลไม่สำเร็จ: แสดงต้นฉบับ
  fail = true;
  await page.click('#tool-text');
  await click(1000, 200);
  await page.fill('#text-th', '<b>ป้ายใหม่</b>');
  await page.click('#text-save');
  await page.locator('#tools-status[data-kind=translateFailed]').waitFor();
  await page.selectOption('#lang', 'en');
  assert.ok((await texts('.tool-text div')).includes('<b>ป้ายใหม่</b>'), 'แสดงต้นฉบับ และไม่ตีความเป็น HTML');
  await page.selectOption('#lang', 'th');
  fail = false;
  await shot('tools-desktop');

  // บันทึกข้าม reload, ข้อมูลแปลงเดิมไม่เปลี่ยน
  const saved = await items();
  assert.equal(saved.length, 6);
  await open();
  assert.deepEqual(await items(), saved);
  assert.equal(await page.locator('.tool-text').count(), 3);
  assert.equal(await page.locator('path.tool-line').count(), 3);
  assert.equal(await page.locator('#total').innerText(), before);
  assert.deepEqual(await page.locator('img.fill').evaluateAll((l) => l.map((i) => i.src.length)), fills);
  // ซ่อน/แสดง และจำค่า
  await page.click('#tool-visible');
  assert.equal(await page.locator('.tool-text, path.tool-line, .tool-label').count(), 0);
  await open();
  assert.equal(await page.locator('.tool-text, path.tool-line').count(), 0);
  await page.click('#tool-visible');
  assert.equal(await page.locator('.tool-text').count(), 3);
  // ลบเฉพาะชิ้น ลบทั้งหมด และ Undo
  await page.click('#tool-select');
  await page.locator('.tool-text div').first().click();
  await page.click('#tool-delete');
  assert.equal((await items()).length, 5);
  await page.locator('path.tool-hit').first().click({ force: true });
  await page.keyboard.press('Delete');
  assert.equal((await items()).length, 4);
  await page.click('#tool-clear');
  assert.equal((await items()).length, 0);
  await page.click('#tool-undo');
  assert.equal((await items()).length, 4);
  // ปิดเครื่องมือแล้วคลิกแปลงได้ตามเดิม
  await page.click('#tools-toggle');
  await page.locator('.num').first().click();
  await page.locator('.leaflet-popup-content').waitFor();

  // Tablet และ Mobile: แตะวาดได้ และเครื่องมือไม่ล้นจอ
  const context = page.context();
  for (const [name, viewport] of [['tools-tablet', { width: 834, height: 1112 }], ['tools-mobile', { width: 390, height: 844 }], ['tools-small', { width: 360, height: 640 }], ['tools-landscape', { width: 844, height: 390 }]]) {
    const touch = await context.browser().newContext({ viewport, hasTouch: true, isMobile: true });
    await touch.addCookies(await context.cookies());
    const phone = await touch.newPage();
    await phone.goto(BASE + '/?preset=big');
    await phone.locator('body[data-ready]').waitFor({ timeout: 30000 });
    await phone.tap('#tools-toggle');
    await phone.tap('#tool-polyline');
    const spots = { 'tools-tablet': [[450, 600], [600, 700], [500, 820]], 'tools-landscape': [[400, 90], [500, 180], [420, 280]] }[name] ?? [[40, 140], [110, 200], [50, 250]];
    for (const [x, y] of spots) {
      await phone.touchscreen.tap(x, y);
      await phone.waitForTimeout(400);
    }
    await phone.tap('#draw-finish');
    assert.equal(await phone.locator('.tool-label.segment').count(), 2, name);
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'ล้นแนวนอน');
    const [tools, panel] = [await phone.locator('#tools').boundingBox(), await phone.locator('#panel').boundingBox()];
    assert.ok(tools.x >= 0 && tools.x + tools.width <= viewport.width && tools.y + tools.height <= viewport.height, `${name}: เครื่องมือล้นจอ`);
    assert.ok(tools.y + tools.height <= panel.y || tools.x >= panel.x + panel.width, `${name}: เครื่องมือทับแผง (${Math.round(tools.y + tools.height)} > ${Math.round(panel.y)})`);
    await phone.screenshot({ path: `output/e2e/${name}.png` });
    await touch.close();
  }

  await page.evaluate(() => localStorage.removeItem('landmap.drawings'));
  await page.unroute('**/api/translate');
  await page.goto(BASE + '/');
  await ready();
  console.log('ผ่าน: เครื่องมือบนแผนที่');
};
