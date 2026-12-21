'use strict';
// ทดสอบจริง: Worker ในเครื่อง (wrangler dev) + Chrome  รันหลัง npm run build
//   npm run test:e2e
const { spawn, spawnSync } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');
const testTools = require('./e2e-tools');
const testMove = require('./e2e-move');
const testResize = require('./e2e-resize');
const testSheet = require('./e2e-sheet');
const testEditor = require('./e2e-editor');
const testLayers = require('./e2e-layers');

const ROOT = path.resolve(__dirname, '..');
const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const PASSWORD = crypto.randomBytes(12).toString('base64url'); // ใช้เฉพาะการทดสอบครั้งนี้
const WRANGLER = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const SHOTS = path.join(ROOT, 'output', 'e2e');
const STATE = path.join(ROOT, '.wrangler', 'e2e');

async function main() {
  const { hashPassword } = await import('../worker/password.js');
  const data = path.join(ROOT, 'dist', 'data', 'internal.json');
  const bundle = JSON.parse(fs.readFileSync(data, 'utf8'));
  fs.rmSync(STATE, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  const put = spawnSync(process.execPath, [WRANGLER, 'kv', 'key', 'put', 'data', '--path', data, '--binding', 'MAP_DATA', '--env', 'internal', '--local', '--persist-to', STATE], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(put.status, 0, put.stderr);

  const server = spawn(process.execPath, [WRANGLER, 'dev', '--local', '--env', 'internal', '--port', String(PORT), '--persist-to', STATE,
    '--var', `ADMIN_PASSWORD_HASH:${await hashPassword(PASSWORD)}`], { cwd: ROOT, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; ; i++) {
      if (await fetch(BASE + '/login').then((r) => r.ok, () => false)) break;
      assert.ok(i < 120, 'wrangler dev ไม่ตอบสนอง');
      await new Promise((r) => setTimeout(r, 500));
    }

    // เปิดตรง ๆ โดยไม่ Login
    const paths = ['/', '/index.html', '/app.js', '/i18n.js', '/measure.js', '/draw.js', '/tools.js', '/move.js', '/app.css', '/area.js', '/view.js', '/project.js', '/editor.js', '/publish.js', '/api/publish', '/api/projects', '/api/assets/x', '/vendor/leaflet.js', '/api/data', '/api/session', '/data.json', '/login.html'];
    for (const p of paths) {
      const r = await fetch(BASE + p, { redirect: 'manual' });
      const body = await r.text();
      assert.ok([303, 401].includes(r.status), `${p} ได้ ${r.status}`);
      assert.ok(!bundle.units.some((u) => body.includes(u.parcelNo)), `${p} มีข้อมูลแปลง`);
    }
    console.log(`ผ่าน: ${paths.length} URL เข้าไม่ได้ก่อน Login`);

    browser = await chromium.launch({ channel: 'chrome' });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/40[13]|429/.test(m.text()) && errors.push(m.text()));

    await page.goto(BASE + '/');
    assert.match(page.url(), /\/login\?next=/);
    await page.screenshot({ path: path.join(SHOTS, 'login.png') });
    await page.selectOption('#lang', 'en');
    assert.equal(await page.locator('h1').innerText(), 'Land Parcel Map');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'wrong-password');
    await page.click('button[type=submit]');
    await page.locator('.error', { hasText: 'Wrong username or password' }).waitFor();
    await page.screenshot({ path: path.join(SHOTS, 'login-en.png') });
    await page.selectOption('#lang', 'th');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'wrong-password');
    await page.click('button[type=submit]');
    assert.match(await page.locator('.error').innerText(), /ไม่ถูกต้อง/);
    await page.fill('#username', 'admin');
    await page.fill('#password', PASSWORD);
    await page.click('button[type=submit]');
    const ready = () => page.locator('body[data-ready]').waitFor({ timeout: 30000 });
    await ready();

    const [cookie] = await context.cookies();
    assert.ok(cookie.httpOnly && cookie.secure && cookie.sameSite === 'Lax');
    assert.ok(Math.abs(cookie.expires - Date.now() / 1000 - 14 * 86400) < 30);
    assert.equal(await page.evaluate(() => document.cookie), '');
    console.log('ผ่าน: Login และคุณสมบัติ cookie');

    const state = async () => ({
      markers: await page.locator('.num').count(),
      fills: await page.locator('img.fill').count(),
      legend: await page.locator('#legend li').count(),
      total: await page.locator('#total strong').innerText(),
    });
    const expected = (groups) => {
      const units = bundle.units.filter((u) => groups.includes(u.group));
      const tenths = units.reduce((s, u) => s + u.tenths, 0);
      const { describeArea } = require('../web/area');
      return { markers: units.length, fills: units.length, legend: units.length, total: describeArea(tenths) };
    };
    const shot = async (name) => {
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      await page.screenshot({ path: path.join(SHOTS, name + '.png') });
    };

    assert.deepEqual(await state(), expected(['A']));
    await shot('desktop-A');

    // หมายเลขบน marker, legend และ popup ต้องตรงกับหมายเลขของแปลง และไม่เปลี่ยนตามตัวกรอง
    const numbersOn = async () => ({
      markers: (await page.locator('.num span').allInnerTexts()).map(Number).sort((a, b) => a - b),
      legend: (await page.locator('#legend b').allInnerTexts()).map((t) => Number(t.split('.')[0])),
    });
    for (const groups of [['A'], ['B'], ['C'], ['A', 'B'], ['D'], ['A', 'B', 'D', 'C']]) {
      await page.goto(BASE + '/?groups=' + groups.join(','));
      await page.locator('body[data-ready]').waitFor();
      const want = bundle.units.filter((u) => groups.includes(u.group)).map((u) => u.order).sort((a, b) => a - b);
      assert.deepEqual(await numbersOn(), { markers: want, legend: want }, 'หมายเลข ' + groups);
    }
    await page.goto(BASE + '/?preset=sale');
    await page.locator('body[data-ready]').waitFor();
    assert.deepEqual((await numbersOn()).legend, [1, 2, 3, 4, 5, 13]);
    for (const u of bundle.units.filter((x) => x.offered && ['A', 'B'].includes(x.group))) {
      await page.locator(`.num[title="โฉนด ${u.parcelNo}"]`).first().click({ force: true });
      await page.locator('.leaflet-popup-content b', { hasText: `${u.order}. โฉนด ${u.parcelNo}` }).waitFor();
      await page.click('.leaflet-popup-close-button');
    }
    console.log('ผ่าน: หมายเลขแปลงคงที่');
    await page.goto(BASE + '/');
    await page.locator('body[data-ready]').waitFor();
    for (const [preset, groups] of [['small', ['B']], ['sale', ['A', 'B']], ['all', ['A', 'B', 'D', 'C']], ['big', ['A']]]) {
      await page.click(`[data-preset=${preset}]`);
      assert.deepEqual(await state(), expected(groups), preset);
      assert.equal(new URL(page.url()).searchParams.get('groups'), groups.join(','));
      if (preset === 'all') await shot('desktop-all');
    }
    await page.check('#groups input[value=C]');
    assert.deepEqual(await state(), expected(['A', 'C']));
    await page.uncheck('#groups input[value=A]');
    assert.deepEqual(await state(), expected(['C']));
    await page.uncheck('#groups input[value=C]');
    assert.deepEqual(await state(), expected([]));
    await page.check('#groups input[value=D]');
    assert.deepEqual(await state(), expected(['D']));
    await page.check('#groups input[value=A]');
    assert.deepEqual(await state(), expected(['A', 'D']));
    await shot('desktop-A-D');
    await page.uncheck('#groups input[value=A]');
    await page.uncheck('#groups input[value=D]');
    console.log('ผ่าน: preset, checkbox, legend, พื้นที่รวม, URL');

    // ทางเชื่อมแปลงเล็ก: เปิดปิดได้โดยยอดพื้นที่และรายการแปลงไม่เปลี่ยน
    await page.click('[data-preset=sale]');
    const before = await state();
    await page.check('#access');
    assert.deepEqual(await state(), before);
    assert.equal(await page.locator('path.access').count(), 1);
    assert.match(await page.locator('#access-note').innerText(), /ทางเชื่อมแปลงเล็ก .*ไม่รวมในพื้นที่ขาย/);
    assert.equal(new URL(page.url()).searchParams.get('access'), '1');
    await shot('access-sale');
    const box = await page.locator('path.access').boundingBox();
    // แถบอยู่แนวทแยง กึ่งกลางกรอบอาจอยู่นอกแถบ จึงหาจุดกึ่งกลางตามแนวตั้งภายใน path
    const at = await page.evaluate(() => {
      const path = document.querySelector('path.access'), matrix = path.getScreenCTM(), b = path.getBBox();
      const x = b.x + b.width / 2, ys = [];
      for (let y = b.y; y <= b.y + b.height; y++) if (path.isPointInFill(new DOMPoint(x, y))) ys.push(y);
      const p = new DOMPoint(x, ys[ys.length >> 1]).matrixTransform(matrix);
      return [p.x, p.y];
    });
    assert.ok(at[0] > box.x && at[1] > box.y);
    await page.mouse.click(...at);
    assert.match(await page.locator('.leaflet-popup-content').innerText(), /ทางเชื่อมแปลงเล็ก/);
    await page.click('[data-preset=big]');
    assert.ok(await page.isChecked('#access'), 'preset ต้องไม่ปิดทางเชื่อม');
    await page.check('#unified');
    await page.locator('body[data-unified=ready]').waitFor();
    assert.equal(await page.locator('path.access').count(), 1);
    await shot('access-unified');
    await page.uncheck('#unified');
    await page.uncheck('#access');
    assert.equal(await page.locator('path.access, #access-note').count(), 0);
    for (const [name, viewport] of [['access-tablet', { width: 834, height: 1112 }], ['access-mobile', { width: 390, height: 844 }]]) {
      await page.setViewportSize(viewport);
      await page.goto(BASE + '/?preset=sale&access=1');
      await ready();
      assert.equal(await page.locator('path.access').count(), 1);
      await shot(name);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE + '/');
    await ready();
    console.log('ผ่าน: ทางเชื่อมแปลงเล็ก');

    // ตั้งค่าการแสดงผล: ซ่อนแล้วยกเลิกการเลือก จำค่าหลังรีเฟรช และคืนค่าได้
    await page.goto(BASE + '/?preset=sale&access=1');
    await ready();
    const rows = () => page.locator('#panel input[type=checkbox]').evaluateAll((list) => {
      document.querySelector('#measure').open = true; // กลุ่มย่อ/ขยาย ไม่ใช่การซ่อนจากการตั้งค่า
      return list.map((b) => (b.id || b.value) + (b.checkVisibility() ? '' : ' (ซ่อน)'));
    });
    const allRows = await rows();
    await page.click('#settings-open');
    assert.equal(await page.locator('#settings-list li').count(), allRows.length);
    await shot('settings');
    for (const key of ['group:B', 'access', 'lines']) await page.uncheck(`#settings-list input[data-key="${key}"]`);
    await page.click('#settings-close');
    assert.deepEqual(await state(), expected(['A']));
    assert.equal(await page.locator('path.access, #access-note').count(), 0);
    assert.equal((await rows()).filter((r) => r.endsWith('(ซ่อน)')).length, 3);
    const presets = () => page.locator('#presets button').evaluateAll((list) => list.filter((b) => b.checkVisibility()).map((b) => b.dataset.preset));
    assert.deepEqual(await presets(), ['big']);
    assert.equal(await page.getAttribute('[data-preset=big]', 'aria-pressed'), 'true');
    await page.goto(BASE + '/?preset=sale&access=1');
    await ready();
    assert.deepEqual(await state(), expected(['A']), 'จำค่าหลังรีเฟรช');
    assert.ok(!(await page.isChecked('#access')) && !(await page.isChecked('#lines')));
    assert.deepEqual(await presets(), ['big'], 'จำค่าหลังรีเฟรช');
    await page.click('#settings-open');
    await page.click('#settings-all');
    assert.deepEqual(await presets(), ['big', 'small', 'sale', 'all']);
    // ซ่อนกลุ่มของมุมมองที่ใช้งานอยู่: มุมมองนั้นถูกยกเลิกและยอดรวมอัปเดตทันที
    await page.click('#settings-close');
    await page.click('[data-preset=sale]');
    await page.click('#settings-open');
    for (const [key, left, shownPresets] of [['group:A', ['B'], ['small']], ['group:B', [], []]]) {
      await page.uncheck(`#settings-list input[data-key="${key}"]`);
      assert.deepEqual(await state(), expected(left));
      assert.deepEqual(await presets(), shownPresets);
    }
    assert.ok(await page.locator('#presets').isHidden());
    await page.check('#settings-list input[data-key="group:A"]');
    assert.deepEqual(await presets(), ['big']);
    await page.check('#settings-list input[data-key="group:B"]');
    assert.deepEqual(await presets(), ['big', 'small', 'sale', 'all']);
    assert.deepEqual(await rows(), allRows, 'ตำแหน่งและลำดับเดิม');
    assert.ok(!(await page.isChecked('#groups input[value=B]')));
    await page.click('#settings-reset');
    await page.click('#settings-close');
    assert.deepEqual(await state(), expected(['A']));
    assert.ok(await page.isChecked('#lines'));
    for (const [name, viewport] of [['settings-tablet', { width: 834, height: 1112 }], ['settings-mobile', { width: 390, height: 844 }]]) {
      await page.setViewportSize(viewport);
      await page.click('#settings-open');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot(name);
      await page.click('#settings-close');
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    console.log('ผ่าน: ตั้งค่าการแสดงผล');

    // ขนาดพื้นที่: ย่อ/ขยาย เส้นและตัวเลข อัปเดตตามมุมมอง และซ่อนผ่านเมนูตั้งค่า
    await page.goto(BASE + '/?preset=big');
    await ready();
    assert.ok(await page.locator('#measure-north').isHidden(), 'เริ่มต้นย่อไว้');
    await page.click('#measure summary');
    const measured = async () => {
      await page.locator('body[data-measure=ready]').waitFor();
      return page.evaluate(() => window.landMeasure);
    };
    const labels = () => page.locator('.measure-label span').evaluateAll((list) => list.map((n) => n.dataset.kind).sort());
    await page.check('#measure-north');
    await measured();
    assert.deepEqual([...new Set(await labels())], ['north']);
    assert.ok(await page.evaluate(() => document.querySelector('#measure-all').indeterminate));
    await page.check('#measure-all');
    let results = await measured();
    assert.deepEqual([...new Set(await labels())], ['east', 'length', 'north', 'south', 'west', 'width']);
    for (const [preset, groups] of [['big', ['A']], ['small', ['B']], ['sale', ['A', 'B']], ['all', ['A', 'B', 'D', 'C']]]) {
      await page.click(`[data-preset=${preset}]`);
      results = await measured();
      const deed = bundle.units.filter((u) => groups.includes(u.group)).reduce((s, u) => s + u.tenths * 0.4, 0);
      const ratio = results.reduce((s, r) => s + r.area, 0) / deed;
      assert.ok(ratio > 0.95 && ratio < 1.1, `${preset}: Polygon ที่ใช้วัดเทียบโฉนด ${ratio.toFixed(3)}`);
      const round = (r) => `กว้าง ${Math.round(r.width.meters)} ยาว ${Math.round(r.length.meters)} น/ต/ออก/ตก ${['north', 'south', 'east', 'west'].map((s) => Math.round(r.sides[s].meters)).join('/')}`;
      console.log(`  วัด ${preset}: พื้นที่ ${Math.round(ratio * 100)}% ของโฉนด · ${results.map(round).join(' | ')}`);
      await shot('measure-' + preset);
    }
    await page.check('#unified');
    await page.locator('body[data-unified=ready]').waitFor();
    assert.ok((await measured()).length, 'วัดได้ในมุมมองผืนรวม');
    await shot('measure-unified');
    await page.uncheck('#unified');
    for (const key of ['group:A', 'group:B', 'group:D', 'group:C']) await page.uncheck(`#groups input[value=${key.slice(6)}]`);
    assert.equal(await page.locator('.measure-label').count(), 0, 'ไม่เลือกกลุ่ม ไม่มีเส้น');
    await page.click('[data-preset=big]');
    await page.click('#settings-open');
    await page.uncheck('#settings-list input[data-key="measure-all"]');
    assert.ok(await page.isChecked('#measure-north'), 'ซ่อนปุ่มแสดงทั้งหมดไม่ล้างระยะ');
    await page.uncheck('#settings-list input[data-key="measure-north"]');
    await measured();
    assert.ok(!(await labels()).includes('north'));
    for (const k of ['south', 'east', 'west', 'width', 'length']) await page.uncheck(`#settings-list input[data-key="measure-${k}"]`);
    assert.ok(await page.locator('#measure-section').isHidden());
    assert.equal(await page.locator('.measure-label').count(), 0);
    await page.click('#settings-all');
    await page.click('#settings-close');
    assert.ok(await page.locator('#measure-section').isVisible());
    console.log('ผ่าน: ขนาดพื้นที่');

    // 3 ภาษา: สลับแล้วข้อความเปลี่ยน ข้อมูลคงเดิม และจำค่าไว้
    await page.goto(BASE + '/?preset=sale&access=1');
    await ready();
    await page.click('#measure summary');
    await page.check('#measure-all');
    await measured();
    const thai = /[\u0E00-\u0E7F]/;
    for (const [code, heading, unit] of [['en', 'Land Parcels', 'Rai'], ['zh', '土地地块', '莱']]) {
      await page.selectOption('#lang', code);
      await measured();
      assert.equal(await page.locator('h1').innerText(), heading);
      assert.match(await page.locator('#total strong').innerText(), new RegExp(unit));
      assert.equal((await state()).legend, expected(['A', 'B']).legend);
      // ข้อความไทยที่เหลือได้เฉพาะชื่อในตัวเลือกภาษาและชื่อตำบล
      const panel = await page.locator('#panel').evaluate((p) => [...p.querySelectorAll('*')].filter((n) => !n.closest('#lang'))
        .flatMap((n) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent)).join(' '));
      assert.ok(!thai.test(panel), `${code} ยังมีภาษาไทย: ${panel.match(/[\u0E00-\u0E7F ]+/g)?.join(',')}`);
      for (const text of await page.locator('.measure-label').allInnerTexts()) assert.ok(!thai.test(text), text);
      await page.locator('.num').first().click({ force: true });
      const popup = await page.locator('.leaflet-popup-content').innerText();
      assert.ok(!thai.test(popup), popup);
      // ทุกจุดที่แสดงเนื้อที่ใช้รูปแบบเดียวกัน มีตารางเมตรต่อท้าย
      const area = code === 'zh' ? /\d+ 莱 \d 颜 [\d.]+ 平方哇（[\d,.]+ 平方米）/ : /\d+ Rai \d Ngan [\d.]+ Sq\. Wa \([\d,.]+ m²\)/;
      for (const text of [await page.locator('#total strong').innerText(), popup, await page.locator('#access-note').innerText(),
        ...(await page.locator('#groups small, #access-row small, #legend small').allInnerTexts())]) assert.match(text, area, text);
      const all = await page.locator('body').evaluate((b) => [...b.querySelectorAll('*')].filter((n) => !n.closest('#lang, script, dialog'))
        .flatMap((n) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent)).join(' '));
      assert.ok(!thai.test(all) && !all.includes('工'), all.match(/[\u0E00-\u0E7F工]+/g)?.join());
      await page.click('.leaflet-popup-close-button');
      await page.click('#settings-open');
      assert.ok(!thai.test(await page.locator('#settings').innerText()));
      await page.click('#settings-close');
      await page.click('#help');
      assert.ok(!thai.test(await page.locator('#notice').innerText()));
      await page.click('#notice-close');
      await shot('lang-' + code);
      await page.reload();
      await ready();
      assert.equal(await page.locator('#lang').inputValue(), code, 'จำภาษาหลังรีเฟรช');
      assert.equal(await page.locator('h1').innerText(), heading);
      await page.click('#measure summary');
      await page.check('#measure-all');
    }
    for (const [name, viewport] of [['lang-tablet', { width: 834, height: 1112 }], ['lang-mobile', { width: 390, height: 844 }]]) {
      await page.setViewportSize(viewport);
      await page.selectOption('#lang', 'en');
      await measured();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'ล้นแนวนอน');
      await shot(name);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.selectOption('#lang', 'th');
    assert.equal(await page.locator('h1').innerText(), 'แปลงที่ดิน');
    assert.equal((await page.locator('.leaflet-control-attribution').innerText()).split('Esri').length, 2, 'เครดิตแผนที่ไม่ซ้ำ');
    console.log('ผ่าน: 3 ภาษา');

    await testTools({ page, ready, shot });
    await testLayers({ page, ready, shot });
    await testMove({ page, ready, shot });
    await testResize({ page, ready, shot });
    await testSheet({ page });
    assert.equal(await page.getAttribute('html', 'translate'), 'no');

    // โครงการ: ข้อมูลเดิมเป็นโครงการหลัก สำรอง กู้คืนเป็นโครงการใหม่ สร้าง เปลี่ยนชื่อ และสลับ
    await page.goto(BASE + '/?preset=all&access=1');
    await ready();
    const original = await state();
    await page.click('#project-manage');
    await shot('projects');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#project-export')]);
    const backupFile = path.join(STATE, 'backup.json');
    await download.saveAs(backupFile);
    await page.setInputFiles('#project-file', backupFile);
    await page.waitForURL(/project=/);
    await ready();
    const restored = new URL(page.url()).searchParams.get('project');
    await page.click('[data-preset=all]');
    await page.check('#access');
    assert.deepEqual(await state(), original, 'โครงการที่กู้คืนต้องเหมือนต้นฉบับ');
    assert.equal(new URL(page.url()).searchParams.get('project'), restored, 'ลิงก์ต้องคงโครงการ');
    await page.click('#project-manage');
    await page.fill('#project-rename input[name=name]', 'ทดสอบ <b>ชื่อ</b>');
    await page.click('#project-rename button');
    await page.locator('#project-status', { hasText: 'บันทึกชื่อแล้ว' }).waitFor();
    await page.fill('#project-create input[name=name]', 'โครงการเปล่า');
    await page.click('#project-create button');
    await page.waitForURL((u) => u.searchParams.get('project') !== restored);
    await ready();
    assert.equal(await page.locator('.num').count(), 0);
    assert.match(await page.locator('#total').innerText(), /ยังไม่มีข้อมูลแปลง/);
    assert.deepEqual(await page.locator('#project-select option').allInnerTexts(), ['โครงการปัจจุบัน', 'ทดสอบ <b>ชื่อ</b>', 'โครงการเปล่า']);
    await page.selectOption('#project-select', 'default');
    await page.waitForURL(BASE + '/');
    await ready();
    assert.deepEqual(await state(), expected(['A']));
    console.log('ผ่าน: โครงการ สำรอง และกู้คืน');
    await testEditor({ page, ready, shot });
    await page.goto(BASE + '/');
    await ready();

    // หมุดต้องไม่ซ้อนกัน ทั้งตอนพอดีจอและตอนซูมออก
    const overlaps = () => page.evaluate(() => {
      const c = [...document.querySelectorAll('.num span')].map((n) => n.getBoundingClientRect());
      let n = 0;
      c.forEach((a, i) => c.slice(i + 1).forEach((b) => {
        if (Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) < (a.width + b.width) / 2 - 1) n++;
      }));
      return n;
    });
    for (const preset of ['sale', 'all']) {
      await page.click(`[data-preset=${preset}]`);
      for (let step = 0; step < 4; step++) {
        assert.equal(await overlaps(), 0, `หมุดซ้อนกัน (${preset} ซูมออก ${step})`);
        if (step === 2) await shot('zoomed-out-' + preset);
        await page.click('.leaflet-control-zoom-out');
        await page.waitForTimeout(600);
      }
    }
    await page.goto(BASE + '/');
    await ready();
    console.log('ผ่าน: หมุดไม่ซ้อนกัน');

    // ทุกแปลงต้องอยู่ในจอหลัง fit และคลิกตัวเลขต้องได้ popup ของแปลงนั้น
    await page.click('[data-preset=all]');
    for (let i = 0; i < bundle.units.length; i++) {
      const box = await page.locator('.num').nth(i).boundingBox();
      assert.ok(box && box.x > 0 && box.y > 0 && box.x < 1440 && box.y < 900, 'marker อยู่นอกจอ');
    }
    const first = bundle.units[0];
    await page.locator(`.num[title="โฉนด ${first.parcelNo}"]`).first().click();
    assert.match(await page.locator('.leaflet-popup-content').innerText(), new RegExp(first.parcelNo));
    // คลิกบนพื้นที่สี (ไม่ใช่ตัวเลข) ของแปลงแรก
    await page.click('.leaflet-popup-close-button');
    await page.locator('#legend button').first().click();
    await page.waitForTimeout(800);
    const marker = await page.locator(`.num[title="โฉนด ${first.parcelNo}"]`).first().boundingBox();
    await page.mouse.click(marker.x + marker.width / 2 + 14, marker.y + marker.height / 2 - 6);
    assert.match(await page.locator('.leaflet-popup-content').innerText(), new RegExp(first.parcelNo));
    console.log('ผ่าน: fit bounds และ popup');

    await page.goto(BASE + '/?groups=B&c=' + bundle.units[0].marker.join(',') + '&z=18');
    await ready();
    assert.deepEqual(await state(), expected(['B']));

    for (const [name, viewport] of [['tablet', { width: 834, height: 1112 }], ['mobile', { width: 390, height: 844 }]]) {
      await page.setViewportSize(viewport);
      await page.goto(BASE + '/?preset=sale');
      await ready();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'ล้นแนวนอน');
      await shot(name);
      await page.click('#toggle');
      await shot(name + '-collapsed');
      await page.click('#toggle');
    }
    console.log('ผ่าน: ลิงก์แชร์มุมมอง และ tablet/mobile');

    // modal แจ้งสาเหตุ (จำลองคำตอบของเซิร์ฟเวอร์)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE + '/');
    await ready();
    await page.click('#help');
    assert.ok((await page.locator('#notice-all li').count()) >= 8);
    await shot('notice-help');
    await page.click('#notice-close');
    const kinds = [['quota', 429, '{"error":"quota"}'], ['cpu', 503, 'error code: 1102'], ['nodata', 503, '{"error":"no-data"}'], ['server', 500, 'x']];
    for (const [kind, status, body] of kinds) {
      await page.route('**/api/data', (r) => r.fulfill({ status, body }));
      await page.goto(BASE + '/');
      await page.locator('#notice[open]').waitFor();
      assert.equal(await page.locator('#notice').getAttribute('data-kind'), kind);
      if (kind === 'quota') await shot('notice-quota');
      await page.unroute('**/api/data');
    }
    await page.route('**/World_Imagery/**', (r) => r.abort());
    await page.goto(BASE + '/');
    await page.locator('#notice[data-kind=tiles][open]').waitFor();
    await page.unroute('**/World_Imagery/**');
    await page.goto(BASE + '/');
    await ready();
    await context.setOffline(true);
    await page.locator('#notice[data-kind=offline][open]').waitFor();
    await context.setOffline(false);

    await page.locator('#notice:not([open])').waitFor({ state: 'attached' });
    console.log('ผ่าน: modal แจ้งสาเหตุ');
    errors.length = 0; // ข้อความ error จากการจำลองข้างบน
    await page.goto(BASE + '/');
    await ready();

    await page.click('text=ออกจากระบบ');
    await page.waitForURL(/\/login/);
    assert.equal((await context.request.get(BASE + '/api/data')).status(), 401);
    // cookie เดิมใช้ซ้ำไม่ได้หลัง logout
    const reuse = await fetch(BASE + '/api/data', { headers: { Cookie: `${cookie.name}=${cookie.value}` } });
    assert.equal(reuse.status, 401);
    console.log('ผ่าน: Logout');

    let last = 0;
    for (let i = 0; i < 6; i++) {
      last = (await fetch(BASE + '/login', { method: 'POST', headers: { Origin: BASE, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'username=admin&password=x', redirect: 'manual' })).status;
    }
    assert.equal(last, 429);
    console.log('ผ่าน: rate limit');
    assert.deepEqual(errors, []);
    console.log('e2e ผ่านทั้งหมด ภาพอยู่ที่ output/e2e');
  } finally {
    await browser?.close();
    // หยุดเฉพาะ process ที่สคริปต์นี้เปิด (รวม workerd ที่เป็น child)
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f']);
    else server.kill();
  }
}

main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
