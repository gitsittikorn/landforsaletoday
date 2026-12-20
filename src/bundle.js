'use strict';
// จัดข้อมูลเป็นกลุ่มสำหรับเว็บแผนที่ (ฟังก์ชันล้วน)
const { tenthsFromSquareMeters, formatArea } = require('../web/area');
const { COLORS } = require('./export');

const UNSOLD_COLOR = '#d9d9d9';

/** หมายเลขแปลงคงที่จาก config.parcelOrder (ไม่ขึ้นกับลำดับกลุ่ม) */
function orderOf(config, parcelNo) {
  const order = config.parcelOrder?.[parcelNo];
  if (!Number.isInteger(order) || order < 1) throw new Error(`ยังไม่ได้กำหนดหมายเลขของโฉนด ${parcelNo} ใน parcelOrder`);
  return order;
}

/** สีของแปลง: กลุ่มไม่ขายเป็นสีเทา กลุ่มขายใช้ parcelColors ก่อน แล้วจึงสีตามหมายเลข */
function colorOf(config, group, parcelNo, order) {
  if (group.offered === false) return UNSOLD_COLOR;
  return config.parcelColors?.[parcelNo] ?? COLORS[(order - 1) % COLORS.length];
}

/** รวมข้อมูลของทุกแปลงในกลุ่ม เรียงตามหมายเลขแปลง */
function selectRecords(config, records) {
  const byNo = new Map(records.map((r) => [r.parcelNo, r]));
  const selected = [];
  for (const group of config.groups) {
    for (const no of group.parcels) {
      const record = byNo.get(String(no));
      if (!record) throw new Error(`ยังไม่มีข้อมูลโฉนด ${no} ต้องค้นหาก่อน`);
      if (record.status !== 'ok') throw new Error(`โฉนด ${no} สถานะ ${record.status} ใช้แสดงผลไม่ได้`);
      if (record.province !== config.expect.province || record.district !== config.expect.district) {
        throw new Error(`โฉนด ${no} อยู่ ${record.district} ${record.province} ไม่ตรงกับที่กำหนด`);
      }
      const order = orderOf(config, record.parcelNo);
      const other = selected.find((s) => s.order === order);
      if (other) throw new Error(`หมายเลข ${order} ซ้ำกันระหว่างโฉนด ${other.record.parcelNo} และ ${record.parcelNo}`);
      selected.push({ group, record, order, color: colorOf(config, group, record.parcelNo, order) });
    }
  }
  return selected.sort((a, b) => a.order - b.order);
}

/**
 * @param fills ผลจาก paintParcels: [{order, fill:{url, partUrls, bounds, label, restLabel, segments}}]
 * @param build 'internal' | 'public'
 * @param access ผลจาก clipAccess (ไม่บังคับ) ไม่อยู่ใน units จึงไม่ถูกรวมในพื้นที่ใด ๆ
 */
function buildBundle({ config, selected, fills, tiles, build, access }) {
  const include = build === 'public' ? config.publicGroups : config.groups.map((g) => g.id);
  const unsold = config.groups.find((g) => g.offered === false);
  const units = [];
  const splitLines = [];

  for (const { group, record, order, color } of selected) {
    const fill = fills.find((f) => f.order === order)?.fill;
    if (!fill) throw new Error(`ระบายสีโฉนด ${record.parcelNo} ไม่สำเร็จ`);
    const split = config.splits.find((s) => String(s.parcelNo) === record.parcelNo);
    const total = tenthsFromSquareMeters(record.area.squareMeters);
    const offered = group.offered !== false;
    const base = {
      order, parcelNo: record.parcelNo, subdistrict: record.subdistrict, googleMapsUrl: record.googleMapsUrl,
      group: group.id, offered, color,
      marker: fill.label, fill: { url: fill.url, bounds: fill.bounds }, tag: '',
    };
    if (!split) {
      units.push({ ...base, tenths: total, details: [['พื้นที่ตามโฉนด', total]] });
      continue;
    }
    const sale = tenthsFromSquareMeters(split.offeredSquareMeters);
    const rest = total - sale;
    const details = [['พื้นที่ตามโฉนด', total], ['พื้นที่เสนอขาย', sale]];
    if (build !== 'public') details.push(['พื้นที่คงเหลือ', rest]);
    units.push({ ...base, tag: 'ส่วนเสนอขาย', tenths: sale, details, fill: { url: fill.partUrls[0], bounds: fill.bounds } });
    units.push({
      ...base, group: unsold.id, offered: false, color: UNSOLD_COLOR, tag: 'ส่วนคงเหลือ', tenths: rest,
      details: [['พื้นที่คงเหลือ', rest]], marker: fill.restLabel, fill: { url: fill.partUrls[1], bounds: fill.bounds },
    });
    splitLines.push({ groups: [group.id, unsold.id], segments: fill.segments });
  }

  const shown = units.filter((u) => include.includes(u.group));
  // เก็บเฉพาะภาพเส้นแปลงรอบพื้นที่ที่แสดงจริง
  const margin = 0.0015;
  const areas = shown.map((u) => u.fill.bounds);
  if (access) {
    const points = access.rings.flat();
    const lats = points.map((p) => p[0]), lons = points.map((p) => p[1]);
    areas.push([[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]]);
  }
  const near = ({ bbox: [w, s, e, n] }) =>
    areas.some(([[south, west], [north, east]]) =>
      e >= west - margin && w <= east + margin && n >= south - margin && s <= north + margin);
  return {
    build,
    groups: config.groups.filter((g) => include.includes(g.id)).map(({ id, name, names, offered }) => ({ id, name, ...(names && { names }), offered: offered !== false })),
    units: shown,
    ...(access && { accessLink: access }),
    splitLines: splitLines.filter((s) => s.groups.some((g) => include.includes(g))),
    tiles: tiles.filter(near),
  };
}

/** เทียบพื้นที่รวมของแต่ละกลุ่มกับค่าที่เจ้าของข้อมูลระบุ ("ไร่-งาน-ตารางวา") */
function checkTotals(config, bundle) {
  return config.groups
    .filter((g) => bundle.groups.some((b) => b.id === g.id) && g.expectedArea)
    .map((g) => {
      const [rai, ngan, wa] = g.expectedArea.split('-').map(Number);
      const expected = rai * 4000 + ngan * 1000 + Math.round(wa * 10);
      const actual = bundle.units.filter((u) => u.group === g.id).reduce((sum, u) => sum + u.tenths, 0);
      return { id: g.id, ok: actual === expected, actual: formatArea(actual), expected: formatArea(expected) };
    });
}

module.exports = { orderOf, colorOf, selectRecords, buildBundle, checkTotals, UNSOLD_COLOR };
