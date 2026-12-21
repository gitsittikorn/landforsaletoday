'use strict';
// แก้ไขกลุ่ม แปลง มุมมองด่วน และทางเชื่อม แล้วคืนค่าเดิม (เรียกจาก e2e.js ด้วยหน้าที่ Login แล้ว)
const assert = require('assert');
const testCollect = require('./e2e-collect');

module.exports = async function testEditor({ page, ready, shot }) {
  const BASE = new URL(page.url()).origin;
  await page.goto(BASE + '/?preset=all');
  await ready();
  const snapshot = async () => ({
    total: await page.locator('#total strong').innerText(),
    groups: await page.locator('#groups label').allInnerTexts(),
    presets: await page.locator('#presets button').allInnerTexts(),
    legend: await page.locator('#legend li').allInnerTexts(),
    fills: await page.locator('img.fill').count(),
  });
  const original = await snapshot();
  const openEditor = async () => {
    await page.click('#project-manage');
    await page.click('#project-edit');
  };
  const reloaded = async (action) => {
    await Promise.all([page.waitForEvent('load'), action()]);
    await ready();
  };

  // ยกเลิกต้องไม่เปลี่ยนอะไร
  await openEditor();
  await page.click('#group-add');
  await page.click('#editor-cancel');
  assert.deepEqual(await snapshot(), original);

  await openEditor();
  await page.click('#group-add');
  const added = page.locator('#editor-groups li').last();
  await added.locator('input.group-name').fill('จอง <i>x</i>');
  await added.locator('select').selectOption('reserved');
  await added.locator('.editor-color input[type=checkbox]').check();
  await added.locator('input[type=color]').fill('#ff0000');
  await added.locator('input.group-price').fill('1000000');
  await page.locator('#editor-parcels select').first().selectOption('G1');
  await page.locator('#editor-parcels input.part-sale').first().fill('400');
  await page.fill('#preset-name', 'มุมมองของฉัน');
  await page.click('#preset-add');
  await shot('editor');

  // วาดทางเชื่อมใหม่บนแผนที่
  await page.click('#access-draw');
  assert.ok(await page.locator('#ring-done').isDisabled());
  for (const [x, y] of [[700, 300], [800, 300], [800, 400]]) await page.mouse.click(x, y);
  await page.click('#ring-done');
  assert.ok(Number(await page.inputValue('#access-area')) > 0);
  assert.equal(await page.locator('.leaflet-popup').count(), 0, 'ระหว่างวาดไม่เปิดข้อมูลแปลง');
  await page.fill('#access-area', '123');
  await reloaded(() => page.click('#editor-save'));

  await page.goto(BASE + '/?preset=all');
  await ready();
  const edited = await snapshot();
  assert.equal(edited.groups.length, original.groups.length + 1);
  assert.match(edited.groups.at(-1), /จอง <i>x<\/i>[\s\S]*จองแล้ว/);
  assert.ok(edited.presets.includes('มุมมองของฉัน'));
  assert.equal(edited.total, original.total, 'ย้ายกลุ่มไม่ทำให้พื้นที่รวมเปลี่ยน');
  assert.equal(edited.fills, original.fills);
  assert.ok(edited.legend.some((text) => text.includes('จองแล้ว')));
  // ภาพสีของแปลงที่ย้ายถูกระบายใหม่เป็นสีแดง
  const reds = await page.locator('img.fill').evaluateAll((list) => list.filter((img) => {
    const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]) return d[i] > 250 && d[i + 1] < 5 && d[i + 2] < 5;
    return false;
  }).length);
  assert.ok(reds >= 1, 'ไม่พบแปลงสีแดง');
  // โฉนดแรกขายบางส่วน 400 วา² = 1 ไร่ ราคาไร่ละหนึ่งล้าน สถานะจอง
  assert.match(await page.locator('#total .sum-reserved').innerText(), /1 ไร่ 0 งาน 0 ตารางวา[\s\S]*1,000,000 บาท/);
  assert.ok(await page.locator('#total .sum-sale').isVisible());
  assert.ok(edited.legend.some((text) => text.includes('ไร่ละ 1,000,000 บาท')));
  await page.click('#presets button:has-text("มุมมองของฉัน")');
  await page.check('#access');
  assert.match(await page.locator('#access-note').innerText(), /1 งาน 23 ตารางวา/);
  await page.selectOption('#lang', 'en');
  assert.match(await page.locator('#groups label').last().innerText(), /Reserved/);
  await page.selectOption('#lang', 'th');
  await shot('edited');

  // เผยแพร่: เลือกกลุ่ม ราคาไม่ถูกส่ง และย้อนได้
  await page.goto(BASE + '/?preset=all');
  await ready();
  const openPublish = async () => {
    await page.click('#project-manage');
    await page.click('#project-publish');
    await page.locator('#publish[open]').waitFor();
  };
  const publicData = () => page.evaluate(async () => (await fetch('/api/publish')).json());
  const publishOnly = async (ids) => {
    for (const box of await page.locator('#publish-groups input').all()) await box.setChecked(ids.includes(await box.inputValue()));
    await page.click('#publish-run');
    await page.locator('#publish-status', { hasText: 'เผยแพร่แล้ว' }).waitFor();
  };
  await openPublish();
  await publishOnly(['A']);
  await page.click('#publish-close');
  await openPublish();
  await publishOnly(['A', 'B']);
  assert.deepEqual((await publicData()).groups, ['A', 'B']);
  await page.click('#publish-undo');
  await page.locator('#publish-status', { hasText: 'ย้อนแล้ว' }).waitFor();
  assert.deepEqual((await publicData()).groups, ['A']);
  await page.click('#publish-close');

  // นำเข้า CSV: ไฟล์ที่มีข้อผิดพลาดต้องไม่ถูกนำเข้า ไฟล์ที่ถูกต้องเปลี่ยนราคาแปลง
  await openEditor();
  const deed = await page.locator('#editor-parcels [data-parcel]').first().getAttribute('data-parcel');
  await page.click('#editor-cancel');
  const chooseCsv = async (text) => {
    await page.click('#project-manage');
    await page.setInputFiles('#project-sheet-file', { name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
    await page.locator('#import[open]').waitFor();
  };
  await chooseCsv('เลขโฉนด,กลุ่ม,ราคาต่อไร่\n' + deed + ',ZZZ,abc\n99999999,,5\n');
  assert.ok(await page.locator('#import-run').isDisabled());
  const messages = await page.locator('#import-errors li').allInnerTexts();
  assert.equal(messages.length, 3, messages.join('|'));
  assert.ok(messages.some((m) => m.includes('แปลง แถว 3') && m.includes('99999999')));
  await page.click('#import-close');
  await chooseCsv('เลขโฉนด,ราคาต่อไร่\n' + deed + ',777000\n');
  assert.ok(await page.locator('#import-run').isEnabled());
  await reloaded(() => page.click('#import-run'));
  await page.goto(BASE + '/?preset=all');
  await ready();
  assert.ok((await snapshot()).legend.some((text) => text.includes('777,000')), 'ราคาจากไฟล์ต้องแสดงในคำอธิบายสี');

  await testCollect({ page, ready, shot });

  // คืนค่าข้อมูลเดิม
  await openEditor();
  await reloaded(() => page.click('#editor-reset'));
  await page.goto(BASE + '/?preset=all');
  await ready();
  assert.deepEqual(await snapshot(), original, 'คืนค่าแล้วต้องเหมือนเดิม');
  console.log('ผ่าน: แก้ไขกลุ่ม ราคา มุมมองด่วน ทางเชื่อม และการเผยแพร่');
};
