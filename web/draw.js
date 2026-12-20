// ข้อมูลของเครื่องมือบนแผนที่: ระยะจากพิกัดจริง ประวัติ Undo/Redo และข้อความหลายภาษา (ฟังก์ชันล้วน)
(function (root) {
  'use strict';
  const LANGS = ['th', 'zh', 'en'];
  const EARTH = 6371008.8; // รัศมีเฉลี่ยของโลก (เมตร)
  const HISTORY = 100;
  const DEFAULT_STYLE = { size: 14, color: '#16251f', bg: '#ffffff', opacity: 0.9 };

  /** ระยะตามผิวโลกระหว่าง [lat, lon] สองจุด หน่วยเมตร (haversine) */
  function distance([lat1, lon1], [lat2, lon2]) {
    const rad = Math.PI / 180;
    const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
    return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  const segments = (points) => points.slice(1).map((p, i) => distance(points[i], p));
  const total = (points) => segments(points).reduce((sum, m) => sum + m, 0);
  const formatMeters = (m) => m.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
  const isColor = (c) => /^#[0-9a-f]{6}$/i.test(c);
  const clamp = (v, low, high, fallback) => (Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : fallback);

  // ขนาดกล่องข้อความเป็นพิกเซลบนจอ (ไม่กำหนด = ปรับตามข้อความ)
  const BOX = { w: [40, 800], h: [24, 600] };
  const boxSize = (axis, value) => Math.round(Math.min(BOX[axis][1], Math.max(BOX[axis][0], value)));

  /** ตรวจรายการจาก LocalStorage คืน null เมื่อเสียจนใช้ไม่ได้ */
  function cleanItem(item) {
    if (!item || typeof item.id !== 'string') return null;
    if (item.type === 'line' || item.type === 'polyline') {
      const points = item.points;
      const enough = Array.isArray(points) && (item.type === 'line' ? points.length === 2 : points.length >= 2);
      return enough && points.every(isPoint) ? { id: item.id, type: item.type, points } : null;
    }
    if (item.type !== 'text' || !isPoint(item.at)) return null;
    const text = Object.fromEntries(LANGS.map((l) => [l, typeof item.text?.[l] === 'string' ? item.text[l] : '']));
    if (!LANGS.some((l) => text[l])) return null;
    // src: ข้อความไทยที่คำแปลนั้นแปลมา เก็บเฉพาะคำแปลที่ยังไม่อัปเดต
    const src = Object.fromEntries(['zh', 'en'].filter((l) => text[l] && typeof item.src?.[l] === 'string').map((l) => [l, item.src[l]]));
    return {
      id: item.id, type: 'text', at: item.at, text,
      ...(Object.keys(src).length && { src }),
      auto: { zh: item.auto?.zh === true, en: item.auto?.en === true },
      size: clamp(item.size, 10, 48, DEFAULT_STYLE.size),
      color: isColor(item.color) ? item.color : DEFAULT_STYLE.color,
      bg: isColor(item.bg) ? item.bg : DEFAULT_STYLE.bg,
      opacity: clamp(item.opacity, 0, 1, DEFAULT_STYLE.opacity),
      ...(Number.isFinite(item.w) && { w: boxSize('w', item.w) }),
      ...(Number.isFinite(item.h) && { h: boxSize('h', item.h) }),
    };
  }

  function parse(raw) {
    try {
      const saved = JSON.parse(raw);
      return { visible: saved.visible !== false, items: saved.items.map(cleanItem).filter(Boolean) };
    } catch {
      return { visible: true, items: [] };
    }
  }
  const serialize = (visible, items) => JSON.stringify({ v: 1, visible, items });

  /** ข้อความตามภาษาที่เลือก ไม่มีคำแปลให้แสดงต้นฉบับ (ไทยก่อน) */
  const textFor = (item, lang) => item.text[lang] || item.text.th || item.text.zh || item.text.en;

  /** ภาษาที่ต้องแปลจากข้อความไทย: ช่องว่างเท่านั้น (ช่องที่กรอกเองไม่ถูกทับ) */
  const missing = (item) => (item.text.th ? ['zh', 'en'].filter((l) => !item.text[l]) : []);

  /** มีคำแปลที่แปลจากข้อความไทยรุ่นก่อนหรือไม่ (basis = ข้อความไทยของคำแปลแต่ละภาษา) */
  const isStale = (text, basis) => Boolean(text.th) && ['zh', 'en'].some((l) => text[l] && basis[l] !== text.th);

  /**
   * ข้อความที่จะบันทึก: คำแปลอัตโนมัติที่ล้าสมัยถูกล้างเพื่อแปลใหม่
   * คำแปลที่แก้เองคงไว้ และจำต้นฉบับเดิมเพื่อแสดงว่ายังไม่อัปเดต
   */
  function settle(text, auto, basis) {
    const next = { text: { ...text }, auto: {} }, src = {};
    for (const l of ['zh', 'en']) {
      const old = Boolean(text.th && text[l]) && basis[l] !== text.th;
      if (old && auto[l]) next.text[l] = '';
      else if (old) src[l] = basis[l];
      next.auto[l] = Boolean(next.text[l]) && auto[l];
    }
    return Object.keys(src).length ? { ...next, src } : next;
  }

  /** ใส่คำแปลอัตโนมัติ เฉพาะเมื่อต้นฉบับยังตรงกับที่ส่งแปลและช่องยังว่าง */
  function withTranslation(item, source, result) {
    if (item.type !== 'text' || item.text.th !== source) return item;
    const wanted = missing(item).filter((l) => typeof result[l] === 'string' && result[l]);
    if (!wanted.length) return item;
    const text = { ...item.text }, auto = { ...item.auto };
    for (const l of wanted) [text[l], auto[l]] = [result[l], true];
    return { ...item, text, auto };
  }

  /** ประวัติของรายการทั้งหมด ทุกการแก้ไขสร้างชุดใหม่ (ห้ามแก้รายการเดิมในที่) */
  function createHistory(initial = []) {
    let past = [], present = initial, future = [];
    return {
      items: () => present,
      commit(next) {
        past = [...past, present].slice(-HISTORY);
        present = next;
        future = [];
      },
      undo() {
        if (!past.length) return false;
        future.push(present);
        present = past.pop();
        return true;
      },
      redo() {
        if (!future.length) return false;
        past.push(present);
        present = future.pop();
        return true;
      },
      canUndo: () => past.length > 0,
      canRedo: () => future.length > 0,
      /** ปรับทุกชุดในประวัติโดยไม่นับเป็นการแก้ไข (ใช้กับคำแปลที่เพิ่งได้รับ) */
      patch(change) {
        past = past.map((list) => list.map(change));
        present = present.map(change);
        future = future.map((list) => list.map(change));
      },
    };
  }

  const api = { LANGS, DEFAULT_STYLE, boxSize, distance, segments, total, formatMeters, parse, serialize, textFor, missing, isStale, settle, withTranslation, createHistory };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandDraw = api;
})(this);
