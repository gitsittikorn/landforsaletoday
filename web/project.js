// โครงสร้างข้อมูลโครงการ (ฟังก์ชันล้วน ใช้ทั้งในเบราว์เซอร์ Worker และ Node)
// project = ข้อมูลที่แก้ไขได้ (กลุ่ม แปลง ทางเชื่อม)  assets = ภาพแผนที่ (สีแปลงและเส้นแปลง)
(function (root) {
  'use strict';
  const SCHEMA = 1;
  const DEFAULT_ID = 'default';
  const DEED_LABEL = 'พื้นที่ตามโฉนด';
  const DEFAULT_NAME = 'โครงการปัจจุบัน';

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
    const units = project.parcels.flatMap(({ parts, deedTenths, ...parcel }) =>
      parts.map(({ fill, ...part }) => ({ ...parcel, ...part, ...(fill && { fill: assets.fills[fill] }) })));
    return {
      groups: project.groups,
      units,
      splitLines: project.splitLines,
      tiles: assets.tiles,
      ...(project.accessLink && { accessLink: project.accessLink }),
    };
  }

  const fail = (message) => {
    throw new Error('ข้อมูลโครงการไม่ถูกต้อง: ' + message);
  };
  const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  const isColor = (c) => /^#[0-9a-f]{6}$/i.test(c);
  const isText = (v) => typeof v === 'string' && v.length <= 200;
  const isTenths = (v) => Number.isInteger(v) && v >= 0;

  /** ตรวจข้อมูลที่มาจากไฟล์หรือคำขอ: ค่าบางตัวถูกนำไปใส่ใน HTML และลิงก์ จึงต้องตรงรูปแบบ */
  function validate(project) {
    if (project?.schema !== SCHEMA) fail('ไม่รู้จักรุ่นของโครงสร้าง');
    const { groups, parcels, splitLines, accessLink } = project;
    if (![groups, parcels, splitLines].every(Array.isArray)) fail('ไม่มีรายการกลุ่ม แปลง หรือแนวแบ่ง');
    const ids = new Set();
    for (const g of groups) {
      if (!/^[A-Z0-9_-]{1,20}$/.test(g?.id) || ids.has(g.id) || !isText(g.name)) fail('กลุ่ม');
      ids.add(g.id);
    }
    const numbers = new Set();
    for (const p of parcels) {
      if (!isText(p?.parcelNo) || numbers.has(p.parcelNo)) fail('เลขโฉนดว่างหรือซ้ำ');
      numbers.add(p.parcelNo);
      const where = `โฉนด ${p.parcelNo}`;
      if (!Number.isInteger(p.order) || !isTenths(p.deedTenths) || !Array.isArray(p.parts) || !p.parts.length) fail(where);
      if (p.googleMapsUrl !== undefined && !/^https:\/\//.test(p.googleMapsUrl)) fail(where + ' ลิงก์');
      for (const part of p.parts) {
        if (!ids.has(part.group) || !isColor(part.color) || !isPoint(part.marker) || !isTenths(part.tenths)) fail(where);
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

  const api = { SCHEMA, DEFAULT_ID, DEFAULT_NAME, empty, fromBundle, toBundle, validate, validateAssets, toBackup, readBackup };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandProject = api;
})(this);
