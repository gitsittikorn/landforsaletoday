// จัดตำแหน่งป้ายและเส้นบอกระยะเพื่อการแสดงผล เก็บเป็น "ระยะเลื่อน" แยกจากจุดวัดจริง
// จึงไม่เปลี่ยนพิกัดหรือตัวเลขระยะ (ส่วนฟังก์ชันล้วนใช้ได้ใน Node)
(function (root) {
  'use strict';
  const STORAGE_KEY = 'landmap.offsets';
  const DRAG_PIXELS = 4; // ขยับน้อยกว่านี้ถือว่าเป็นการคลิก

  const shift = (point, offset) => (offset ? [point[0] + offset[0], point[1] + offset[1]] : point);
  /** เลื่อนทุกจุด รองรับทั้งเส้นเดียวและหลายเส้น */
  const shiftAll = (points, offset) => (typeof points[0]?.[0] === 'number' ? points.map((p) => shift(p, offset)) : points.map((list) => shiftAll(list, offset)));

  function parse(raw) {
    try {
      return new Map(Object.entries(JSON.parse(raw).offsets).filter(([, v]) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)));
    } catch {
      return new Map();
    }
  }

  function createStore(storage) {
    let raw = null;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch {} // อ่านไม่ได้: ใช้ตำแหน่งเริ่มต้น
    const offsets = parse(raw);
    const listeners = [];
    const save = () => {
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, offsets: Object.fromEntries(offsets) }));
      } catch {} // บันทึกไม่ได้: ใช้ได้จนกว่าจะปิดหน้า
      listeners.forEach((listener) => listener());
    };
    return {
      get: (key) => offsets.get(key),
      set: (key, offset) => void offsets.set(key, offset),
      save,
      /** ล้างเฉพาะคีย์ที่ขึ้นต้นด้วย prefix */
      drop(prefix) {
        for (const key of [...offsets.keys()]) if (key.startsWith(prefix)) offsets.delete(key);
        save();
      },
      reset() {
        offsets.clear();
        save();
      },
      size: () => offsets.size,
      onChange: (listener) => listeners.push(listener),
    };
  }

  /** ส่วนที่ใช้กับแผนที่ Leaflet */
  function init(map, L, suffix = '') {
    const store = createStore({ getItem: (k) => localStorage.getItem(k + suffix), setItem: (k, v) => localStorage.setItem(k + suffix, v) });
    const tie = (group, pane) => L.polyline([], { pane, color: '#fff', weight: 1.5, dashArray: '3 4', interactive: false, className: 'move-tie' }).addTo(group);
    const differs = (a, b) => a[0] !== b[0] || a[1] !== b[1];

    /** ลากเส้น (แตะหรือเมาส์) เพื่อเลื่อนการแสดงผล ไม่ให้แผนที่เลื่อนตาม */
    function drag(path, key, onMove) {
      const element = path.getElement();
      if (!element) return;
      element.classList.add('movable');
      element.addEventListener('pointerdown', (down) => {
        if (down.button > 0) return;
        down.preventDefault();
        down.stopPropagation();
        map.dragging.disable();
        const start = map.mouseEventToLatLng(down);
        const base = store.get(key) ?? [0, 0];
        let moved = false;
        const move = (e) => {
          if (e.pointerId !== down.pointerId) return;
          if (!moved && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < DRAG_PIXELS) return;
          moved = true;
          const now = map.mouseEventToLatLng(e);
          store.set(key, [base[0] + now.lat - start.lat, base[1] + now.lng - start.lng]);
          onMove();
        };
        const up = (e) => {
          if (e.pointerId !== down.pointerId) return;
          document.removeEventListener('pointermove', move);
          document.removeEventListener('pointerup', up);
          document.removeEventListener('pointercancel', up);
          map.dragging.enable();
          if (!moved) return;
          store.save();
          // การปล่อยหลังลากไม่นับเป็นคลิก
          const swallow = (click) => click.stopPropagation();
          window.addEventListener('click', swallow, true);
          setTimeout(() => window.removeEventListener('click', swallow, true), 50);
        };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
        document.addEventListener('pointercancel', up);
      });
    }

    /**
     * ป้ายที่ลากได้ อยู่ที่ anchor() บวกระยะเลื่อนของตัวเอง มีเส้นประโยงกลับเมื่อย้ายออกมา
     */
    function label({ group, key, anchor, icon, pane = 'markerPane', zIndexOffset = 0, movable = true }) {
      const leader = tie(group, pane === 'markerPane' ? 'overlayPane' : pane);
      const marker = L.marker(anchor(), { pane, icon, zIndexOffset, draggable: movable, interactive: movable, keyboard: false, riseOnHover: true }).addTo(group);
      const lead = () => leader.setLatLngs(store.get(key) ? [anchor(), shift(anchor(), store.get(key))] : []);
      const update = () => {
        marker.setLatLng(shift(anchor(), store.get(key)));
        lead();
      };
      marker.on('drag', () => {
        const at = marker.getLatLng(), from = anchor();
        store.set(key, [at.lat - from[0], at.lng - from[1]]);
        lead();
      });
      marker.on('dragend', () => store.save());
      update();
      return { marker, update, remove: () => (marker.remove(), leader.remove()) };
    }

    /**
     * เส้นบอกระยะที่ลากทั้งชุดได้
     * lines: [{ points, options }] เส้นที่เลื่อนตาม (เส้นแรกใช้เป็นพื้นที่ลาก)
     * ties: [[จุดจริง, จุดบนเส้น]] เส้นประจากจุดจริงไปยังจุดบนเส้นที่เลื่อนแล้ว
     */
    function bar({ group, key, lines, ties = [], onUpdate, pane }) {
      const where = pane ? { pane } : {};
      const layers = lines.map(({ options }) => L.polyline([], { interactive: false, ...where, ...options }).addTo(group));
      const hit = L.polyline([], { weight: 18, opacity: 0, className: 'measure-hit', ...where }).addTo(group);
      const leaders = tie(group, pane ?? 'overlayPane');
      const update = () => {
        const offset = store.get(key);
        layers.forEach((layer, i) => layer.setLatLngs(shiftAll(lines[i].points, offset)));
        hit.setLatLngs(shiftAll(lines[0].points, offset));
        leaders.setLatLngs(ties.map(([from, to]) => [from, shift(to, offset)]).filter(([a, b]) => differs(a, b)));
        onUpdate?.();
      };
      update();
      drag(hit, key, update);
      return { update };
    }

    return { ...store, offset: store.get, drag, label, bar };
  }

  const api = { shift, shiftAll, parse, createStore, init };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandMove = api;
})(this);
