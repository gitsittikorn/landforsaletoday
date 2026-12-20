'use strict';
// สร้างชุดข้อมูลแผนที่จากผลค้นหาที่มีอยู่ -> dist/data/{internal,public}.json (ข้อมูลส่วนตัว ห้าม commit)
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { paintParcels, findRegion, splitRegion } = require('../src/export');
const { clipAccess } = require('../src/access');
const { tenthsFromSquareMeters, formatArea } = require('../web/area');
const { selectRecords, buildBundle, checkTotals, UNSOLD_COLOR } = require('../src/bundle');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

function loadSource(dir) {
  const { parcels } = JSON.parse(read(path.join(dir, 'parcels.json')));
  const match = read(path.join(dir, 'map.html')).match(/^const overlays = (.*);$/m);
  if (!match) throw new Error(`ไม่พบภาพเส้นแปลงใน ${dir}/map.html`);
  return { parcels, tiles: JSON.parse(match[1]) };
}

async function main() {
  const config = JSON.parse(read('groups.json'));
  const sources = config.sources.map(loadSource);
  const records = sources.flatMap((s) => s.parcels);
  const tiles = [...new Map(sources.flatMap((s) => s.tiles).map((t) => [t.bbox.join(','), t])).values()];
  const selected = selectRecords(config, records);

  const points = selected.map(({ record, order, color }) => {
    const split = config.splits.find((s) => String(s.parcelNo) === record.parcelNo);
    return {
      order, color, lat: record.latitude, lon: record.longitude, squareMeters: record.area.squareMeters,
      split: split ? { ratio: split.offeredSquareMeters / record.area.squareMeters, remainderColor: UNSOLD_COLOR } : null,
    };
  });
  const browser = await chromium.launch({ channel: 'chrome' });
  // ทางเชื่อมแปลงเล็ก: ตัดจากพื้นที่ระบายสีของแปลงต้นทางด้วยกรอบใน groups.json
  const link = config.accessLink;
  const source = link && selected.find((s) => s.record.parcelNo === String(link.parcelNo));
  if (link && !source) throw new Error(`ไม่พบโฉนด ${link.parcelNo} ของ accessLink`);
  let fills, sourceMask;
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: [findRegion, splitRegion, paintParcels].map(String).join('\n') });
    fills = await page.evaluate(([p, o]) => window.paintParcels(p, o), [points, tiles]);
    const fill = source && fills.find((f) => f.order === source.order)?.fill;
    if (source && !fill) throw new Error(`ระบายสีโฉนด ${link.parcelNo} ไม่สำเร็จ จึงสร้างทางเชื่อมไม่ได้`);
    if (fill) {
      const image = await page.evaluate(async (url) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
        ctx.drawImage(img, 0, 0);
        const rgba = ctx.getImageData(0, 0, img.width, img.height).data;
        return { width: img.width, height: img.height, alpha: Array.from({ length: img.width * img.height }, (_, i) => rgba[i * 4 + 3]) };
      }, fill.url);
      sourceMask = { ...image, bounds: fill.bounds };
    }
  } finally {
    await browser.close();
  }
  const recordByOrder = new Map(selected.map((s) => [s.order, s.record]));
  for (const f of fills) {
    const record = recordByOrder.get(f.order);
    console.log(`โฉนด ${record.parcelNo}: ${f.fill ? 'ระบายสี' : 'ไม่สำเร็จ'} (${f.ratio ? Math.round(f.ratio * 100) + '%' : '-'})`);
  }

  const access = sourceMask && {
    order: source.order,
    ...clipAccess(sourceMask, link.clip, tenthsFromSquareMeters(source.record.area.squareMeters)),
  };
  if (access) console.log(`ทางเชื่อมแปลงเล็ก (ค่าประมาณ): ${formatArea(access.tenths)}`);

  fs.mkdirSync(path.join(ROOT, 'dist', 'data'), { recursive: true });
  for (const build of ['internal', 'public']) {
    const bundle = buildBundle({ config, selected, fills, tiles, build, access });
    const file = path.join(ROOT, 'dist', 'data', `${build}.json`);
    fs.writeFileSync(file, JSON.stringify(bundle), 'utf8');
    console.log(`\n${build}: ${bundle.units.length} รายการ ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`);
    for (const t of checkTotals(config, bundle)) {
      console.log(`  กลุ่ม ${t.id}: ${t.actual}${t.ok ? ' ตรง' : ` ⚠ ไม่ตรงกับที่ระบุ ${t.expected}`}`);
    }
  }
}

main().catch((error) => {
  console.error('สร้างข้อมูลไม่สำเร็จ:', error.message);
  process.exitCode = 1;
});
