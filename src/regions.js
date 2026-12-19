'use strict';
// หาพื้นที่ที่ถูกเส้นแปลง (ภาพ) ล้อมรอบจุดพิกัด ใช้สำหรับระบายสีบนแผนที่เท่านั้น ไม่ใช่ขอบเขตรังวัด
// ฟังก์ชันนี้ถูกฝังลงใน map.html ด้วย จึงต้องไม่อ้างอิงอะไรภายนอกตัวเอง

/**
 * @param wall    Uint8Array (1 = เส้นแปลง หรือบริเวณที่ไม่มีภาพเส้น)
 * @param outside Uint8Array (1 = ไม่มีภาพเส้น)
 * @returns {pixels, label:[x,y]} หรือ null เมื่อพื้นที่ไม่ปิด (รั่วออกนอกภาพ) หรือใหญ่เกิน maxPixels
 */
function findRegion(wall, outside, width, height, x0, y0, maxPixels) {
  // หากหมุดตกบนเส้นพอดี ให้หาจุดว่างที่ใกล้ที่สุด
  let start = -1;
  for (let r = 0; r <= 6 && start < 0; r++) {
    for (let dy = -r; dy <= r && start < 0; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = x0 + dx;
        const y = y0 + dy;
        if (x >= 0 && y >= 0 && x < width && y < height && !wall[y * width + x]) {
          start = y * width + x;
          break;
        }
      }
    }
  }
  if (start < 0) return null;

  const seen = new Uint8Array(width * height);
  const pixels = [start];
  seen[start] = 1;
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i];
    const x = p % width;
    const y = (p - x) / width;
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) return null;
    for (const n of [p - 1, p + 1, p - width, p + width]) {
      if (outside[n]) return null;
      if (!seen[n] && !wall[n]) {
        seen[n] = 1;
        pixels.push(n);
        if (pixels.length > maxPixels) return null;
      }
    }
  }

  // จุดวางตัวเลข: ลอกขอบออกทีละชั้น จุดที่เหลือชั้นสุดท้ายคือจุดที่ห่างจากเส้นมากที่สุด
  const depth = new Int32Array(width * height);
  let layer = pixels.filter((p) => !seen[p - 1] || !seen[p + 1] || !seen[p - width] || !seen[p + width]);
  for (const p of layer) depth[p] = 1;
  let last = layer;
  for (let d = 2; layer.length; d++) {
    last = layer;
    const next = [];
    for (const p of layer) {
      for (const n of [p - 1, p + 1, p - width, p + width]) {
        if (seen[n] && !depth[n]) {
          depth[n] = d;
          next.push(n);
        }
      }
    }
    layer = next;
  }
  // ในบรรดาจุดลึกสุด เลือกจุดตรงกลาง
  const deepest = last[last.length >> 1];
  return { pixels, label: [deepest % width, Math.floor(deepest / width)] };
}

/**
 * แบ่งพื้นที่ตามแนวยาว จากปลายตะวันตกไปตะวันออก ให้ส่วนแรกมีสัดส่วน ratio
 * แนวแบ่งตั้งฉากกับแกนยาว และอยู่เฉพาะภายในพื้นที่
 * @param pixels ตำแหน่งพิกเซลในพื้นที่ (y * width + x)
 * @param xScale ความกว้างจริงของพิกเซลเทียบกับความสูง
 * @returns isFirst(x,y) และ segments [[[x,y],[x,y]], ...] ในหน่วยพิกเซล
 */
function splitRegion(pixels, width, ratio, xScale) {
  const xs = pixels.map((p) => (p % width) * xScale);
  const ys = pixels.map((p) => -Math.floor(p / width)); // ให้ทิศเหนือเป็นบวก
  const n = pixels.length;
  const cx = xs.reduce((a, b) => a + b, 0) / n;
  const cy = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - cx) ** 2;
    syy += (ys[i] - cy) ** 2;
    sxy += (xs[i] - cx) * (ys[i] - cy);
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let ux = Math.cos(angle), uy = Math.sin(angle);
  if (ux < 0) { ux = -ux; uy = -uy; } // ชี้ไปทางตะวันออก
  const along = (x, y) => (x - cx) * ux + (y - cy) * uy;
  const sorted = xs.map((x, i) => along(x, ys[i])).sort((a, b) => a - b);
  const cut = sorted[Math.min(n, Math.max(1, Math.round(ratio * n))) - 1];

  // ไล่ตามแนวตั้งฉาก เก็บเฉพาะช่วงที่อยู่ในพื้นที่
  const inside = new Set(pixels);
  const reach = sorted[n - 1] - sorted[0];
  const segments = [];
  let run = null;
  const close = () => {
    if (run && Math.hypot(run[1][0] - run[0][0], run[1][1] - run[0][1]) >= 2) segments.push(run);
    run = null;
  };
  for (let s = -reach; s <= reach; s += 0.5) {
    const x = (cx + ux * cut - uy * s) / xScale;
    const y = -(cy + uy * cut + ux * s);
    const col = Math.round(x), row = Math.round(y);
    if (col >= 0 && col < width && inside.has(row * width + col)) {
      if (run) run[1] = [x, y];
      else run = [[x, y], [x, y]];
    } else close();
  }
  close();
  return { isFirst: (x, y) => along(x * xScale, -y) <= cut, segments };
}

module.exports = { findRegion, splitRegion };
