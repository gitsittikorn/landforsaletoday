// ลำดับการซ้อนของวัตถุบนแผนที่ (ป้ายระยะ เส้นวัด กล่องข้อความ) ใช้ลำดับเดียวกันทุกประเภท
// ส่วนแรกเป็นฟังก์ชันล้วน ส่วน init ผูกกับแผนที่ Leaflet: วัตถุแต่ละชิ้นมีชั้น (pane) ของตัวเอง เรียงด้วย z-index
// การจัดลำดับเปลี่ยนเฉพาะ z-index ไม่แตะพิกัดหรือระยะ
(function (root) {
  'use strict';
  const STORAGE_KEY = 'landmap.layers';
  const OPS = ['front', 'forward', 'backward', 'back'];

  /** order: id จากหลังสุดไปหน้าสุด present: id ที่มีอยู่บนแผนที่ตอนนี้ (id ที่ไม่ได้แสดงอยู่คงตำแหน่งไว้) */
  function reorder(order, id, op, present = new Set(order)) {
    const i = order.indexOf(id);
    if (i < 0 || !OPS.includes(op)) return order;
    const rest = order.filter((x) => x !== id);
    if (op === 'front') return [...rest, id];
    if (op === 'back') return [id, ...rest];
    if (op === 'forward') {
      const j = order.findIndex((x, k) => k > i && present.has(x));
      return j < 0 ? order : [...order.slice(0, i), ...order.slice(i + 1, j + 1), id, ...order.slice(j + 1)];
    }
    let j = -1;
    for (let k = i - 1; k >= 0; k--) if (present.has(order[k])) { j = k; break; }
    return j < 0 ? order : [...order.slice(0, j), id, ...order.slice(j, i), ...order.slice(i + 1)];
  }

  /** ย้ายไปอยู่หน้า/หลังวัตถุอื่น (ลากวาง) */
  function place(order, id, target, after) {
    if (id === target || !order.includes(id) || !order.includes(target)) return order;
    const rest = order.filter((x) => x !== id);
    const at = rest.indexOf(target) + (after ? 1 : 0);
    return [...rest.slice(0, at), id, ...rest.slice(at)];
  }

  const strings = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.length <= 80))].slice(0, 2000) : []);
  function parse(raw) {
    try {
      const saved = JSON.parse(raw);
      return { order: strings(saved.order), hidden: strings(saved.hidden), locked: strings(saved.locked) };
    } catch {
      return { order: [], hidden: [], locked: [] };
    }
  }
  const serialize = (state) => JSON.stringify({ v: 1, order: state.order, hidden: [...state.hidden], locked: [...state.locked] });

  /** ส่วนที่ใช้กับแผนที่ Leaflet */
  function init(map, L, suffix = '') {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY + suffix);
    } catch {} // อ่านไม่ได้: เริ่มจากว่าง
    const saved = parse(raw);
    let order = saved.order;
    const hidden = new Set(saved.hidden), locked = new Set(saved.locked);
    const sources = new Map(); // ชื่อแหล่ง -> [{ id, name }]
    const onList = [], onState = [];

    const container = map.createPane('objects');
    container.style.zIndex = 620; // ต่ำกว่าจุดจับ (640) และป๊อปอัป
    const paneName = (id) => 'obj-' + id.replace(/[^A-Za-z0-9_-]/g, '_');
    const present = () => new Set([...sources.values()].flatMap((list) => list.map((e) => e.id)));
    const entries = () => [...sources.values()].flat();

    function save() {
      try {
        localStorage.setItem(STORAGE_KEY + suffix, serialize({ order, hidden, locked }));
      } catch {}
    }
    function apply() {
      order.forEach((id, i) => {
        const pane = map.getPane(paneName(id));
        if (!pane) return;
        pane.style.zIndex = i + 1;
        pane.style.display = hidden.has(id) ? 'none' : '';
        pane.classList.toggle('layer-locked', locked.has(id));
      });
    }
    function pane(id) {
      const name = paneName(id);
      let el = map.getPane(name);
      if (!el) {
        el = map.createPane(name, container);
        el.dataset.layer = id;
        el.dataset.name = name;
        if (!order.includes(id)) order = [...order, id];
      }
      apply();
      return name;
    }
    const changed = () => {
      apply();
      save();
      for (const f of onState) f();
    };

    return {
      pane,
      /** แหล่งหนึ่งแจ้งรายการวัตถุทั้งหมดของตน (เรียกใหม่ทุกครั้งที่วาดใหม่) */
      set(source, list) {
        sources.set(source, list);
        const now = present();
        for (const { id } of list) if (!order.includes(id)) order = [...order, id];
        // วัตถุที่ถูกลบแล้วถูกตัดทิ้งหลังแหล่งของมันแจ้งรายการแล้วเท่านั้น (ตอนเริ่มหน้ายังไม่ครบทุกแหล่ง)
        // ป้ายระยะไม่ถูกตัด: ปิดแล้วเปิดใหม่ต้องกลับที่เดิม
        const stale = (id) => id.startsWith('item:') && sources.has('tools') && !now.has(id);
        order = order.filter((id) => !stale(id));
        for (const set of [hidden, locked]) for (const id of [...set]) if (stale(id)) set.delete(id);
        for (const el of [...container.children]) {
          if (stale(el.dataset.layer)) {
            el.remove();
            delete map._panes[el.dataset.name];
          }
        }
        apply();
        save();
        for (const f of onList) f();
      },
      /** รายการวัตถุที่มีอยู่ เรียงจากหน้าสุดไปหลังสุด */
      list() {
        const byId = new Map(entries().map((e) => [e.id, e]));
        return order.filter((id) => byId.has(id)).reverse().map((id) => ({ ...byId.get(id), hidden: hidden.has(id), locked: locked.has(id) }));
      },
      move(id, op) {
        order = reorder(order, id, op, present());
        changed();
      },
      drop(id, target, after) {
        order = place(order, id, target, after);
        changed();
      },
      setHidden(id, on) {
        hidden[on ? 'add' : 'delete'](id);
        changed();
      },
      setLocked(id, on) {
        locked[on ? 'add' : 'delete'](id);
        changed();
      },
      paneName,
      isHidden: (id) => hidden.has(id),
      isLocked: (id) => locked.has(id),
      /** รายการที่เปลี่ยน (ซ้อนทับ ซ่อน ล็อก) */
      onState: (f) => onState.push(f),
      onList: (f) => onList.push(f),
    };
  }

  const api = { OPS, reorder, place, parse, serialize, init };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandLayers = api;
})(this);
