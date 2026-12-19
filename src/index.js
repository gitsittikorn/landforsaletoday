'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const site = require('./landsmaps');
const { buildRecord } = require('./parcel');
const { writeOutputs, renderMap } = require('./export');
const { createLogger } = require('./logger');

const ROOT = path.resolve(__dirname, '..');

function waitForEnter(message) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve, reject) => {
    rl.question(message, () => {
      resolve();
      rl.close();
    });
    rl.on('close', () => reject(new Error('ไม่ได้รับการยืนยันจากผู้ใช้ (ใช้ --guest หากไม่ต้องการ Login)')));
  });
}

async function collectOne(page, tileCollector, config, parcelNo, order, dirs, log) {
  const base = { order, parcelNo, parcelNoFromSite: null, problems: [], warnings: [] };
  for (let attempt = 1; attempt <= config.maxAttempts; attempt++) {
    try {
      log.info(`[${order}/${config.parcels.length}] ค้นหาโฉนด ${parcelNo} (ครั้งที่ ${attempt})`);
      const data = await site.searchParcel(page, { ...config, parcelNo }, log);
      if (!data) return { ...base, status: 'not_found', error: 'ไม่พบข้อมูลแปลงที่ดิน' };
      const record = buildRecord({ order, requested: parcelNo, province: config.province, district: config.district, data });
      await tileCollector.settle();
      await site.screenshot(page, path.join(dirs.screenshots, `${order}-${parcelNo}.png`));
      return record;
    } catch (error) {
      const message = error.message.split('\n')[0];
      log.error(`โฉนด ${parcelNo}: ${message}`);
      await site.screenshot(page, path.join(dirs.screenshots, `error-${order}-${parcelNo}-${attempt}.png`)).catch(() => {});
      const failed = { ...base, status: 'error', error: message };
      if (error.fatal) return { ...failed, fatal: true };
      if (error.retryable === false || attempt === config.maxAttempts || page.isClosed()) return failed;
      await site.sleep(3000 * attempt);
      // โหลดหน้าใหม่ก่อนลองอีกครั้ง (อยู่ในแท็บเดิม session จึงยังอยู่)
      await site.openSite(page, log).catch((e) => log.warn(`โหลดหน้าใหม่ไม่สำเร็จ: ${e.message.split('\n')[0]}`));
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const guest = args.includes('--guest');
  const configArg = args.find((a) => a.startsWith('--config='));
  const config = JSON.parse(fs.readFileSync(path.resolve(ROOT, configArg ? configArg.slice(9) : 'config.json'), 'utf8'));
  const output = path.resolve(ROOT, config.outputDir || 'output');
  const dirs = { output, screenshots: path.join(output, 'screenshots') };
  fs.rmSync(dirs.screenshots, { recursive: true, force: true });
  fs.mkdirSync(dirs.screenshots, { recursive: true });
  const log = createLogger(path.join(ROOT, 'logs'));

  const { context, page: firstPage } = await site.openBrowser(path.join(ROOT, '.browser-profile'), log);
  let page = firstPage;
  try {
    await site.openSite(page, log);
    if (!guest) {
      await waitForEnter('\n>>> กรุณา Login ด้วยตนเองในหน้าต่าง Chrome เมื่อกลับมาหน้าแผนที่แล้ว กด Enter ที่นี่ <<<\n');
      // การ Login บางวิธีเปิดแท็บใหม่ จึงเลือกแท็บ LandsMaps ล่าสุด
      page = context.pages().filter((p) => p.url().startsWith('https://landsmaps.dol.go.th')).pop();
      if (!page) throw new Error('ไม่พบแท็บ LandsMaps หลัง Login');
      await site.closeNewsModal(page, log, 5000);
    }
    log.info(guest ? 'โหมดผู้เยี่ยมชม (ไม่ Login)' : 'เริ่มค้นหาหลังผู้ใช้ Login');

    const tileCollector = site.createTileCollector(page);
    const records = [];
    const meta = { source: 'https://landsmaps.dol.go.th/', mode: guest ? 'guest' : 'login', province: config.province, district: config.district };
    const save = () => {
      const points = records.filter((r) => r.status === 'ok').map((r) => [r.latitude, r.longitude]);
      writeOutputs(dirs.output, records, tileCollector.near(points), meta, config.splits);
    };

    for (const [index, parcelNo] of config.parcels.entries()) {
      const { fatal, ...record } = await collectOne(page, tileCollector, config, String(parcelNo), index + 1, dirs, log);
      records.push(record);
      if (record.status === 'ok') {
        log.info(`โฉนด ${parcelNo}: ${record.latitude}, ${record.longitude} ต.${record.subdistrict} ${record.area.text} (ตรวจเลขโฉนด: ${record.parcelNoMatch})`);
      } else {
        log.warn(`โฉนด ${parcelNo}: ${record.status} ${record.problems.join('; ') || record.error}`);
      }
      save(); // บันทึกทุกแปลง กันข้อมูลหายหากหยุดกลางคัน
      if (fatal) {
        config.parcels.slice(index + 1).forEach((p, i) =>
          records.push({ order: index + 2 + i, parcelNo: String(p), status: 'skipped', problems: [], warnings: [], error: 'หยุดเพราะเว็บจำกัดการเข้าถึง' })
        );
        save();
        break;
      }
      if (index < config.parcels.length - 1) await site.sleep(config.delayBetweenSearchesMs);
    }

    // ภาพแผนที่ภาพรวม (ต้องต่ออินเทอร์เน็ตเพื่อโหลด Leaflet และภาพดาวเทียม)
    try {
      await renderMap(context, dirs.output, records);
    } catch (error) {
      log.warn(`สร้าง map.png ไม่สำเร็จ: ${error.message.split('\n')[0]}`);
    }

    const ok = records.filter((r) => r.status === 'ok').length;
    log.info(`เสร็จสิ้น สำเร็จ ${ok}/${config.parcels.length} แปลง ผลลัพธ์อยู่ที่ ${dirs.output}`);
    if (ok !== config.parcels.length) process.exitCode = 2;
  } finally {
    await context.close();
  }
}

main().catch((error) => {
  console.error('ทำงานไม่สำเร็จ:', error.message.split('\n')[0]);
  process.exitCode = 1;
});
