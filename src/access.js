'use strict';
// ทางเชื่อมแปลงเล็ก: ตัดเฉพาะส่วนของแปลงต้นทางที่อยู่ในกรอบที่กำหนด (ฟังก์ชันล้วน)
const { compose, outline, simplify } = require('../web/unify');
const { insideRing } = require('../web/view');

/**
 * @param mask   { alpha, width, height, bounds: [[south, west], [north, east]] } พื้นที่ระบายสีของแปลงต้นทาง
 * @param clip   กรอบ [[lat, lon], ...] ส่วนที่เกินเขตแปลงจะถูกตัดทิ้ง จึงไม่ล้ำแนวโฉนดเดิม
 * @param tenths เนื้อที่ตามโฉนดของแปลงต้นทาง
 * @returns { rings, tenths } เนื้อที่ = เนื้อที่ตามโฉนด × สัดส่วนของ Polygon ที่ตัดได้ต่อทั้งแปลง
 */
function clipAccess(mask, clip, tenths) {
  const { alpha, width, height, bounds: [[south, west], [north, east]] } = mask;
  const dx = (east - west) / width, dy = (north - south) / height;
  const kept = new Uint8Array(width * height);
  let total = 0, inside = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!alpha[y * width + x]) continue;
      total++;
      if (insideRing(north - (y + 0.5) * dy, west + (x + 0.5) * dx, clip)) {
        kept[y * width + x] = 1;
        inside++;
      }
    }
  }
  if (!inside) throw new Error('กรอบทางเชื่อมไม่ทับแปลงต้นทางเลย');
  const grid = compose([{ alpha: kept, width, height, x: 0, y: 0 }], width, height);
  const rings = outline(grid, width, height).map((loop) =>
    simplify(loop, 1.5).map(([x, y]) => [Number((north - y * dy).toFixed(8)), Number((west + x * dx).toFixed(8))]));
  return { rings, tenths: Math.round((tenths * inside) / total) };
}

module.exports = { clipAccess };
