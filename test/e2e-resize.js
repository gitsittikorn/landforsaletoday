'use strict';
// ปรับขนาดกล่องข้อความ (เรียกจาก e2e.js)
const assert = require('assert');

module.exports = async function testResize({ page, ready, shot }) {
  const BASE = new URL(page.url()).origin;
  const note = async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('landmap.drawings')).items))[0];
  const box = page.locator('.tool-text div');
  const rect = () => box.boundingBox();
  const view = () => page.locator('.leaflet-map-pane').evaluate((n) => n.style.transform);
  const fits = () => box.evaluate((n) => n.scrollWidth <= n.clientWidth + 16 && (() => {
    const range = document.createRange();
    range.selectNodeContents(n.firstChild);
    const text = range.getBoundingClientRect(), outer = n.getBoundingClientRect();
    return text.left >= outer.left - 1 && text.right <= outer.right + 1 && text.top >= outer.top - 1 && text.bottom <= outer.bottom + 1;
  })());
  const grab = async (name, dx, dy) => {
    const b = await page.locator('.resize.' + name).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(250);
  };
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 2, `${what}: ${a} ควรเป็น ${b}`);

  await page.goto(BASE + '/?preset=big');
  await ready();
  await page.click('#tools-toggle');
  await page.click('#tool-text');
  await page.mouse.click(800, 400);
  await page.fill('#text-th', 'ทางเข้าหลักติดถนนสาธารณะ ห่างสนามบิน 20 นาที');
  await page.fill('#text-en', 'Main entrance next to the public road, 20 minutes from the airport, ready for development');
  await page.fill('#text-zh', '主入口紧邻公路');
  await page.click('#text-save');
  assert.equal(await page.locator('.resize').count(), 8);
  assert.equal((await note()).w, undefined, 'เริ่มแบบอัตโนมัติ');
  const mapAt = await view();
  const font = await box.evaluate((n) => getComputedStyle(n).fontSize);

  // ลากขอบขวา: กว้างขึ้น ขอบซ้ายอยู่กับที่ และความสูงยังอัตโนมัติ
  let before = await rect();
  await grab('e', -80, 0);
  let after = await rect();
  near(after.width, before.width - 80, 'กว้าง');
  near(after.x, before.x, 'ขอบซ้าย');
  near(after.y, before.y, 'ขอบบน');
  assert.ok(after.height > before.height, 'ตัดบรรทัดเพิ่ม');
  assert.ok((await note()).w && !(await note()).h);
  // ลากมุม: ปรับสองด้านพร้อมกัน มุมตรงข้ามอยู่กับที่
  before = after;
  await grab('se', 90, 60);
  after = await rect();
  near(after.width, before.width + 90, 'กว้างจากมุม');
  near(after.x, before.x, 'มุม x');
  near(after.y, before.y, 'มุม y');
  assert.ok(after.height > before.height - 2);
  before = after;
  await grab('nw', -30, -40);
  after = await rect();
  near(after.x + after.width, before.x + before.width, 'มุมตรงข้าม x');
  near(after.y + after.height, before.y + before.height, 'มุมตรงข้าม y');
  for (const [name, dx, dy] of [['n', 0, -20], ['s', 0, 20], ['w', -20, 0], ['ne', 10, -10], ['sw', -10, 10]]) await grab(name, dx, dy);
  // ย่อความสูงต่ำกว่าเนื้อความไม่ได้
  await grab('s', 0, -500);
  assert.ok(await fits(), 'ข้อความไม่ล้น');
  assert.equal(await box.evaluate((n) => getComputedStyle(n).fontSize), font);
  assert.equal(await view(), mapAt, 'ปรับขนาดแล้วแผนที่ไม่เลื่อน');
  assert.ok(!(await page.locator('#text-editor').isVisible()), 'ปรับขนาดไม่เปิดหน้าต่างแก้ไข');

  // แคบมาก แล้วสลับภาษา: ข้อความยังอยู่ในกล่อง
  await grab('e', -400, 0);
  for (const code of ['en', 'zh', 'th']) {
    await page.selectOption('#lang', code);
    assert.ok(await fits(), 'ล้นกล่อง ' + code);
  }
  // Undo / Redo และจำค่า
  const sized = await note();
  await page.click('#tool-undo');
  assert.notDeepEqual(await note(), sized);
  await page.click('#tool-redo');
  assert.deepEqual(await note(), sized);
  await shot('resize-desktop');
  const shown = await rect();
  await page.click('.leaflet-control-zoom-in');
  await page.waitForTimeout(600);
  near((await rect()).width, shown.width, 'ขนาดคงที่เมื่อซูม');
  await page.goto(BASE + '/?preset=big');
  await ready();
  near((await rect()).width, shown.width, 'จำความกว้าง');
  near((await rect()).height, shown.height, 'จำความสูง');
  assert.equal(await page.locator('.resize').count(), 0, 'ไม่ได้เลือก: ไม่มีจุดปรับขนาด');
  // กลับเป็นอัตโนมัติ
  await page.click('#tools-toggle');
  await page.click('#tool-select');
  await box.click();
  assert.equal(await page.locator('.resize').count(), 8);
  await page.click('#edit-text');
  assert.equal(await page.inputValue('#text-sizing'), 'manual');
  await page.selectOption('#text-sizing', 'auto');
  await page.click('#text-save');
  assert.ok((await note()).w === undefined && (await note()).h === undefined);
  await page.mouse.click(1150, 750);
  assert.equal(await page.locator('.resize').count(), 0);

  // จอสัมผัส
  const touch = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await touch.addCookies(await page.context().cookies());
  const phone = await touch.newPage();
  await phone.goto(BASE + '/?preset=big');
  await phone.locator('body[data-ready]').waitFor({ timeout: 30000 });
  await phone.tap('#toggle');
  await phone.tap('#tools-toggle');
  await phone.tap('#tool-text');
  await phone.touchscreen.tap(160, 450);
  await phone.fill('#text-th', 'ทางเข้าหลัก');
  await phone.fill('#text-zh', '主入口');
  await phone.fill('#text-en', 'Main entrance');
  await phone.tap('#text-save');
  const small = await phone.locator('.tool-text div').boundingBox();
  const grip = await phone.locator('.resize.se').boundingBox();
  const cdp = await touch.newCDPSession(phone);
  const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + i * 8, y: y + i * 6 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await phone.waitForTimeout(300);
  const big = await phone.locator('.tool-text div').boundingBox();
  near(big.width, small.width + 64, 'ปรับด้วยนิ้ว กว้าง');
  near(big.height, small.height + 48, 'ปรับด้วยนิ้ว สูง');
  await phone.screenshot({ path: 'output/e2e/resize-mobile.png' });
  await touch.close();

  await page.evaluate(() => localStorage.removeItem('landmap.drawings'));
  await page.goto(BASE + '/');
  await ready();
  console.log('ผ่าน: ปรับขนาดกล่องข้อความ');
};
