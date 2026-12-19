'use strict';
// สร้าง favicon.ico และ apple-touch-icon.png จาก web/favicon.svg:  node scripts/make-icons.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const WEB = path.resolve(__dirname, '..', 'web');
const SIZES = [16, 32, 48];

/** ICO ที่ภายในเป็น PNG (รองรับโดยเบราว์เซอร์ปัจจุบันและ Windows) */
function toIco(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const at = 6 + i * 16;
    header.writeUInt8(size % 256, at);
    header.writeUInt8(size % 256, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.png)]);
}

async function main() {
  const svg = fs.readFileSync(path.join(WEB, 'favicon.svg'), 'utf8');
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    const render = async (markup, size) => {
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`);
      return page.screenshot({ omitBackground: true });
    };
    const images = [];
    for (const size of SIZES) images.push({ size, png: await render(svg, size) });
    fs.writeFileSync(path.join(WEB, 'favicon.ico'), toIco(images));
    // iOS ตัดมุมเอง จึงใช้พื้นเต็มสี่เหลี่ยมและเว้นขอบรอบสัญลักษณ์
    const touch = svg.replace('viewBox="0 0 64 64"', 'viewBox="-6 -6 76 76"').replace('<rect width="64" height="64" rx="13"', '<rect x="-6" y="-6" width="76" height="76"');
    fs.writeFileSync(path.join(WEB, 'apple-touch-icon.png'), await render(touch, 180));
  } finally {
    await browser.close();
  }
  console.log('สร้าง favicon.ico และ apple-touch-icon.png แล้ว');
}

main();
