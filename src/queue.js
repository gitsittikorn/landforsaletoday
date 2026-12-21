'use strict';
// ตัวเก็บข้อมูลตามคิวจากเว็บแผนที่ (รันบนเครื่องของผู้ใช้เท่านั้น)
//   npm run collect:queue -- landmap-queue.json [--guest] [--out=landmap-results.json]
// อ่านไฟล์คิวที่ดาวน์โหลดจากเว็บ ค้นหาทีละแปลงด้วย session ที่ผู้ใช้ Login เอง (ยืนยันตัวตนผ่าน ThaID ก่อน)
// แล้วเขียนไฟล์ landmap-results.json ให้นำกลับไปเข้าเว็บ  ไม่กรอกหรืออ่านรหัสผ่าน และไม่ส่งข้อมูลออกนอกเครื่อง
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const site = require('./landsmaps');
const { buildRecord } = require('./parcel');
const { createLogger } = require('./logger');

const ROOT = path.resolve(__dirname, '..');
const DEFAULTS = { maxAttempts: 2, delayBetweenSearchesMs: 5000 };

/** อ่านไฟล์คิว ตรวจรูปแบบ และตัดรายการซ้ำ */
function readQueue(file) {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (json?.format !== 'landmap-queue' || json.version !== 1 || !Array.isArray(json.items)) throw new Error('ไม่ใช่ไฟล์คิวของเว็บแผนที่ (landmap-queue)');
  const seen = new Set();
  return json.items.filter((i) => {
    const key = [i?.province, i?.district, i?.parcelNo].join('|');
    if (!i?.parcelNo || !i.province || !i.district || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((i) => ({ parcelNo: String(i.parcelNo), province: String(i.province), district: String(i.district) }));
}

/** ระเบียนจาก buildRecord -> รูปแบบไฟล์ผลลัพธ์ (เฉพาะฟิลด์ที่เว็บต้องใช้ ไม่มีข้อมูลเจ้าของหรือ token) */
function toResult(record, item) {
  if (record.status !== 'ok') {
    return { parcelNo: item.parcelNo, status: record.status, province: item.province, district: item.district, error: record.error ?? (record.problems ?? []).join('; ') };
  }
  return {
    parcelNo: item.parcelNo, status: 'ok', province: record.province, district: record.district, subdistrict: record.subdistrict,
    latitude: record.latitude, longitude: record.longitude,
    areaTenths: Math.round(record.area.totalSquareWa * 10), // หน่วย 0.1 ตารางวา เหมือนที่เว็บใช้
    boundary: record.boundary, googleMapsUrl: record.googleMapsUrl, retrievedAt: record.retrievedAt,
  };
}

function waitForEnter(message) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve, reject) => {
    rl.question(message, () => { resolve(); rl.close(); });
    rl.on('close', () => reject(new Error('ไม่ได้รับการยืนยันจากผู้ใช้ (ใช้ --guest หากไม่ต้องการ Login)')));
  });
}

async function searchItem(page, item, order, total, config, log) {
  for (let attempt = 1; attempt <= config.maxAttempts; attempt++) {
    try {
      log.info(`[${order}/${total}] ${item.parcelNo} ${item.district} ${item.province} (ครั้งที่ ${attempt})`);
      const data = await site.searchParcel(page, item, log);
      if (!data) return { result: toResult({ status: 'not_found', error: 'ไม่พบข้อมูลแปลงที่ดิน' }, item) };
      const record = buildRecord({ order, requested: item.parcelNo, province: item.province, district: item.district, data });
      return { result: toResult(record, item) };
    } catch (error) {
      const message = error.message.split('\n')[0];
      log.error(`โฉนด ${item.parcelNo}: ${message}`);
      const failed = { result: toResult({ status: 'error', error: message }, item) };
      if (error.fatal) return { ...failed, fatal: true };
      if (error.retryable === false || attempt === config.maxAttempts || page.isClosed()) return failed;
      await site.sleep(3000 * attempt);
      await site.openSite(page, log).catch(() => {});
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const guest = args.includes('--guest');
  const outArg = args.find((a) => a.startsWith('--out='));
  const queueFile = args.find((a) => !a.startsWith('--'));
  if (!queueFile) throw new Error('ระบุไฟล์คิว เช่น npm run collect:queue -- landmap-queue.json');
  const items = readQueue(path.resolve(queueFile));
  if (!items.length) throw new Error('ไฟล์คิวไม่มีรายการ');
  const outFile = path.resolve(outArg ? outArg.slice(6) : 'landmap-results.json');
  const configPath = path.join(ROOT, 'config.json');
  const config = { ...DEFAULTS, ...(fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {}) };
  const log = createLogger(path.join(ROOT, 'logs'));

  const { context, page: firstPage } = await site.openBrowser(path.join(ROOT, '.browser-profile'), log);
  let page = firstPage;
  const records = [];
  const save = () => fs.writeFileSync(outFile, JSON.stringify({ format: 'landmap-results', version: 1, generatedAt: new Date().toISOString(), mode: guest ? 'guest' : 'login', records }, null, 2));
  try {
    await site.openSite(page, log);
    if (!guest) {
      await waitForEnter('\n>>> Login ด้วยตนเองในหน้าต่าง Chrome (ยืนยันผ่านแอป ThaID) เมื่อกลับมาหน้าแผนที่แล้ว กด Enter ที่นี่ <<<\n');
      page = context.pages().filter((p) => p.url().startsWith('https://landsmaps.dol.go.th')).pop();
      if (!page) throw new Error('ไม่พบแท็บ LandsMaps หลัง Login');
      await site.closeNewsModal(page, log, 5000);
    }
    for (const [index, item] of items.entries()) {
      const { result, fatal } = await searchItem(page, item, index + 1, items.length, config, log);
      records.push(result);
      save(); // บันทึกทุกแปลง กันข้อมูลหายหากหยุดกลางคัน
      if (fatal) {
        items.slice(index + 1).forEach((i) => records.push({ parcelNo: i.parcelNo, status: 'skipped', province: i.province, district: i.district, error: 'หยุดเพราะเว็บจำกัดการเข้าถึง' }));
        save();
        break;
      }
      if (index < items.length - 1) await site.sleep(config.delayBetweenSearchesMs);
    }
    const ok = records.filter((r) => r.status === 'ok').length;
    log.info(`เสร็จสิ้น สำเร็จ ${ok}/${items.length} แปลง ไฟล์ผลลัพธ์: ${outFile}`);
    if (ok !== items.length) process.exitCode = 2;
  } finally {
    await context.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('ทำงานไม่สำเร็จ:', error.message.split('\n')[0]);
    process.exitCode = 1;
  });
}

module.exports = { readQueue, toResult };
