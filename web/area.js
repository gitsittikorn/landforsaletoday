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

  // ----- ตรวจจับเนื้อที่ในข้อความ แล้วเติมตารางเมตรในวงเล็บ (คำนวณด้วยโค้ด ไม่ใช้ AI) -----
  const NUMBER = '(?:[0-9๐-๙]{1,3}(?:,[0-9๐-๙]{3})+|[0-9๐-๙]+)(?:\\.[0-9๐-๙]+)?';
  const WORDS = {
    // "งาน" เดี่ยว ๆ ที่ตามด้วยคำเหล่านี้หมายถึงงาน ไม่ใช่เนื้อที่
    th: ['ไร่', 'งาน(?!ก่อสร้าง|แสดง|วัด|บุญ|แต่ง|ศพ|ซ่อม|ติดตั้ง)', '(?:ตารางวา|ตร\\.\\s?ว\\.?)'],
    zh: ['莱', '颜', '平方哇'],
    en: ['[Rr]ai(?![A-Za-z])', '[Nn]gan(?![A-Za-z])', '[Ss]q\\.?\\s?[Ww]a(?![A-Za-z])\\.?'],
  };
  const SQUARE = '[ \\t]*[(（]\\s*(?:≈|ประมาณ|约)?\\s*' + NUMBER +
    '\\s*(?:ตร\\.\\s?ม\\.?|ตรม\\.?|ตารางเมตร|平方米|m²|m2|[Ss]q\\.?\\s?[Mm]\\.?)\\s*[)）]';
  function areaPattern(lang) {
    // "ไร่ละ" คือราคาต่อหน่วย และ "ครึ่ง" ทำให้ตัวเลขไม่ครบ จึงไม่แปลง
    const [rai, ngan, wa] = WORDS[lang].map((unit, i) => '(?<n' + i + '>' + NUMBER + ')[ \\t]*' + unit + '(?!ละ(?!แวก)|[ \\t]*ครึ่ง)');
    const join = (part) => '(?:[ \\t]*' + part + ')?';
    const only = (part, i) => part.replace('(?<n' + i + '>', '(?<m' + i + '>');
    const body = rai + join(ngan) + join(wa) + '|' + only(ngan, 1) + join(only(wa, 2)) + '|' + only(wa, 2).replace('(?<m2>', '(?<k2>');
    // ไม่จับกลางตัวเลข และไม่จับช่วง เช่น "2-3 ไร่"
    return new RegExp('(?<![0-9๐-๙.,])(?<![0-9๐-๙]\\s?[-–~]\\s?)(?:' + body + ')(?<square>' + SQUARE + ')?', 'g');
  }
  const arabic = (s) => s.replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));
  const toNumber = (s) => (s ? Number(arabic(s).replace(/,/g, '')) : 0);

  /** รายการเนื้อที่ในข้อความ: ตำแหน่ง จำนวนแต่ละหน่วย (ตามที่พิมพ์) และตารางเมตรที่คำนวณได้ */
  function findAreas(text, lang = 'th') {
    return [...text.matchAll(areaPattern(lang))].map((found) => {
      const g = found.groups;
      const parts = [g.n0, g.n1 ?? g.m1, g.n2 ?? g.m2 ?? g.k2];
      const [rai, ngan, wa] = parts.map(toNumber);
      return {
        start: found.index,
        end: found.index + found[0].length,
        words: found[0].slice(0, found[0].length - (g.square?.length ?? 0)),
        parts,
        meters: rai * 1600 + ngan * 400 + wa * 4,
        square: Boolean(g.square),
      };
    });
  }
  const suffixFor = (meters, lang) => squareSuffix(meters * 2.5, lang); // หน่วย 0.1 ตารางวา = 0.4 ตร.ม.
  /** เนื้อที่เป็นภาษาที่ต้องการ แสดงเฉพาะหน่วยที่ผู้ใช้พิมพ์ */
  const renderArea = (area, lang) =>
    area.parts.map((n, i) => (n === undefined ? '' : arabic(n) + ' ' + UNITS[lang][i])).filter(Boolean).join(' ') +
    (area.square ? suffixFor(area.meters, lang) : '');
  /** เติมหรือปรับวงเล็บตารางเมตรท้ายเนื้อที่ทุกรายการ ส่วนอื่นของข้อความคงเดิม */
  const annotate = (text, lang = 'th') => findAreas(text, lang).reduceRight(
    (out, area) => out.slice(0, area.start) + area.words + suffixFor(area.meters, lang) + out.slice(area.end), text);
  const stripSquare = (text) => text.replace(new RegExp(SQUARE, 'g'), '');

  const api = { UNITS, findAreas, renderArea, annotate, stripSquare, formatArea, squareSuffix, describeArea, tenthsFromSquareMeters, squareMeters };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandArea = api;
})(this);
