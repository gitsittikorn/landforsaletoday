'use strict';
// การควบคุมหน้าเว็บ LandsMaps ผ่าน UI (selector ทั้งหมดตรวจจาก DOM จริง)
const path = require('path');
const { chromium } = require('playwright');

const ORIGIN = 'https://landsmaps.dol.go.th';
const SEL = {
  province: '#cbprovince',
  district: '#cbamphur',
  parcelInput: '#faketxtparcelno', // ช่องที่ผู้ใช้พิมพ์
  parcelHidden: '#txtparcelno', // ช่องซ่อนที่เว็บอ่านค่าไปค้นหา
  searchButton: '#btnSearch',
  newsModal: '#modal_news',
  newsClose: '#modal_news button.news-modal-close', // ปุ่ม × (span aria-hidden="true")
  acknowledge: '.swal2-popup button:has-text("รับทราบ")',
  alert: '.swal2-popup',
  resultPanel: '#infotext',
};

class SearchError extends Error {
  constructor(message, { retryable = true, fatal = false } = {}) {
    super(message);
    this.retryable = retryable;
    this.fatal = fatal;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openBrowser(profileDir, log) {
  const context = await chromium.launchPersistentContext(path.resolve(profileDir), {
    channel: 'chrome',
    headless: false,
    viewport: null,
    args: ['--start-maximized'],
  });
  // เทียบเท่าการกด "Allow while visiting the site" ของ Chrome (ให้เฉพาะโดเมนนี้)
  await context.grantPermissions(['geolocation'], { origin: ORIGIN });
  const page = context.pages()[0] || (await context.newPage());

  const webgl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  });
  if (!webgl) log.warn('เบราว์เซอร์ไม่รองรับ WebGL แผนที่ของเว็บอาจไม่แสดง');

  return { context, page };
}

async function closeNewsModal(page, log, waitMs = 0) {
  const modal = page.locator(SEL.newsModal);
  if (waitMs) await modal.waitFor({ state: 'visible', timeout: waitMs }).catch(() => {});
  if (!(await modal.isVisible())) return;
  // modal มี animation จึงลองซ้ำจนกว่าจะปิดสนิท
  for (let i = 0; i < 5 && (await modal.isVisible()); i++) {
    await page.locator(SEL.newsClose).click({ timeout: 3000 }).catch(() => {});
    await modal.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
  }
  log.info('ปิดหน้าต่างข่าวประกาศแล้ว');
}

async function openSite(page, log) {
  await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.locator(SEL.searchButton).waitFor({ state: 'visible', timeout: 60000 });
  await closeNewsModal(page, log, 15000);
}

async function selectArea(page, province, district) {
  if ((await page.locator(`${SEL.province} option:checked`).textContent()).trim() !== province) {
    await page.selectOption(SEL.province, { label: province });
  }
  // ตัวเลือกอำเภอมีรูปแบบ "04-ตะกั่วทุ่ง" และโหลดหลังเลือกจังหวัด
  const handle = await page.waitForFunction(
    ([selector, name]) => {
      const option = [...document.querySelectorAll(`${selector} option`)].find(
        (o) => o.textContent.trim().replace(/^\d+-/, '') === name
      );
      return option ? option.value : null;
    },
    [SEL.district, district],
    { timeout: 20000 }
  );
  await page.selectOption(SEL.district, await handle.jsonValue());
}

/** เก็บภาพเส้นรูปแปลง (WMS) ที่หน้าเว็บโหลดเอง ไม่มีการเรียกเพิ่มเติม */
function createTileCollector(page) {
  const tiles = new Map();
  let lastSeen = Date.now();
  page.on('response', async (response) => {
    const url = new URL(response.url());
    if (url.origin !== ORIGIN || !url.pathname.endsWith('/geoserver/LANDSMAPS/wms')) return;
    if (!/V_PARCEL/.test(url.searchParams.get('layers') || '')) return;
    lastSeen = Date.now();
    const bbox = (url.searchParams.get('bbox') || '').split(',').map(Number);
    // เอาเฉพาะ tile ระดับซูมละเอียด (ด้านกว้างไม่เกินประมาณ 300 ม.)
    if (bbox.length !== 4 || bbox.some(Number.isNaN) || bbox[2] - bbox[0] > 0.003) return;
    if (!(response.headers()['content-type'] || '').includes('image/png')) return;
    try {
      const png = await response.body();
      tiles.set(`${url.searchParams.get('viewparams')}|${bbox.join(',')}`, { bbox, png });
    } catch {
      // tile ถูกยกเลิกระหว่างแผนที่เลื่อน ข้ามได้
    }
  });
  return {
    async settle(quietMs = 3000, maxMs = 25000) {
      const start = Date.now();
      lastSeen = Date.now();
      while (Date.now() - start < maxMs && Date.now() - lastSeen < quietMs) await sleep(500);
    },
    near(points, radius = 0.0025) {
      return [...tiles.values()].filter(({ bbox: [w, s, e, n] }) =>
        points.some(([lat, lon]) => e >= lon - radius && w <= lon + radius && n >= lat - radius && s <= lat + radius)
      );
    },
  };
}

