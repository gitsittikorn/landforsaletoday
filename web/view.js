// การเลือกกลุ่มและพารามิเตอร์ URL (ฟังก์ชันล้วน ใช้ทั้งในเบราว์เซอร์และ Node)
(function (root) {
  'use strict';
  const PRESETS = [
    { id: 'big', name: 'แปลงใหญ่', groups: ['A'] },
    { id: 'small', name: 'แปลงเล็ก', groups: ['B'] },
    { id: 'sale', name: 'แปลงใหญ่ + แปลงเล็ก', groups: ['A', 'B'] },
    { id: 'all', name: 'แสดงทั้งหมด', groups: ['A', 'B', 'D', 'C'] },
  ];

  /** ?groups=A,B หรือ ?preset=all และมุมมอง ?c=lat,lon&z=17 (ค่าเริ่มต้น: แปลงใหญ่) */
  function parseView(search, available) {
    const q = new URLSearchParams(search);
    let groups = null;
    if (q.has('groups')) {
      groups = q.get('groups').split(',').map((g) => g.trim().toUpperCase()).filter((g) => available.includes(g));
      if (!groups.length && q.get('groups').trim()) groups = null; // ค่าที่ไม่รู้จักทั้งหมด
    } else if (q.has('preset')) {
      const preset = PRESETS.find((p) => p.id === q.get('preset'));
      // "แสดงทั้งหมด" รวมกลุ่มที่สร้างเพิ่มด้วย
      if (preset) groups = preset.id === 'all' ? available : preset.groups.filter((g) => available.includes(g));
    }
    if (!groups) groups = available.includes('A') ? ['A'] : available.slice(0, 1);

    const c = (q.get('c') || '').split(',').map(Number);
    const z = Number(q.get('z'));
    const valid = c.length === 2 && c.every(Number.isFinite) && Math.abs(c[0]) <= 90 && Math.abs(c[1]) <= 180 && z >= 3 && z <= 21;
    return { groups: available.filter((g) => groups.includes(g)), center: valid ? c : null, zoom: valid ? z : null, unified: q.get('unified') === '1', access: q.get('access') === '1' };
  }

  function buildQuery(groups, center, zoom, unified, access) {
    let query = '?groups=' + groups.join(',') + (unified ? '&unified=1' : '') + (access ? '&access=1' : '');
    if (center) query += '&c=' + center[0].toFixed(6) + ',' + center[1].toFixed(6) + '&z=' + zoom;
    return query;
  }

  /** จุดอยู่ในวงปิดหรือไม่: ring = [[lat, lon], ...] */
  function insideRing(lat, lon, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[i], [c, d] = ring[j];
      if (a > lat !== c > lat && lon < b + ((lat - a) / (c - a)) * (d - b)) inside = !inside;
    }
    return inside;
  }

  /** ดันหมุดที่ซ้อนกันออกจากกัน: points = [{x, y, size}] หน่วยพิกเซล คืนตำแหน่งใหม่ตามลำดับเดิม */
  function spread(points, gap = 2) {
    const out = points.map((p) => ({ x: p.x, y: p.y }));
    for (let round = 0; round < 200; round++) {
      let moved = false;
      for (let i = 0; i < out.length; i++) {
        for (let j = i + 1; j < out.length; j++) {
          const need = (points[i].size + points[j].size) / 2 + gap;
          let dx = out[j].x - out[i].x, dy = out[j].y - out[i].y;
          let d = Math.hypot(dx, dy);
          if (d >= need - 0.01) continue;
          if (d < 0.01) { dx = 1; dy = 0; d = 1; } // ตำแหน่งเดียวกันพอดี
          const push = (need - Math.min(d, need)) / 2;
          out[i].x -= (dx / d) * push; out[i].y -= (dy / d) * push;
          out[j].x += (dx / d) * push; out[j].y += (dy / d) * push;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return out;
  }

  const api = { PRESETS, parseView, buildQuery, spread, insideRing };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandView = api;
})(this);
