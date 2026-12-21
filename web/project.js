// โครงสร้างข้อมูลโครงการ (ฟังก์ชันล้วน ใช้ทั้งในเบราว์เซอร์ Worker และ Node)
// project = ข้อมูลที่แก้ไขได้ (กลุ่ม แปลง ทางเชื่อม)  assets = ภาพแผนที่ (สีแปลงและเส้นแปลง)
(function (root) {
  'use strict';
  const SCHEMA = 1;
  const DEFAULT_ID = 'default';
  const DEED_LABEL = 'พื้นที่ตามโฉนด';
  const DEFAULT_NAME = 'โครงการปัจจุบัน';

  const STATUSES = ['sale', 'reserved', 'sold', 'notForSale'];
  // ชุดสีเดียวกับตอนระบายสีแปลง (src/export.js)
  const COLORS = ['#f9a825', '#1e88e5', '#8e24aa', '#00acc1', '#43a047', '#e53935', '#d81b60', '#6d4c41'];
  const UNSOLD_COLOR = '#d9d9d9';
  const empty = () => ({ project: { schema: SCHEMA, groups: [], parcels: [], splitLines: [] }, assets: { fills: {}, tiles: [] } });

  /** ชุดข้อมูลแผนที่เดิม (dist/data/*.json) -> โครงสร้างโครงการ โฉนดที่แบ่งขายรวมเป็นแปลงเดียวหลายส่วน */
  function fromBundle(bundle) {
    const fills = {};
    const parcels = new Map();
    bundle.units.forEach((unit, index) => {
      const { parcelNo, order, subdistrict, googleMapsUrl, fill, ...part } = unit;
      if (!parcels.has(parcelNo)) {
        const deed = part.details.find(([label]) => label === DEED_LABEL);
        parcels.set(parcelNo, { parcelNo, order, subdistrict, googleMapsUrl, deedTenths: deed ? deed[1] : part.tenths, parts: [] });
      }
      const key = fill ? 'f' + index : null;
      if (fill) fills[key] = fill;
      parcels.get(parcelNo).parts.push({ ...part, fill: key });
    });
    return {
      project: {
        schema: SCHEMA,
        groups: bundle.groups,
        parcels: [...parcels.values()],
        splitLines: bundle.splitLines,
        ...(bundle.accessLink && { accessLink: bundle.accessLink }),
      },
      assets: { fills, tiles: bundle.tiles },
    };
  }

  /** โครงสร้างโครงการ -> รูปแบบที่หน้าแผนที่ใช้แสดงผล */
  function toBundle(project, assets) {
    const groups = new Map(project.groups.map((g) => [g.id, g]));
    const units = project.parcels.flatMap(({ parts, deedTenths, ...parcel }) =>
      parts.map(({ fill, ...part }) => {
        const unit = { ...parcel, ...part, ...(fill && { fill: assets.fills[fill] }) };
        const group = groups.get(part.group);
        // กลุ่มที่ยังไม่เคยแก้ไข: ใช้ค่าเดิมของแปลงทุกค่า
        const price = part.price ?? group?.price; // ราคาต่อไร่: รายแปลงมาก่อนราคากลุ่ม
        if (price !== undefined) unit.price = price;
        if (!group?.color && !group?.status) return unit;
        const offered = group.status ? group.status !== 'notForSale' : group.offered !== false;
        const color = group.color ?? (!offered ? UNSOLD_COLOR
          : part.color === UNSOLD_COLOR ? COLORS[(parcel.order - 1) % COLORS.length] : part.color);
        // recolor = ภาพสีเดิมไม่ตรงกับสีใหม่ ให้หน้าเว็บระบายใหม่
        return { ...unit, offered, color, ...(color !== part.color && unit.fill && { recolor: true }) };
      }));
    return {
      groups: project.groups,
      units,
      splitLines: project.splitLines,
      tiles: assets.tiles,
      ...(project.accessLink && { accessLink: project.accessLink }),
      ...(project.presets && { presets: project.presets }),
    };
  }

  // ----- ราคา -----
  const RAI = 4000; // หน่วย 0.1 ตารางวา
  /**
   * พื้นที่และมูลค่าที่เสนอขาย แยกตามสถานะ นับแต่ละส่วนครั้งเดียว ไม่รวมส่วนที่ไม่เสนอขาย
   * ขายบางส่วน: saleTenths คือเนื้อที่ที่เสนอขายของส่วนนั้น
   */
  function summarize(units, statusOf) {
    const result = {};
    for (const key of ['sale', 'reserved', 'sold']) result[key] = { count: 0, tenths: 0, value: 0, unpriced: 0 };
    for (const u of units) {
      if (!u.offered) continue;
      const bucket = result[statusOf(u.group)] ?? result.sale;
      const tenths = u.saleTenths ?? u.tenths;
      bucket.count++;
      bucket.tenths += tenths;
      if (u.price === undefined) bucket.unpriced++;
      else bucket.value += Math.round((u.price * tenths) / RAI);
    }
    return result;
  }

  // ----- เผยแพร่ไปเว็บ public -----
  const MARGIN = 0.0015;
  /** ชุดข้อมูล public จากข้อมูลที่แสดงอยู่: เฉพาะกลุ่มที่เลือก ไม่มีราคาเว้นแต่เปิดไว้ */
  function toPublic(bundle, { groupIds, showPrice = false }) {
    const include = new Set(groupIds);
    const units = bundle.units.filter((u) => include.has(u.group)).map(({ recolor, extraGroups, price, saleTenths, ...u }) => ({
      ...u,
      details: u.offered ? u.details.filter(([label]) => label !== 'พื้นที่คงเหลือ') : u.details,
      ...(showPrice && price !== undefined && { price }),
      ...(showPrice && saleTenths !== undefined && { saleTenths }),
    }));
    // เก็บเฉพาะภาพเส้นแปลงรอบพื้นที่ที่แสดงจริง
    const areas = units.filter((u) => u.fill).map((u) => u.fill.bounds);
    const points = bundle.accessLink?.rings.flat() ?? [];
    if (points.length) {
      const lats = points.map((p) => p[0]), lons = points.map((p) => p[1]);
      areas.push([[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]]);
    }
    const tiles = bundle.tiles.filter(({ bbox: [w, s, e, n] }) => areas.some(([[south, west], [north, east]]) =>
      e >= west - MARGIN && w <= east + MARGIN && n >= south - MARGIN && s <= north + MARGIN));
    const presets = bundle.presets?.filter((p) => p.groups.every((id) => include.has(id)));
    return {
      build: 'public',
      groups: bundle.groups.filter((g) => include.has(g.id)).map(({ id, name, names, offered, status }) =>
        ({ id, name, ...(names && { names }), offered: offered !== false, ...(status && { status }) })),
      units,
      ...(bundle.accessLink && { accessLink: bundle.accessLink }),
      splitLines: bundle.splitLines.filter((s) => s.groups.some((g) => include.has(g))),
      tiles,
      ...(presets?.length && { presets }),
    };
  }

  // ----- แก้ไขกลุ่ม -----
  /** สำเนาสำหรับแก้ไข: ทุกกลุ่มมีสถานะชัดเจน การย้ายแปลงจึงเปลี่ยนสีและการขายตามกลุ่มปลายทาง */
  function prepareEdit(project) {
    const draft = structuredClone(project);
    for (const g of draft.groups) g.status ??= g.offered === false ? 'notForSale' : 'sale';
    return draft;
  }

  /** ก่อนบันทึก: ปรับแนวแบ่ง สมาชิกเพิ่ม และมุมมองด่วนให้ตรงกับกลุ่มที่เหลือ */
  function finishEdit(before, draft) {
    const result = structuredClone(draft);
    const ids = new Set(result.groups.map((g) => g.id));
    for (const g of result.groups) g.offered = g.status !== 'notForSale';
    for (const p of result.parcels) {
      for (const part of p.parts) {
        const extra = [...new Set(part.extraGroups ?? [])].filter((id) => ids.has(id) && id !== part.group);
        if (extra.length) part.extraGroups = extra;
        else delete part.extraGroups;
      }
    }
    // แนวแบ่งอ้างถึงกลุ่มของสองส่วนในแปลงเดียวกัน
    const taken = new Set();
    result.splitLines = before.splitLines.map((line) => {
      const index = before.parcels.findIndex((p, i) => !taken.has(i) && p.parts.length > 1 &&
        line.groups.every((g) => p.parts.some((part) => part.group === g)));
      if (index < 0) return structuredClone(line);
      taken.add(index);
      const { parts } = result.parcels.find((p) => p.parcelNo === before.parcels[index].parcelNo);
      return { ...structuredClone(line), groups: [...new Set(parts.map((part) => part.group))] };
    });
    if (result.presets) {
      result.presets = result.presets.map((p) => ({ ...p, groups: p.groups.filter((id) => ids.has(id)) })).filter((p) => p.groups.length);
    }
    return result;
  }

  const nextId = (list, prefix) => {
    let n = 1;
    while (list.some((item) => item.id === prefix + n)) n++;
    return prefix + n;
  };

  /** เนื้อที่โดยประมาณของวงปิด [[lat, lon], ...] หน่วย 0.1 ตารางวา (0.4 ตร.ม.) */
  function ringTenths(ring) {
    const lat0 = ring[0][0];
    const metres = ring.map(([lat, lon]) => [(lon - ring[0][1]) * 111320 * Math.cos((lat0 * Math.PI) / 180), (lat - lat0) * 110574]);
    const twice = metres.reduce((sum, [x, y], i) => {
      const [x2, y2] = metres[(i + 1) % metres.length];
      return sum + x * y2 - x2 * y;
    }, 0);
    return Math.round(Math.abs(twice) / 2 / 0.4);
  }

  const fail = (message) => {
    throw new Error('ข้อมูลโครงการไม่ถูกต้อง: ' + message);
  };
  const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  const isColor = (c) => /^#[0-9a-f]{6}$/i.test(c);
  const isText = (v) => typeof v === 'string' && v.length <= 200;
  const isPrice = (v) => Number.isFinite(v) && v >= 0 && v <= 1e12;
  const isTenths = (v) => Number.isInteger(v) && v >= 0;

  /** ตรวจข้อมูลที่มาจากไฟล์หรือคำขอ: ค่าบางตัวถูกนำไปใส่ใน HTML และลิงก์ จึงต้องตรงรูปแบบ */
  function validate(project) {
    if (project?.schema !== SCHEMA) fail('ไม่รู้จักรุ่นของโครงสร้าง');
    const { groups, parcels, splitLines, accessLink } = project;
    if (![groups, parcels, splitLines].every(Array.isArray)) fail('ไม่มีรายการกลุ่ม แปลง หรือแนวแบ่ง');
    const ids = new Set();
    for (const g of groups) {
      if (!/^[A-Z0-9_-]{1,20}$/.test(g?.id) || ids.has(g.id) || !isText(g.name)) fail('กลุ่ม');
      if (g.color !== undefined && !isColor(g.color)) fail('สีกลุ่ม');
      if (g.status !== undefined && !STATUSES.includes(g.status)) fail('สถานะกลุ่ม');
      if (g.price !== undefined && !isPrice(g.price)) fail('ราคากลุ่ม');
      if (g.names !== undefined && !Object.values(g.names ?? { x: 0 }).every(isText)) fail('ชื่อกลุ่ม');
      ids.add(g.id);
    }
    if (project.showPrice !== undefined && typeof project.showPrice !== 'boolean') fail('การแสดงราคา');
    const { queue } = project;
    if (queue !== undefined && !(Array.isArray(queue) && queue.length <= 500 && queue.every((q) => isText(q?.parcelNo) && isText(q.province) && isText(q.district) &&
      ['queued', 'done', 'failed'].includes(q.status) && (q.note === undefined || isText(q.note))))) fail('คิวค้นหา');
    const { presets } = project;
    if (presets !== undefined && !(Array.isArray(presets) && presets.every((p) => /^[A-Za-z0-9_-]{1,20}$/.test(p?.id) &&
      (p.name === undefined || isText(p.name)) && Array.isArray(p.groups) && p.groups.every((id) => ids.has(id))))) fail('มุมมองด่วน');
    const numbers = new Set();
    for (const p of parcels) {
      if (!isText(p?.parcelNo) || numbers.has(p.parcelNo)) fail('เลขโฉนดว่างหรือซ้ำ');
      numbers.add(p.parcelNo);
      const where = `โฉนด ${p.parcelNo}`;
      if (!Number.isInteger(p.order) || !isTenths(p.deedTenths) || !Array.isArray(p.parts) || !p.parts.length) fail(where);
      if (p.googleMapsUrl !== undefined && !/^https:\/\//.test(p.googleMapsUrl)) fail(where + ' ลิงก์');
      if (p.source !== undefined && !['landsmaps', 'manual'].includes(p.source)) fail(where + ' แหล่งข้อมูล');
      for (const part of p.parts) {
        if (!ids.has(part.group) || !isColor(part.color) || !isPoint(part.marker) || !isTenths(part.tenths)) fail(where);
        if (part.price !== undefined && !isPrice(part.price)) fail(where + ' ราคา');
        if (part.boundary !== undefined && !(Array.isArray(part.boundary) && part.boundary.length >= 3 && part.boundary.length <= 500 && part.boundary.every(isPoint))) fail(where + ' ขอบเขต');
        if (part.saleTenths !== undefined && !(isTenths(part.saleTenths) && part.saleTenths <= part.tenths)) fail(where + ' เนื้อที่เสนอขาย');
        if (part.extraGroups !== undefined && !(Array.isArray(part.extraGroups) && part.extraGroups.every((id) => ids.has(id)))) fail(where + ' กลุ่มเพิ่ม');
        if (!Array.isArray(part.details) || !part.details.every(([label, tenths]) => isText(label) && isTenths(tenths))) fail(where + ' รายละเอียดเนื้อที่');
      }
    }
    if (accessLink && !(Array.isArray(accessLink.rings) && accessLink.rings.every((r) => r.every(isPoint)) && isTenths(accessLink.tenths) && Number.isInteger(accessLink.order))) fail('ทางเชื่อม');
    return project;
  }

  function validateAssets(project, assets) {
    const png = (url) => typeof url === 'string' && url.startsWith('data:image/png;base64,');
    if (!assets || typeof assets.fills !== 'object' || !Array.isArray(assets.tiles)) fail('ไม่มีภาพแผนที่');
    if (!assets.tiles.every((t) => png(t.url) && t.bbox?.length === 4 && t.bbox.every(Number.isFinite))) fail('ภาพเส้นแปลง');
    for (const p of project.parcels) {
      for (const part of p.parts) {
        if (!part.fill) continue;
        const fill = assets.fills[part.fill];
        if (!fill || !png(fill.url) || !fill.bounds?.every(isPoint)) fail(`ภาพสีของโฉนด ${p.parcelNo}`);
      }
    }
    return assets;
  }

  const BACKUP = 'landmap-project';
  const toBackup = (name, project, assets) => ({ format: BACKUP, version: 1, name, exportedAt: new Date().toISOString(), project, assets });

  /** อ่านไฟล์สำรอง หรือชุดข้อมูลแผนที่เดิม แล้วตรวจก่อนใช้ */
  function readBackup(json) {
    let data;
    if (json?.format === BACKUP && json.version === 1) data = { name: String(json.name || ''), project: json.project, assets: json.assets };
    else if (Array.isArray(json?.units)) data = { name: '', ...fromBundle(json) };
    else fail('ไม่ใช่ไฟล์สำรองโครงการ');
    validate(data.project);
    validateAssets(data.project, data.assets);
    return data;
  }

  const api = { SCHEMA, DEFAULT_ID, DEFAULT_NAME, STATUSES, empty, prepareEdit, finishEdit, nextId, ringTenths, summarize, toPublic, fromBundle, toBundle, validate, validateAssets, toBackup, readBackup };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandProject = api;
})(this);
