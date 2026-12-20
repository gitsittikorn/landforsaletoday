// เนื้อที่เก็บเป็นจำนวนเต็มหน่วย "0.1 ตารางวา" เพื่อให้รวมยอดได้แม่นยำ (ใช้ทั้งในเบราว์เซอร์และ Node)
(function (root) {
  'use strict';
  // การแสดงหน่วยพื้นที่ของทุกภาษากำหนดที่นี่ที่เดียว (ตารางวาคือ 4 ตร.ม. ไม่ใช่ตารางเมตร)
  const UNITS = { th: ['ไร่', 'งาน', 'ตารางวา'], zh: ['莱', '颜', '平方哇'], en: ['Rai', 'Ngan', 'Sq. Wa'] };
  const SQUARE_METERS = { th: (n) => ` (${n} ตร.ม.)`, zh: (n) => `（${n} 平方米）`, en: (n) => ` (${n} m²)` };
  function formatArea(tenths, lang = 'th') {
    const [raiUnit, nganUnit, waUnit] = UNITS[lang] ?? UNITS.th;
    const rai = Math.floor(tenths / 4000);
    const ngan = Math.floor((tenths % 4000) / 1000);
    return `${rai} ${raiUnit} ${ngan} ${nganUnit} ${(tenths % 1000) / 10} ${waUnit}`;
  }
  const tenthsFromSquareMeters = (m2) => Math.round((m2 / 4) * 10);
  const squareMeters = (tenths) => (tenths * 4) / 10;

  /** วงเล็บตารางเมตรต่อท้าย: ไร่×1600 + งาน×400 + ตารางวา×4 (ทศนิยมไม่เกิน 2 ตำแหน่ง) */
  const squareSuffix = (tenths, lang = 'th') =>
    (SQUARE_METERS[lang] ?? SQUARE_METERS.th)(squareMeters(tenths).toLocaleString('en-US', { maximumFractionDigits: 2 }));
  /** รูปแบบที่ใช้แสดงบนเว็บทุกจุด เช่น "12 ไร่ 3 งาน 22.4 ตารางวา (20,489.6 ตร.ม.)" */
  const describeArea = (tenths, lang = 'th') => formatArea(tenths, lang) + squareSuffix(tenths, lang);

  const api = { formatArea, squareSuffix, describeArea, tenthsFromSquareMeters, squareMeters };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandArea = api;
})(this);
