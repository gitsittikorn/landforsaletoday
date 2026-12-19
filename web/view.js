// การเลือกกลุ่มและพารามิเตอร์ URL (ฟังก์ชันล้วน ใช้ทั้งในเบราว์เซอร์และ Node)
(function (root) {
  'use strict';
  const PRESETS = [
    { id: 'big', name: 'เฉพาะแปลงใหญ่', groups: ['A'] },
    { id: 'small', name: 'เฉพาะแปลงเล็ก', groups: ['B'] },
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
      if (preset) groups = preset.groups.filter((g) => available.includes(g));
    }
    if (!groups) groups = available.includes('A') ? ['A'] : available.slice(0, 1);

    const c = (q.get('c') || '').split(',').map(Number);
    const z = Number(q.get('z'));
    const valid = c.length === 2 && c.every(Number.isFinite) && Math.abs(c[0]) <= 90 && Math.abs(c[1]) <= 180 && z >= 3 && z <= 21;
    return { groups: available.filter((g) => groups.includes(g)), center: valid ? c : null, zoom: valid ? z : null, unified: q.get('unified') === '1' };
  }

  function buildQuery(groups, center, zoom, unified) {
    let query = '?groups=' + groups.join(',') + (unified ? '&unified=1' : '');
    if (center) query += '&c=' + center[0].toFixed(6) + ',' + center[1].toFixed(6) + '&z=' + zoom;
    return query;
  }

  const api = { PRESETS, parseView, buildQuery };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandView = api;
})(this);