/** ค้นหาหนึ่งแปลงผ่าน UI คืน JSON ที่หน้าเว็บได้รับ หรือ null เมื่อไม่พบ */
async function searchParcel(page, { province, district, parcelNo }, log) {
  await closeNewsModal(page, log);
  await page.keyboard.press('Escape').catch(() => {}); // ปิดแจ้งเตือนค้างจากรอบก่อน
  await selectArea(page, province, district);

  const input = page.locator(SEL.parcelInput);
  await input.fill('');
  await input.pressSequentially(parcelNo, { delay: 80 });
  const synced = await page.locator(SEL.parcelHidden).inputValue();
  if (synced !== parcelNo) throw new SearchError(`ช่องเลขโฉนดมีค่า "${synced}" ไม่ใช่ ${parcelNo}`);

  const provinceCode = await page.locator(SEL.province).inputValue();
  const districtCode = await page.locator(SEL.district).inputValue();
  const expected = `/GetParcelByParcelNo/${provinceCode}/${districtCode}/${parcelNo}`;
  const responsePromise = page
    .waitForResponse((r) => new URL(r.url()).pathname.endsWith(expected), { timeout: 45000 })
    .catch(() => null);
  await page.locator(SEL.searchButton).click();
  const response = await responsePromise;
  if (!response) {
    const message = await page.locator(SEL.alert).innerText({ timeout: 1000 }).catch(() => '');
    throw new SearchError(`ไม่ได้รับผลค้นหาภายในเวลาที่กำหนด ${message.replace(/\s+/g, ' ')}`.trim());
  }

  const status = response.status();
  if (status === 429) {
    throw new SearchError('เว็บแจ้งว่าเกินโควตาการค้นหาของวันนี้ (HTTP 429) กรุณาลองใหม่วันถัดไปหรือ Login', { retryable: false, fatal: true });
  }
  if (status === 401 || status === 403) {
    throw new SearchError(`เว็บไม่อนุญาตให้ค้นหา (HTTP ${status}) กรุณา Login ใหม่`, { retryable: false, fatal: true });
  }
  if (!response.ok()) throw new SearchError(`เซิร์ฟเวอร์ตอบ HTTP ${status}`);
  const data = await response.json();
  if (!data?.result?.[0]) return null;

  // รอจนหน้าจอแสดงผลของแปลงนี้จริง (พิกัดในกล่องข้อมูลตรงกับผลที่ได้รับ)
  const { parcellat, parcellon } = data.result[0];
  const ack = page.locator(SEL.acknowledge);
  await ack.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  if (await ack.isVisible()) await ack.click();
  await page
    .locator(SEL.resultPanel)
    .filter({ hasText: String(parcellat) })
    .filter({ hasText: String(parcellon) })
    .first()
    .waitFor({ state: 'visible', timeout: 20000 })
    .catch(() => {
      throw new SearchError('หน้าจอไม่แสดงกล่องข้อมูลแปลงที่ตรงกับผลค้นหา');
    });
  return data;
}

/** บันทึกภาพหน้าจอโดยตัดแถบด้านบน (อาจมีชื่อผู้ใช้หลัง Login) */
async function screenshot(page, file) {
  const { width, height } = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  await page.screenshot({ path: file, clip: { x: 0, y: 60, width, height: height - 60 } });
}

module.exports = { openBrowser, openSite, searchParcel, createTileCollector, closeNewsModal, screenshot, SearchError, sleep };
