// ระยะของรูปหลายเหลี่ยมพิกัดจริง หน่วยเมตร (ฟังก์ชันล้วน ใช้ทั้งในเบราว์เซอร์และ Node)
(function (root) {
  'use strict';
  const SIDES = ['north', 'south', 'east', 'west'];

  /**
   * @param ring [[lat, lon], ...] เส้นรอบนอกของผืนที่ดิน (ไม่ต้องซ้ำจุดแรก)
   * @returns {
   *   area: ตร.ม.,
   *   sides: { north|south|east|west: { meters, edges: [[a, b]], label: [lat, lon] } },
   *   length: ระยะจากปลายถึงปลายตามแกนยาวของแปลง { meters, line: [a, b], guides: [[ปลายเส้น, จุดขอบ], ...] },
   *   width: ช่วงกว้างที่สุดภายในผืน วัดตั้งฉากกับแกนยาว { meters, line: [a, b] }
   *   (แกนยาว = ด้านยาวของสี่เหลี่ยมที่เล็กที่สุดที่ครอบแปลง)
   * }
   */
  function measure(ring) {
    const [lat0, lon0] = ring[0];
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110574;
    const toLatLon = ([x, y]) => [lat0 + y / ky, lon0 + x / kx];
    let points = ring.map(([lat, lon]) => [(lon - lon0) * kx, (lat - lat0) * ky]);
    const twice = points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length];
      return sum + x * ny - nx * y;
    }, 0);
    if (twice < 0) points = points.reverse(); // ให้วนทวนเข็ม: ด้านนอกอยู่ขวามือของทิศเดิน

    // แต่ละขอบนับเป็นด้านตามทิศที่ขอบนั้นหันออก
    const sides = Object.fromEntries(SIDES.map((s) => [s, { meters: 0, edges: [], label: null, longest: 0 }]));
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const meters = Math.hypot(dx, dy);
      if (!meters) return;
      const side = sides[Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? 'east' : 'west') : dx < 0 ? 'north' : 'south'];
      side.meters += meters;
      side.edges.push([toLatLon(a), toLatLon(b)]);
      if (meters > side.longest) {
        side.longest = meters;
        side.label = toLatLon([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      }
    });
    for (const side of Object.values(sides)) delete side.longest;

    // หาแกนยาว: ลองทุกมุมทีละ 0.25 องศา เลือกมุมที่กรอบครอบมีพื้นที่น้อยที่สุด
    let best = null;
    for (let step = 0; step < 720; step++) {
      const angle = (step * Math.PI) / 720;
      const c = Math.cos(angle), s = Math.sin(angle);
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [x, y] of points) {
        const a = x * c + y * s, b = y * c - x * s;
        a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
      }
      const box = (a1 - a0) * (b1 - b0);
      if (!best || box < best.box - 1e-6) best = { box, u: a1 - a0 >= b1 - b0 ? [c, s] : [-s, c] };
    }
    const [ux, uy] = best.u;
    const local = points.map(([x, y]) => [x * ux + y * uy, y * ux - x * uy]); // [ตามแกนยาว, ขวางแกน]
    const world = (a, b) => toLatLon([a * ux - b * uy, a * uy + b * ux]);
    const first = local.reduce((p, q) => (q[0] < p[0] ? q : p));
    const last = local.reduce((p, q) => (q[0] > p[0] ? q : p));

    // เส้นความยาววางผ่านจุดศูนย์กลางของพื้นที่ มีเส้นประโยงไปถึงปลายแปลง
    const middle = local.reduce((sum, [a, b], i) => {
      const [c, d] = local[(i + 1) % local.length];
      return sum + (b + d) * (a * d - c * b);
    }, 0) / (3 * Math.abs(twice));

    // ช่วงกว้างสุด: ตัดขวางที่ทุกจุดมุม แล้วเลือกช่วงที่อยู่ในพื้นที่ซึ่งยาวที่สุด
    let widest = { meters: 0, at: first[0], from: first[1], to: first[1] };
    for (const [corner] of local) {
      for (const at of [corner - 0.001, corner + 0.001]) {
        const hits = [];
        local.forEach(([a, b], i) => {
          const [c, d] = local[(i + 1) % local.length];
          if (a > at !== c > at) hits.push(b + ((at - a) / (c - a)) * (d - b));
        });
        hits.sort((p, q) => p - q);
        for (let i = 0; i + 1 < hits.length; i += 2) {
          if (hits[i + 1] - hits[i] > widest.meters) widest = { meters: hits[i + 1] - hits[i], at, from: hits[i], to: hits[i + 1] };
        }
      }
    }

    return {
      area: Math.abs(twice) / 2,
      sides,
      length: {
        meters: last[0] - first[0],
        line: [world(first[0], middle), world(last[0], middle)],
        guides: [first, last].map(([a, b]) => [world(a, middle), world(a, b)]),
      },
      width: { meters: widest.meters, line: [world(widest.at, widest.from), world(widest.at, widest.to)] },
    };
  }

  const api = { SIDES, measure };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandMeasure = api;
})(this);
