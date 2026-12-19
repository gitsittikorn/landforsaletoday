'use strict';
// สร้าง map.html และ map.png ใหม่จากผลที่มีอยู่ โดยไม่ต้องค้นหาซ้ำ: npm run map -- output-login
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { toMapHtml, renderMap } = require('./export');

async function main() {
  const dir = path.resolve(__dirname, '..', process.argv[2] || 'output');
  const { parcels } = JSON.parse(fs.readFileSync(path.join(dir, 'parcels.json'), 'utf8'));
  const html = fs.readFileSync(path.join(dir, 'map.html'), 'utf8');
  const match = html.match(/^const overlays = (.*);$/m);
  if (!match) throw new Error('ไม่พบภาพเส้นแปลงใน map.html เดิม');
  const tiles = JSON.parse(match[1]).map((o) => ({ bbox: o.bbox, png: Buffer.from(o.url.split(',')[1], 'base64') }));
  const { splits = [] } = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'config.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'map.html'), toMapHtml(parcels, tiles, splits), 'utf8');
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const result = await renderMap(await browser.newContext(), dir, parcels);
    for (const s of result.splits) {
      console.log(`แบ่งโฉนด ${s.parcelNo}: เป้าหมาย ${(s.ratio * 100).toFixed(4)}% ได้ ${(s.paintedOfferedRatio * 100).toFixed(4)}% แนวแบ่ง ${JSON.stringify(s.segments)}`);
    }
    for (const f of result.fills) {
      console.log(`แปลง ${f.order}: ${f.painted ? 'ระบายสี' : 'ไม่ได้ระบายสี'} (พื้นที่เทียบโฉนด ${f.ratio ? Math.round(f.ratio * 100) + '%' : '-'})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error('สร้างแผนที่ไม่สำเร็จ:', error.message);
  process.exitCode = 1;
});
