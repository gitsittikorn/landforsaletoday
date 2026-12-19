// รวม Region Mask ของหลายแปลงเป็นผืนเดียว (ฟังก์ชันล้วน ใช้ทั้งในเบราว์เซอร์และ Node)
// mask = Uint8Array ขนาด width*height (1 = เป็นที่ดินที่เลือก) ไม่มีการใช้ convex hull
(function (root) {
  'use strict';

  /** วาง mask ย่อยลงบนกริดรวม: part = { alpha, width, height, x, y } */
  function compose(parts, width, height) {
    const out = new Uint8Array(width * height);
    for (const p of parts) {
      for (let row = 0; row < p.height; row++) {
        for (let col = 0; col < p.width; col++) {
          if (p.alpha[row * p.width + col]) out[(p.y + row) * width + p.x + col] = 1;
        }
      }
    }
    return out;
  }

  function morph(mask, width, height, radius, value) {
    // ขยาย (value=1) หรือหด (value=0) แบบแยกแกน
    let src = mask;
    for (const [step, size, lines, stride] of [[1, width, height, width], [width, height, width, 1]]) {
      const dst = src.slice();
      for (let line = 0; line < lines; line++) {
        for (let i = 0; i < size; i++) {
          const at = line * stride + i * step;
          if (src[at] !== value) continue;
          for (let k = Math.max(0, i - radius); k <= Math.min(size - 1, i + radius); k++) dst[line * stride + k * step] = value;
        }
      }
      src = dst;
    }
    return src;
  }

  /**
   * ปิดรอยต่อแคบ ๆ ที่เกิดจากความหนาของเส้นแปลง (กว้างไม่เกิน 2*radius พิกเซล)
   * พิกเซลที่เป็นของแปลงที่ไม่ได้เลือก (excluded) จะไม่ถูกเติม
   */
  function close(mask, width, height, radius, excluded) {
    const out = morph(morph(mask, width, height, radius, 1), width, height, radius, 0);
    for (let i = 0; i < out.length; i++) {
      if (mask[i]) out[i] = 1;
      else if (excluded && excluded[i]) out[i] = 0;
    }
    return out;
  }

  /** กลุ่มพิกเซลที่ต่อกันและมีค่า value */
  function regions(mask, width, height, value, diagonal) {
    const seen = new Uint8Array(mask.length);
    const found = [];
    for (let start = 0; start < mask.length; start++) {
      if (seen[start] || mask[start] !== value) continue;
      const pixels = [start];
      seen[start] = 1;
      let edge = false;
      for (let i = 0; i < pixels.length; i++) {
        const x = pixels[i] % width;
        const y = (pixels[i] - x) / width;
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edge = true;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((!dx && !dy) || (!diagonal && dx && dy)) continue;
            const nx = x + dx;
            const ny = y + dy;
            const n = ny * width + nx;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[n] || mask[n] !== value) continue;
            seen[n] = 1;
            pixels.push(n);
          }
        }
      }
      found.push({ pixels, edge });
    }
    return found;
  }

  /** เติมรูเล็ก ๆ ตรงจุดตัดของเส้นแปลง (รูใหญ่คือที่ดินอื่น คงไว้) */
  function fillHoles(mask, width, height, maxPixels, excluded) {
    const out = mask.slice();
    for (const hole of regions(mask, width, height, 0, false)) {
      if (hole.edge || hole.pixels.length > maxPixels) continue;
      for (const p of hole.pixels) if (!excluded || !excluded[p]) out[p] = 1;
    }
    return out;
  }

  const countPieces = (mask, width, height, minPixels) =>
    regions(mask, width, height, 1, true).filter((r) => r.pixels.length >= minPixels).length;

  /** เส้นรอบนอก (และรอบรู) เป็นวงปิดบนมุมพิกเซล */
  function outline(mask, width, height) {
    const w = width + 1;
    const next = new Map(); // จุดเริ่ม -> จุดปลายของขอบที่ยังไม่ได้ใช้
    const add = (a, b) => (next.has(a) ? next.get(a).push(b) : next.set(a, [b]));
    const at = (x, y) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!mask[y * width + x]) continue;
        const c = y * w + x;
        if (!at(x, y - 1)) add(c, c + 1);
        if (!at(x + 1, y)) add(c + 1, c + 1 + w);
        if (!at(x, y + 1)) add(c + 1 + w, c + w);
        if (!at(x - 1, y)) add(c + w, c);
      }
    }
    const loops = [];
    for (const [start, ends] of next) {
      while (ends.length) {
        const loop = [start];
        let p = ends.pop();
        while (p !== start) {
          loop.push(p);
          p = next.get(p).pop();
        }
        loops.push(loop.map((i) => [i % w, Math.floor(i / w)]));
      }
    }
    return loops;
  }

  /** Douglas-Peucker สำหรับวงปิด: ลดขั้นบันไดของพิกเซล คลาดจากเดิมไม่เกิน tolerance */
  function simplify(loop, tolerance) {
    if (loop.length < 4) return loop;
    const points = [...loop, loop[0]];
    const keep = new Uint8Array(points.length);
    let far = 0;
    for (let i = 1; i < loop.length; i++) {
      if (Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]) > Math.hypot(loop[far][0] - loop[0][0], loop[far][1] - loop[0][1])) far = i;
    }
    keep[0] = keep[far] = keep[points.length - 1] = 1;
    const stack = [[0, far], [far, points.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      const [ax, ay] = points[a];
      const dx = points[b][0] - ax;
      const dy = points[b][1] - ay;
      const length = Math.hypot(dx, dy) || 1;
      let worst = 0;
      let distance = tolerance;
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs(dy * (points[i][0] - ax) - dx * (points[i][1] - ay)) / length;
        if (d > distance) {
          distance = d;
          worst = i;
        }
      }
      if (worst) {
        keep[worst] = 1;
        stack.push([a, worst], [worst, b]);
      }
    }
    return points.filter((_, i) => keep[i]).slice(0, -1);
  }

  const api = { compose, close, fillHoles, countPieces, outline, simplify, dilate: (m, w, h, r) => morph(m, w, h, r, 1) };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandUnify = api;
})(this);
