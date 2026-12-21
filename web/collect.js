// คิวค้นหาแปลงจาก LandsMaps กับการเพิ่มแปลงใหม่ (ฟังก์ชันล้วน ใช้ได้ทั้งเบราว์เซอร์และ Node)
// หลักการ: ไม่สร้างพิกัดหรือเนื้อที่เอง ค่าทุกค่ามาจากไฟล์ผลของตัวเก็บข้อมูลหรือจากที่ผู้ใช้กรอก
// เบราว์เซอร์ค้นหา LandsMaps ไม่ได้ (ต้อง Login ผ่าน ThaID บนเครื่องผู้ใช้) จึงส่งคิวเป็นไฟล์และนำผลกลับเข้ามา
(function (root) {
  'use strict';
  const P = typeof module === 'object' && module.exports ? require('./project') : root.LandProject;
  const QUEUE_FORMAT = 'landmap-queue';
  const RESULTS_FORMAT = 'landmap-results';
  const DEED_LABEL = 'พื้นที่ตามโฉนด';
  const MISMATCH = 0.03; // เตือนเมื่อเนื้อที่จากขอบเขตต่างจากโฉนดเกิน 3%
  const MAX_QUEUE = 500;
  const COLORS = ['#f9a825', '#1e88e5', '#8e24aa', '#00acc1', '#43a047', '#e53935', '#d81b60', '#6d4c41'];

  const inThailand = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && lat > 5 && lat < 21 && lon > 97 && lon < 106;
  const clean = (v) => String(v ?? '').trim();

  // ----- คิว -----
  /** เลขโฉนดหลายรายการ (คั่นด้วยบรรทัดใหม่ , ; หรือเว้นวรรค) -> รายการไม่ซ้ำ */
  function parseDeeds(text) {
    return [...new Set(String(text ?? '').split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
  }

  /** เพิ่มเข้าคิว: ข้ามเลขที่มีอยู่ในโครงการหรืออยู่ในคิวแล้ว */
  function enqueue(project, { province, district, deeds }) {
    const prov = clean(province), dist = clean(district);
    const problems = [];
    if (!prov || !dist) problems.push('ต้องระบุจังหวัดและอำเภอ');
    const queue = [...(project.queue ?? [])];
    const have = new Set(project.parcels.map((p) => p.parcelNo));
    const added = [], skipped = [];
    for (const deed of deeds) {
      if (deed.length > 20 || !/^[0-9A-Za-zก-๙/-]+$/.test(deed)) { problems.push(`เลขโฉนด "${deed}" ไม่ถูกรูปแบบ`); continue; }
      const queued = queue.some((q) => q.parcelNo === deed && q.province === prov && q.district === dist);
      if (have.has(deed) || queued) { skipped.push(deed); continue; }
      added.push(deed);
    }
    if (queue.length + added.length > MAX_QUEUE) problems.push(`คิวเกิน ${MAX_QUEUE} รายการ`);
    if (problems.length) return { problems, project, added: [], skipped };
    for (const deed of added) queue.push({ parcelNo: deed, province: prov, district: dist, status: 'queued' });
    return { problems, project: { ...project, queue }, added, skipped };
  }

  /** ไฟล์คิวให้ตัวเก็บข้อมูลบนเครื่อง (เฉพาะรายการที่ยังรอ) */
  function toQueueFile(project) {
    const items = (project.queue ?? []).filter((q) => q.status === 'queued' || q.status === 'failed')
      .map(({ parcelNo, province, district }) => ({ parcelNo, province, district }));
    return { format: QUEUE_FORMAT, version: 1, exportedAt: new Date().toISOString(), items };
  }

  const removeDone = (project) => ({ ...project, queue: (project.queue ?? []).filter((q) => q.status !== 'done') });

  // ----- ขอบเขต -----
  /** ข้อความ "lat,lon" บรรทัดละจุด -> {ring, error} วงปิดโดยไม่ซ้ำจุดแรก */
  function parseRing(text) {
    const lines = String(text ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (!lines.length) return { ring: null };
    const ring = [];
    for (const [i, line] of lines.entries()) {
      const parts = line.split(/[\s,;]+/).filter(Boolean).map(Number);
      if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) return { error: `บรรทัดที่ ${i + 1}: ต้องเป็น "ละติจูด,ลองจิจูด"` };
      if (!inThailand(parts[0], parts[1])) return { error: `บรรทัดที่ ${i + 1}: พิกัดอยู่นอกประเทศไทย หรือสลับละติจูด/ลองจิจูด` };
      ring.push(parts);
    }
    const [a, b] = [ring[0], ring[ring.length - 1]];
    if (ring.length > 1 && a[0] === b[0] && a[1] === b[1]) ring.pop();
    if (ring.length < 3) return { error: 'ขอบเขตต้องมีอย่างน้อย 3 จุด' };
    if (ring.length > 500) return { error: 'ขอบเขตมีจุดมากเกิน 500 จุด' };
    return { ring };
  }

  /** ขอบเขต GeoJSON ของตัวเก็บข้อมูล (lon/lat, Polygon) -> วง [lat, lon] หรือ null (ไม่รับ MultiPolygon/มีรู) */
  function ringFromGeometry(geometry) {
    if (geometry?.type !== 'Polygon' || geometry.coordinates?.length !== 1) return null;
    const ring = geometry.coordinates[0].map(([lon, lat]) => [lat, lon]);
    if (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
    return ring.length >= 3 && ring.every(([lat, lon]) => inThailand(lat, lon)) ? ring : null;
  }

  /** เปรียบเทียบเนื้อที่ตามโฉนดกับเนื้อที่จากขอบเขต เฉพาะแปลงที่มีส่วนเดียวและมีขอบเขต */
  function areaCheck(parcel) {
    const part = parcel.parts[0];
    if (parcel.parts.length !== 1 || !part.boundary) return null;
    const polygonTenths = P.ringTenths(part.boundary);
    const diff = parcel.deedTenths ? (polygonTenths - parcel.deedTenths) / parcel.deedTenths : 0;
    return { parcelNo: parcel.parcelNo, deedTenths: parcel.deedTenths, polygonTenths, percent: Math.round(diff * 1000) / 10, mismatch: Math.abs(diff) > MISMATCH };
  }

  /** ผลตรวจของทั้งโครงการ: แปลงที่ไม่ตรง / ตรง / ไม่มีขอบเขตให้ตรวจ */
  function auditAreas(project) {
    const mismatched = [], matched = [], unchecked = [];
    for (const parcel of project.parcels) {
      const check = areaCheck(parcel);
      if (!check) unchecked.push(parcel.parcelNo);
      else (check.mismatch ? mismatched : matched).push(check);
    }
    return { mismatched, matched, unchecked };
  }

  // ----- เพิ่มแปลงใหม่ -----
  const nextOrder = (project) => project.parcels.reduce((max, p) => Math.max(max, p.order), 0) + 1;

  function newParcel(project, { parcelNo, subdistrict, googleMapsUrl, lat, lon, deedTenths, groupId, boundary, source }) {
    const group = project.groups.find((g) => g.id === groupId);
    const order = nextOrder(project);
    const color = group?.color ?? COLORS[(order - 1) % COLORS.length];
    return {
      parcelNo, order, ...(subdistrict && { subdistrict }), ...(googleMapsUrl && { googleMapsUrl }), deedTenths, source,
      parts: [{
        group: groupId, offered: group?.status ? group.status !== 'notForSale' : group?.offered !== false, color,
        marker: [lat, lon], tag: '', tenths: deedTenths, details: [[DEED_LABEL, deedTenths]], ...(boundary && { boundary }),
      }],
    };
  }

  /** ไร่/งาน/ตารางวา -> หน่วย 0.1 ตารางวา หรือ null เมื่อค่าไม่ถูกต้อง */
  function tenthsFromRaiNganWa(rai, ngan, wa) {
    const [r, n, w] = [rai, ngan, wa].map((v) => (clean(v) === '' ? 0 : Number(v)));
    if (![r, n, w].every(Number.isFinite) || !Number.isInteger(r) || !Number.isInteger(n) || r < 0 || n < 0 || n > 3 || w < 0 || w >= 100) return null;
    const tenths = r * 4000 + n * 1000 + Math.round(w * 10);
    return tenths > 0 ? tenths : null;
  }

  /** กรอกแปลงเอง: ตรวจทุกค่า ไม่เดาค่าที่ขาด */
  function addManual(project, input) {
    const errors = [];
    const parcelNo = clean(input.parcelNo);
    if (!parcelNo || parcelNo.length > 20) errors.push('ต้องระบุเลขโฉนด');
    else if (project.parcels.some((p) => p.parcelNo === parcelNo)) errors.push(`มีโฉนด ${parcelNo} ในโครงการแล้ว`);
    const lat = Number(input.lat), lon = Number(input.lon);
    if (clean(input.lat) === '' || clean(input.lon) === '' || !inThailand(lat, lon)) errors.push('พิกัดต้องเป็นตัวเลขในประเทศไทย (ละติจูด 5-21, ลองจิจูด 97-106)');
    const deedTenths = tenthsFromRaiNganWa(input.rai, input.ngan, input.wa);
    if (!deedTenths) errors.push('เนื้อที่ตามโฉนดไม่ถูกต้อง (ไร่ งาน 0-3 ตารางวา 0-99.9 และต้องมากกว่าศูนย์)');
    if (!project.groups.some((g) => g.id === input.groupId)) errors.push('ต้องเลือกกลุ่ม');
    const { ring, error } = parseRing(input.boundary);
    if (error) errors.push(error);
    if (errors.length) return { errors, warnings: [], project };
    const parcel = newParcel(project, { parcelNo, subdistrict: clean(input.subdistrict), lat, lon, deedTenths, groupId: input.groupId, boundary: ring, source: 'manual',
      googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lon}` });
    const next = { ...project, parcels: [...project.parcels, parcel], queue: (project.queue ?? []).filter((q) => q.parcelNo !== parcelNo) };
    const check = areaCheck(parcel);
    const warnings = check?.mismatch ? [mismatchText(check)] : [];
    return { errors, warnings, project: next, parcel };
  }

  const mismatchText = ({ parcelNo, deedTenths, polygonTenths, percent }) =>
    `โฉนด ${parcelNo}: เนื้อที่ตามโฉนด ${deedTenths / 10} ตร.ว. แต่ขอบเขตคำนวณได้ ${polygonTenths / 10} ตร.ว. (ต่าง ${percent > 0 ? '+' : ''}${percent}%)`;

  // ----- ผลลัพธ์จากตัวเก็บข้อมูล -----
  function readResults(json) {
    if (json?.format !== RESULTS_FORMAT || json.version !== 1 || !Array.isArray(json.records)) throw new Error('ไม่ใช่ไฟล์ผลลัพธ์ของตัวเก็บข้อมูล (landmap-results)');
    return json;
  }

  /**
   * นำผลเข้าโครงการ: เพิ่มเฉพาะแปลงที่ยังไม่มี ผลที่ไม่ครบหรือไม่ตรงกับคิวจะไม่ถูกเพิ่ม และบอกเหตุผล
   * คืน {project, added, skipped, failed, warnings}  แต่ละรายการมี {parcelNo, message}
   */
  function applyResults(project, results, groupId) {
    const out = { project, added: [], skipped: [], failed: [], warnings: [] };
    if (!project.groups.some((g) => g.id === groupId)) {
      out.failed.push({ parcelNo: '', message: 'ต้องเลือกกลุ่มปลายทางก่อน' });
      return out;
    }
    let next = { ...project, parcels: [...project.parcels], queue: [...(project.queue ?? [])] };
    const setQueue = (parcelNo, status, note) => {
      next.queue = next.queue.map((q) => {
        if (q.parcelNo !== parcelNo) return q;
        const { note: _old, ...rest } = q;
        return { ...rest, status, ...(note && { note }) };
      });
    };
    for (const r of results.records) {
      const parcelNo = clean(r?.parcelNo);
      if (!parcelNo) { out.failed.push({ parcelNo: '', message: 'ผลลัพธ์ไม่มีเลขโฉนด' }); continue; }
      const item = next.queue.find((q) => q.parcelNo === parcelNo);
      if (r.status !== 'ok') {
        const message = clean(r.error) || clean((r.problems ?? []).join('; ')) || `สถานะ ${clean(r.status)}`;
        out.failed.push({ parcelNo, message });
        if (item) setQueue(parcelNo, 'failed', message.slice(0, 200));
        continue;
      }
      if (next.parcels.some((p) => p.parcelNo === parcelNo)) {
        out.skipped.push({ parcelNo, message: 'มีในโครงการแล้ว ไม่เขียนทับ' });
        if (item) setQueue(parcelNo, 'done');
        continue;
      }
      const lat = Number(r.latitude), lon = Number(r.longitude);
      const deedTenths = Number.isInteger(r.areaTenths) && r.areaTenths > 0 ? r.areaTenths : null;
      if (!inThailand(lat, lon) || !deedTenths) { out.failed.push({ parcelNo, message: 'พิกัดหรือเนื้อที่ในผลลัพธ์ไม่ครบ ไม่เพิ่มแปลงนี้' }); continue; }
      if (item && (clean(r.province) !== item.province || clean(r.district) !== item.district)) {
        out.failed.push({ parcelNo, message: `จังหวัด/อำเภอไม่ตรงกับคิว (ได้ ${clean(r.district)} ${clean(r.province)})` });
        setQueue(parcelNo, 'failed', 'จังหวัด/อำเภอไม่ตรงกับคิว');
        continue;
      }
      const ring = r.boundary ? ringFromGeometry(r.boundary) ?? (Array.isArray(r.boundary) ? parseRing(r.boundary.map((p) => p.join(',')).join('\n')).ring : null) : null;
      const parcel = newParcel(next, { parcelNo, subdistrict: clean(r.subdistrict), googleMapsUrl: /^https:\/\//.test(clean(r.googleMapsUrl)) ? clean(r.googleMapsUrl) : null,
        lat, lon, deedTenths, groupId, boundary: ring, source: 'landsmaps' });
      next.parcels.push(parcel);
      out.added.push({ parcelNo, message: `เพิ่มแล้ว หมายเลข ${parcel.order}` });
      const check = areaCheck(parcel);
      if (check?.mismatch) out.warnings.push({ parcelNo, message: mismatchText(check) });
      if (item) setQueue(parcelNo, 'done');
    }
    out.project = next;
    return out;
  }

  const api = { QUEUE_FORMAT, RESULTS_FORMAT, MISMATCH, MAX_QUEUE, parseDeeds, enqueue, toQueueFile, removeDone, parseRing, ringFromGeometry,
    areaCheck, auditAreas, mismatchText, tenthsFromRaiNganWa, addManual, readResults, applyResults };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandCollect = api;
})(this);
