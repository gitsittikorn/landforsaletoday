'use strict';
// Bottom Sheet บนมือถือ (เรียกจาก e2e.js) ใช้การแตะและปัดจริงผ่าน CDP
const assert = require('assert');

module.exports = async function testSheet({ page }) {
  const BASE = new URL(page.url()).origin;
  const context = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await context.addCookies(await page.context().cookies());
  const phone = await context.newPage();
  await phone.goto(BASE + '/?preset=big');
  await phone.locator('body[data-ready]').waitFor({ timeout: 30000 });
  const cdp = await context.newCDPSession(phone);
  const panel = phone.locator('#panel');
  const settle = () => phone.waitForTimeout(450);
  const height = async () => Math.round((await panel.boundingBox()).height);
  const level = () => panel.getAttribute('data-level');
  const swipe = async (selector, dy) => {
    const box = await phone.locator(selector).boundingBox();
    const x = box.x + Math.min(60, box.width / 2), y = box.y + box.height / 2;
    const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === null ? [] : [{ x, y: at }] });
    await touch('touchStart', y);
    for (let i = 1; i <= 8; i++) await touch('touchMove', y + (dy * i) / 8);
    await touch('touchEnd', null);
    await settle();
  };
  const zoom = () => phone.evaluate(() => document.querySelector('.leaflet-proxy').style.transform);

  await settle();
  assert.equal(await level(), 'expanded');
  assert.equal(await height(), Math.round(844 * 0.6));
  const map = await zoom();

  // แตะที่จับวนสามระดับ
  await phone.tap('#sheet-handle');
  await settle();
  assert.equal(await level(), 'full');
  assert.equal(await height(), 844);
  await phone.screenshot({ path: 'output/e2e/sheet-full.png' });
  await phone.tap('#sheet-handle');
  await settle();
  assert.equal(await level(), 'compact');
  assert.ok(await height() < 260 && await phone.locator('#total strong').isVisible(), 'ย่อแล้วเห็นสรุป');
  assert.ok(await phone.locator('#presets').isHidden());
  await phone.screenshot({ path: 'output/e2e/sheet-compact.png' });

  // ปัดขึ้นทีละระดับ และปัดลงกลับ (ตอนย่อ ปัดที่ยอดรวมได้)
  await swipe('#total', -120);
  assert.equal(await level(), 'expanded');
  await swipe('#sheet-handle', -150);
  assert.equal(await level(), 'full');
  // เลื่อนรายละเอียดแล้วแผงไม่ขยับ และทั้งแผงเลื่อนเป็นผืนเดียว
  await swipe('#groups', -200);
  assert.equal(await level(), 'full');
  assert.ok(await panel.evaluate((p) => p.scrollTop) > 0, 'เลื่อนรายละเอียดได้');
  assert.equal(await phone.locator('#content').evaluate((c) => c.scrollHeight - c.clientHeight), 0, 'ไม่มีกรอบเลื่อนซ้อน');
  assert.ok((await phone.locator('#sheet-handle').boundingBox()).y >= 0, 'ที่จับอยู่กับที่');
  await swipe('#panel header h1', 150);
  assert.equal(await level(), 'expanded');
  await swipe('#panel header h1', 150);
  assert.equal(await level(), 'compact');
  assert.equal(await zoom(), map, 'ลากแผงไม่เลื่อนหรือซูมแผนที่');

  // ปุ่มซ่อน/แสดงเดิม และเปิดเครื่องมือแล้วแผงย่อให้
  await phone.waitForTimeout(1500); // รอแรงเลื่อนจากการปัดหมด ไม่เช่นนั้นการแตะจะแค่หยุดการเลื่อน
  await phone.tap('#toggle');
  await settle();
  assert.equal(await level(), 'expanded');
  await phone.tap('#tools-toggle');
  await settle();
  assert.equal(await level(), 'compact');

  // จอกว้าง: ไม่มี Bottom Sheet
  await phone.setViewportSize({ width: 1100, height: 800 });
  await settle();
  assert.equal(await level(), null);
  assert.ok(await phone.locator('#sheet-handle').isHidden());
  assert.equal(await panel.evaluate((p) => p.style.height), '');
  await context.close();
  console.log('ผ่าน: Bottom Sheet บนมือถือ');
};
