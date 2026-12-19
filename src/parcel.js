'use strict';
// ฟังก์ชันล้วน (ไม่แตะเบราว์เซอร์): แปลงผลค้นหา ตรวจสอบความถูกต้อง และคำนวณเนื้อที่

const num = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : Number(v));

/**
 * ตรวจเลขโฉนดที่เว็บส่งกลับ
 * - exact  : ตรงทุกหลัก
 * - masked : เว็บปิดบังเลข (เช่น xxxx06) และเลขท้ายที่เปิดเผยตรงกัน
 * - mismatch
 */
function checkParcelNo(requested, returned) {
  const value = String(returned ?? '').trim();
  if (value === String(requested)) return 'exact';
  const m = value.match(/^[xX*]+(\d+)$/);
  if (m && String(requested).endsWith(m[1])) return 'masked';
  return 'mismatch';
}

function areaFromRecord(r) {
  const rai = num(r.rai) ?? 0;
  const ngan = num(r.ngan) ?? 0;
  const wa = num(r.wa) ?? 0;
  // หน้าเว็บแสดง wa=88, subwa=1 เป็น "88.1 ตารางวา"
  const subwa = String(r.subwa ?? '').trim();
  const squareWa = subwa ? Number(`${wa}.${subwa}`) : wa;
  const totalSquareWa = rai * 400 + ngan * 100 + squareWa;
  return {
    rai,
    ngan,
    squareWa,
    totalSquareWa: Number(totalSquareWa.toFixed(2)),
    squareMeters: Number((totalSquareWa * 4).toFixed(2)),
    text: `${rai} ไร่ ${ngan} งาน ${squareWa} ตารางวา`,
  };
}

const inThailand = (lat, lon) =>
  Number.isFinite(lat) && Number.isFinite(lon) && lat > 5 && lat < 21 && lon > 97 && lon < 106;

/**
 * ขอบเขตแปลง: ใช้เฉพาะเมื่อเว็บส่งมาจริงในรูปแบบ WKT หรือ GeoJSON ที่เป็นพิกัด lon/lat
 * รูปแบบอื่นจะเก็บค่าดิบไว้เท่านั้น ไม่มีการเดา
 */
function parseBoundary(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  let geometry = null;
  if (text.startsWith('{')) {
    try {
      const g = JSON.parse(text);
      if (g.type === 'Polygon' || g.type === 'MultiPolygon') geometry = g;
    } catch {
      return null;
    }
  } else {
    const m = text.match(/^(MULTIPOLYGON|POLYGON)\s*(\(.*\))$/is);
    if (m) {
      try {
        const json = m[2]
          .replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, '[$1,$2]')
          .replace(/\(/g, '[')
          .replace(/\)/g, ']');
        geometry = {
          type: m[1].toUpperCase() === 'POLYGON' ? 'Polygon' : 'MultiPolygon',
          coordinates: JSON.parse(json),
        };
      } catch {
        return null;
      }
    }
  }
  if (!geometry) return null;
  const points = geometry.coordinates.flat(geometry.type === 'Polygon' ? 1 : 2);
  const valid = points.length >= 4 && points.every(([lon, lat]) => inThailand(lat, lon));
  return valid ? geometry : null;
}

/** ตารางเมตร -> "13 ไร่ 0 งาน 0 ตารางวา" */
function areaText(squareMeters) {
  const tenths = Math.round((squareMeters / 4) * 10); // หน่วย 0.1 ตารางวา
  const rai = Math.floor(tenths / 4000);
  const ngan = Math.floor((tenths % 4000) / 1000);
  return `${rai} ไร่ ${ngan} งาน ${(tenths % 1000) / 10} ตารางวา`;
}

const googleMapsUrl = (lat, lon) => `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;

/**
 * สร้างระเบียนผลลัพธ์จาก response ของการค้นหา
 * เก็บเฉพาะฟิลด์ที่ต้องใช้ (ไม่เก็บข้อมูลเจ้าของ, token, ลิงก์ QR)
 */
function buildRecord({ order, requested, province, district, data }) {
  const list = data && Array.isArray(data.result) ? data.result : [];
  if (!list.length) return null;
  const r = list[0];
  const latitude = num(r.parcellat);
  const longitude = num(r.parcellon);
  const match = checkParcelNo(requested, r.parcelno);
  const problems = [];
  if (match === 'mismatch') problems.push(`เลขโฉนดไม่ตรง: เว็บส่ง "${r.parcelno}"`);
  if (r.provname !== province) problems.push(`จังหวัดไม่ตรง: "${r.provname}"`);
  if (r.amphurname !== district) problems.push(`อำเภอไม่ตรง: "${r.amphurname}"`);
  if (!inThailand(latitude, longitude)) problems.push('พิกัดว่างหรืออยู่นอกประเทศไทย');
  const warnings = [];
  if (match === 'masked') {
    warnings.push(`เว็บปิดบังเลขโฉนดเป็น "${r.parcelno}" ตรวจได้เฉพาะเลขท้าย (ร่วมกับเลขที่ส่งค้นหา)`);
  }
  if (list.length > 1) warnings.push(`เว็บส่งผลลัพธ์ ${list.length} รายการ ใช้รายการแรก`);
  const boundary = parseBoundary(r.parcelbound);
  return {
    order,
    parcelNo: String(requested),
    parcelNoFromSite: r.parcelno ?? null,
    parcelNoMatch: match,
    status: problems.length ? 'invalid' : 'ok',
    problems,
    warnings,
    province: r.provname ?? null,
    district: r.amphurname ?? null,
    subdistrict: r.tumbolname ?? null,
    latitude,
    longitude,
    area: areaFromRecord(r),
    mapSheet: r.utm ?? null,
    utm: { zone: r.zone || null, easting: num(r.e), northing: num(r.n) },
    landOffice: r.landoffice ?? null,
    boundary,
    boundaryRaw: !boundary && r.parcelbound ? String(r.parcelbound) : null,
    googleMapsUrl: inThailand(latitude, longitude) ? googleMapsUrl(latitude, longitude) : null,
    retrievedAt: new Date().toISOString(),
  };
}

module.exports = { areaText, checkParcelNo, areaFromRecord, parseBoundary, buildRecord, googleMapsUrl, inThailand };
