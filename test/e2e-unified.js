'use strict';
// ทดสอบมุมมองผืนรวมทั้งชุด internal และ public บน Worker ในเครื่อง (รันหลัง npm run build)
const { spawn, spawnSync } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');
const { describeArea } = require('../web/area');

const ROOT = path.resolve(__dirname, '..');
const WRANGLER = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const SHOTS = path.join(ROOT, 'output', 'e2e');

async function testBuild(browser, build, port) {
  const { hashPassword } = await import('../worker/password.js');
  const BASE = `http://localhost:${port}`;
  const password = crypto.randomBytes(12).toString('base64url');
  const data = path.join(ROOT, 'dist', 'data', `${build}.json`);
  const bundle = JSON.parse(fs.readFileSync(data, 'utf8'));
  const everything = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'data', 'internal.json'), 'utf8')).units;
  const state = path.join(ROOT, '.wrangler', 'e2e-' + build);
  fs.rmSync(state, { recursive: true, force: true });
  const put = spawnSync(process.execPath, [WRANGLER, 'kv', 'key', 'put', 'data', '--path', data, '--binding', 'MAP_DATA', '--env', build, '--local', '--persist-to', state], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(put.status, 0, put.stderr);
  const server = spawn(process.execPath, [WRANGLER, 'dev', '--local', '--env', build, '--port', String(port), '--persist-to', state,
    '--var', `ADMIN_PASSWORD_HASH:${await hashPassword(password)}`], { cwd: ROOT, stdio: 'ignore' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    for (let i = 0; ; i++) {
      if (await fetch(BASE + '/login').then((r) => r.ok, () => false)) break;
      assert.ok(i < 120, 'wrangler dev ไม่ตอบสนอง');
      await new Promise((r) => setTimeout(r, 500));
    }
    assert.equal((await fetch(BASE + '/unify.js')).status, 401);
    assert.equal((await fetch(BASE + '/api/projects')).status, 401);

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // ลิงก์ unified=1 ต้องคงอยู่หลังผ่านหน้า Login
    await page.goto(BASE + '/?groups=A&unified=1');
    await page.fill('#username', 'admin');
    await page.fill('#password', password);
    await page.click('button[type=submit]');
    const ready = async () => {
      await page.locator('body[data-ready]').waitFor({ timeout: 30000 });
      if (await page.locator('#unified').isChecked()) await page.locator('body[data-unified=ready]').waitFor({ timeout: 30000 });
    };
    await ready();
    assert.ok(await page.locator('#unified').isChecked(), 'unified=1 หลัง Login');
    // การจัดการโครงการเปิดเฉพาะ internal
    assert.equal(await page.locator('#project-bar').isVisible(), build === 'internal');
    assert.equal((await context.request.get(BASE + '/api/projects')).status(), build === 'internal' ? 200 : 404);
    const settle = async () => {
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(700);
    };
    const shot = async (name) => {
      await settle();
      return page.screenshot({ path: path.join(SHOTS, `${build}-${name}.png`) });
    };

    const available = bundle.groups.map((g) => g.id);
    for (const [preset, wanted] of [['big', ['A']], ['small', ['B']], ['sale', ['A', 'B']], ['all', ['A', 'B', 'D', 'C']]]) {
      const groups = wanted.filter((g) => available.includes(g));
      await page.click(`[data-preset=${preset}]`);
      await ready();
      const units = bundle.units.filter((u) => groups.includes(u.group));
      assert.equal(await page.locator('.num').count(), 0, 'ต้องไม่มีหมายเลข');
      assert.equal(await page.locator('img.fill').count(), 0, 'ต้องไม่มีสีรายแปลง');
      assert.equal(await page.locator('img.merged').count(), 1);
      assert.ok(await page.locator('#parcels').isHidden());
      assert.equal(await page.locator('#total strong').innerText(), describeArea(units.reduce((s, u) => s + u.tenths, 0)));
      assert.equal(new URL(page.url()).searchParams.get('unified'), '1');

      const check = await page.evaluate((list) => ({
        pieces: window.landUnified.pieces,
        area: window.landUnified.areaM2,
        inside: list.map((u) => window.landUnified.contains(u.marker[0], u.marker[1])),
      }), everything.map((u) => ({ marker: u.marker })));
      // แปลงที่เลือกอยู่ในผืนรวมทุกแปลง แปลงที่ไม่ได้เลือกไม่ถูกระบาย
      everything.forEach((u, i) => assert.equal(check.inside[i], groups.includes(u.group), `${preset}: โฉนด ${u.parcelNo} ${u.tag}`));
      const deed = units.reduce((s, u) => s + u.tenths * 0.4, 0);
      const ratio = check.area / deed;
      assert.ok(ratio > 0.95 && ratio < 1.2, `${preset}: พื้นที่บนภาพเทียบโฉนด ${ratio.toFixed(3)}`);
      console.log(`  ${build}/${preset}: ${check.pieces} ผืน พื้นที่บนภาพ ${Math.round(ratio * 100)}% ของโฉนด`);
      await shot('unified-' + preset);
    }

    // กลุ่มแปลงพิเศษด้านหน้า (เฉพาะชุด internal): แสดงเป็นผืนรวมได้เหมือนกลุ่มอื่น
    assert.equal(available.includes('D'), build === 'internal');
    if (build === 'internal') {
      await page.goto(BASE + '/?groups=D&unified=1');
      await ready();
      const inside = await page.evaluate((list) => list.map((m) => window.landUnified.contains(m[0], m[1])), everything.map((u) => u.marker));
      everything.forEach((u, i) => assert.equal(inside[i], u.group === 'D', `D: โฉนด ${u.parcelNo}`));
      await shot('unified-special');
    }

    // แนวแบ่ง (เส้นประ) ซ่อนเฉพาะผืนรวมที่มีทั้งสองส่วนของแปลงที่แบ่งขาย
    if (build === 'internal') {
      for (const [query, dashed] of [['groups=A,C&unified=1', false], ['groups=A&unified=1', true], ['groups=C&unified=1', true], ['groups=A,C', true]]) {
        await page.goto(BASE + '/?' + query);
        await ready();
        assert.equal((await page.locator('path.split').count()) > 0, dashed, 'เส้นประ ' + query);
        if (!dashed) await shot('unified-A-C');
      }
    }

    // ปิดแล้วต้องคืนแผนที่เดิมทุกพิกเซล
    for (const preset of ['big', 'all']) {
      await page.goto(BASE + `/?preset=${preset}`);
      await ready();
      await settle();
      const before = await page.screenshot();
      await page.click('#unified');
      await ready();
      await page.click('#unified');
      await settle();
      const after = await page.screenshot();
      const changed = await page.evaluate(async ([a, b]) => {
        const load = async (s) => {
          const img = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))]));
          const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
          c.drawImage(img, 0, 0);
          return c.getImageData(0, 0, img.width, img.height).data;
        };
        const [x, y] = [await load(a), await load(b)];
        let n = 0;
        for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 40) n++;
        return n / (x.length / 4);
      }, [before.toString('base64'), after.toString('base64')]);
      assert.ok(changed < 0.002, `${preset}: ปิดแล้วต่างจากเดิม ${(changed * 100).toFixed(2)}%`);
      assert.equal(await page.locator('.num').count(), bundle.units.filter((u) => preset === 'all' || u.group === 'A').length);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE + '/?preset=sale&unified=1');
    await ready();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot('unified-mobile');
    assert.deepEqual(errors, []);
    console.log(`ผ่าน: มุมมองผืนรวม (${build})`);
  } finally {
    await context.close();
    // หยุดเฉพาะ process ที่สคริปต์นี้เปิด
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f']);
    else server.kill();
  }
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    await testBuild(browser, 'internal', 8801);
    await testBuild(browser, 'public', 8802);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
