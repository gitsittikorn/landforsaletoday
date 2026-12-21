'use strict';
// ลากจัดตำแหน่งป้ายและเส้นบอกระยะ (เรียกจาก e2e.js): ตัวเลขและจุดวัดจริงต้องไม่เปลี่ยน
const assert = require('assert');

module.exports = async function testMove({ page, ready, shot }) {
  const BASE = new URL(page.url()).origin;
  const drawings = () => page.evaluate(() => localStorage.getItem('landmap.drawings'));
  const offsets = () => page.evaluate(() => JSON.parse(localStorage.getItem('landmap.offsets') || '{"offsets":{}}').offsets);
  const center = async (locator) => {
    const b = await locator.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const dragFrom = async ([x, y], dx, dy) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  };
  const moved = async (locator, before, dx, dy, what) => {
    const after = await center(locator);
    assert.ok(Math.abs(after[0] - before[0] - dx) < 4 && Math.abs(after[1] - before[1] - dy) < 4, `${what}: เลื่อน ${after[0] - before[0]},${after[1] - before[1]}`);
  };
  /** จุดบนเส้นที่ไม่มีอย่างอื่นบังอยู่ */
  const onPath = (target, selector, index) => target.evaluate(([s, i]) => {
    const list = [...document.querySelectorAll(s)];
    for (const path of i === null ? list : [list[i]]) {
      const length = path.getTotalLength(), matrix = path.getScreenCTM();
      for (let f = 0.1; f < 0.95; f += 0.02) {
        const p = path.getPointAtLength(length * f).matrixTransform(matrix);
        if (document.elementFromPoint(p.x, p.y) === path) return [p.x, p.y];
      }
    }
    throw new Error('ไม่พบจุดว่างบนเส้น ' + s);
  }, [selector, index]);

  const open = async () => {
    await page.goto(BASE + '/?preset=small');
    await ready();
    await page.click('#measure summary');
    await page.check('#measure-all');
    await page.locator('body[data-measure=ready]').waitFor();
  };
  await open();
  assert.ok(await page.isDisabled('#measure-reset'));
  const text = () => page.locator('.measure-label span').allInnerTexts();
  const values = await text();
  const measured = await page.evaluate(() => JSON.stringify(window.landMeasure));
  const view = () => page.locator('.leaflet-map-pane').evaluate((n) => n.style.transform);
  const mapAt = await view();

  // ป้ายขนาดพื้นที่ลากแยกกันได้
  for (const kind of ['north', 'east', 'west', 'width', 'length']) {
    const label = page.locator(`.measure-label span[data-kind=${kind}]`);
    const before = await center(label);
    await dragFrom(before, 50, -30);
    await moved(label, before, 50, -30, 'ป้าย ' + kind);
  }
  // ลากเส้น: เส้นและป้ายไปด้วยกัน แผนที่ไม่เลื่อน และไม่เปิดข้อมูลแปลง
  assert.equal(await page.locator('path.measure-hit').count(), 6);
  for (const [kind, index] of [['north', 0], ['length', 0]]) {
    const label = page.locator(`.measure-label span[data-kind=${kind}]`);
    const before = await center(label);
    await dragFrom(await onPath(page, `.leaflet-pane[data-layer="measure:${kind}"] path.measure-hit`, index), -40, 60);
    await moved(label, before, -40, 60, 'เส้น ' + kind);
  }
  assert.equal(await view(), mapAt, 'ลากป้าย/เส้นแล้วแผนที่ต้องไม่เลื่อน');
  assert.equal(await page.locator('.leaflet-popup').count(), 0);
  assert.deepEqual(await text(), values);
  assert.equal(await page.evaluate(() => JSON.stringify(window.landMeasure)), measured);
  await shot('move-land');

  // จำตำแหน่งหลังรีโหลด เปลี่ยนภาษา และซูม
  const saved = await offsets();
  assert.equal(Object.keys(saved).length, 7);
  const north = page.locator('.measure-label span[data-kind=north]');
  const placed = await center(north);
  await open();
  assert.deepEqual(await offsets(), saved);
  await moved(north, placed, 0, 0, 'หลังรีโหลด');
  await page.selectOption('#lang', 'en');
  await page.locator('body[data-measure=ready]').waitFor();
  await moved(north, placed, 0, 0, 'หลังเปลี่ยนภาษา');
  await page.selectOption('#lang', 'th');
  await page.click('.leaflet-control-zoom-in');
  await page.waitForTimeout(600);
  await page.click('.leaflet-control-zoom-out');
  await page.waitForTimeout(600);
  await moved(north, placed, 0, 0, 'หลังซูม');
  await page.click('#measure-reset');
  await page.locator('body[data-measure=ready]').waitFor();
  assert.deepEqual(await offsets(), {});
  await page.uncheck('#measure-all');

  // เส้นที่วาดเอง: ป้ายช่วง ป้ายรวม และตัวเส้น
  const tap = async (points) => {
    for (const [x, y] of points) {
      await page.mouse.click(x, y);
      await page.waitForTimeout(350);
    }
  };
  await page.click('#tools-toggle');
  await page.click('#tool-polyline');
  await tap([[550, 250], [800, 450], [1050, 300]]);
  await page.click('#draw-finish');
  await page.click('#tool-line');
  await tap([[550, 650], [900, 700]]);
  const real = await drawings();
  const numbers = () => page.locator('.tool-label span').allInnerTexts();
  const shown = await numbers();
  for (const [label, name] of [
    [page.locator('.tool-label.segment span').first(), 'ป้ายช่วง'],
    [page.locator('.tool-label.total span'), 'ป้ายรวม'],
    [page.locator('.tool-label.segment span').nth(2), 'ป้ายเส้นตรง'],
  ]) {
    const before = await center(label);
    await dragFrom(before, 40, 45);
    await moved(label, before, 40, 45, name);
  }
  assert.equal(await drawings(), real, 'จุดวัดจริงไม่เปลี่ยน');
  assert.deepEqual(await numbers(), shown);
  // ลากตัวเส้น (หลายมุม และเส้นตรง)
  for (const [index, segment] of [[0, 1], [1, 2]]) {
    const label = page.locator('.tool-label.segment span').nth(segment);
    const before = await center(label);
    await dragFrom(await onPath(page, 'path.tool-hit', index), 0, -70);
    await moved(label, before, 0, -70, 'ตัวเส้น ' + index);
  }
  assert.equal(await drawings(), real);
  assert.deepEqual(await numbers(), shown);
  assert.equal(await page.locator('.leaflet-popup').count(), 0);
  // ปิดเครื่องมือ: ตำแหน่งคงอยู่ และรายการที่วาดไม่รับคลิก (คลิกข้อมูลแปลงได้ตามเดิม)
  const where = await center(page.locator('.tool-label.total span'));
  await page.click('#tools-toggle');
  await moved(page.locator('.tool-label.total span'), where, 0, 0, 'ปิดเครื่องมือ');
  assert.equal(await page.locator('path.tool-hit, .tool-label.leaflet-interactive').count(), 0);
  await page.click('#tools-toggle');
  await page.click('#tool-select');
  await page.mouse.click(...(await onPath(page, 'path.tool-hit', 1)));
  await shot('move-drawn');
  // แก้จุดวัดจริง: ระยะคำนวณใหม่ ส่วนตำแหน่งที่จัดไว้คงอยู่
  const placedOffsets = Object.keys(await offsets()).length;
  await dragFrom(await center(page.locator('.tool-handle.vertex').first()), -60, 20);
  assert.notEqual(await drawings(), real);
  assert.notDeepEqual(await numbers(), shown);
  assert.equal(Object.keys(await offsets()).length, placedOffsets);
  await page.click('#tool-reset');
  assert.deepEqual(await offsets(), {});
  assert.ok(await page.isDisabled('#tool-reset'));
  assert.equal(await page.locator('.tool-label.segment').count(), 3, 'คืนตำแหน่งไม่ลบรายการ');

  // จอสัมผัส: ลากป้ายและเส้นด้วยนิ้ว
  const touch = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await touch.addCookies(await page.context().cookies());
  const phone = await touch.newPage();
  await phone.goto(BASE + '/?preset=small');
  await phone.locator('body[data-ready]').waitFor({ timeout: 30000 });
  await phone.tap('#measure summary');
  await phone.tap('#measure-all');
  await phone.locator('body[data-measure=ready]').waitFor();
  await phone.tap('#toggle'); // ย่อแผงให้เห็นแผนที่
  await phone.tap('.leaflet-control-zoom-out');
  await phone.waitForTimeout(600);
  const cdp = await touch.newCDPSession(phone);
  const swipe = async ([x, y], dx, dy) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await phone.waitForTimeout(300);
  };
  const spot = async (locator) => {
    const b = await locator.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const label = phone.locator('.measure-label span[data-kind=east]');
  const before = await spot(label);
  await swipe(before, -30, 80);
  const after = await spot(label);
  assert.ok(Math.abs(after[1] - before[1] - 80) < 6, `ลากป้ายด้วยนิ้ว ${after[1] - before[1]}`);
  const count = () => phone.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('landmap.offsets')).offsets).length);
  const had = await count();
  await swipe(await onPath(phone, 'path.measure-hit', null), 0, 50);
  assert.equal(await count(), had + 1, 'ลากเส้นด้วยนิ้ว');
  await phone.screenshot({ path: 'output/e2e/move-mobile.png' });
  await touch.close();

  await page.evaluate(() => ['landmap.drawings', 'landmap.offsets'].forEach((k) => localStorage.removeItem(k)));
  await page.goto(BASE + '/');
  await ready();
  console.log('ผ่าน: ลากจัดตำแหน่งป้ายและเส้นบอกระยะ');
};
