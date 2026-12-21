// นำเข้าข้อมูลจากไฟล์ Excel (.xlsx) หรือ CSV: กลุ่ม และข้อมูลของแปลงที่มีอยู่แล้วในโครงการ
// ไม่สร้างพิกัดเอง: แปลงที่ไม่พบในโครงการจะถูกรายงานเป็นข้อผิดพลาดรายแถว (แปลงใหม่ต้องค้นหาจาก LandsMaps ก่อน)
// ฟังก์ชันล้วน ใช้ได้ทั้งเบราว์เซอร์และ Node (ต้องมี DecompressionStream)
(function (root) {
  'use strict';
  const SHEETS = { project: 'โครงการ', groups: 'กลุ่ม', parcels: 'แปลง' };
  const HEADERS = {
    project: ['ชื่อโครงการ', 'แสดงราคาบนเว็บ public'],
    groups: ['รหัสกลุ่ม', 'ชื่อกลุ่ม', 'สี', 'สถานะ', 'ราคาต่อไร่'],
    parcels: ['เลขโฉนด', 'กลุ่ม', 'ราคาต่อไร่', 'ไร่', 'งาน', 'ตารางวา'],
  };
  const STATUS_WORDS = {
    sale: ['sale', 'ขาย', 'เสนอขาย'], reserved: ['reserved', 'จอง'], sold: ['sold', 'ขายแล้ว'],
    notForSale: ['notforsale', 'ไม่ขาย', 'ไม่เสนอขาย'],
  };
  const YES = ['yes', 'true', '1', 'y', 'ใช่', 'แสดง'];

  // ----- CSV -----
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    const s = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  // ----- ZIP (อ่านด้วย DecompressionStream เขียนแบบไม่บีบอัด) -----
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function unzip(buffer) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('ไม่ใช่ไฟล์ .xlsx');
    const count = view.getUint16(end + 10, true);
    let p = view.getUint32(end + 16, true);
    const files = {};
    for (let i = 0; i < count; i++) {
      if (view.getUint32(p, true) !== 0x02014b50) throw new Error('ไฟล์ .xlsx เสียหาย');
      const method = view.getUint16(p + 10, true);
      const size = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true), extraLen = view.getUint16(p + 30, true), commentLen = view.getUint16(p + 32, true);
      const local = view.getUint32(p + 42, true);
      const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      files[name] = method === 0 ? data : method === 8 ? await inflate(data) : null;
      p += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (data) => {
    let c = 0xffffffff;
    for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const put = (view, fields) => fields.forEach(([at, v, n]) => (n === 4 ? view.setUint32(at, v, true) : view.setUint16(at, v, true)));
  function zip(entries) {
    const parts = [], central = [];
    let offset = 0;
    for (const [name, text] of Object.entries(entries)) {
      const nameBytes = encoder.encode(name), data = encoder.encode(text), crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      put(local, [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, nameBytes.length, 2]]);
      const head = new DataView(new ArrayBuffer(46));
      put(head, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, nameBytes.length, 2], [42, offset, 4]]);
      parts.push(new Uint8Array(local.buffer), nameBytes, data);
      central.push(new Uint8Array(head.buffer), nameBytes);
      offset += 30 + nameBytes.length + data.length;
    }
    const size = central.reduce((n, a) => n + a.length, 0);
    const total = Object.keys(entries).length;
    const endRecord = new DataView(new ArrayBuffer(22));
    put(endRecord, [[0, 0x06054b50, 4], [8, total, 2], [10, total, 2], [12, size, 4], [16, offset, 4]]);
    return new Blob([...parts, ...central, new Uint8Array(endRecord.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // ----- XLSX -----
  const unescapeXml = (s) => s.replace(/&(lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-f]+));/gi, (m, name, dec, hex) =>
    dec ? String.fromCodePoint(+dec) : hex ? String.fromCodePoint(parseInt(hex, 16)) : { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[name.toLowerCase()]);
  const escapeXml = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const textOf = (xml) => [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1])).join('');
  const columnIndex = (ref) => [...ref.match(/^[A-Z]+/)[0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

  /** -> { ชื่อชีต: แถว[][] } ค่าเป็นข้อความทั้งหมด */
  async function readXlsx(buffer) {
    const files = await unzip(buffer);
    const read = (name) => (files[name] ? decoder.decode(files[name]) : null);
    const workbook = read('xl/workbook.xml');
    if (!workbook) throw new Error('ไม่ใช่ไฟล์ .xlsx');
    const rels = Object.fromEntries([...(read('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) =>
      [tag.match(/\bId="([^"]*)"/)?.[1], tag.match(/\bTarget="([^"]*)"/)?.[1]]));
    const shared = [...(read('xl/sharedStrings.xml') ?? '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
    const sheets = {};
    for (const [tag] of workbook.matchAll(/<sheet\b[^>]*>/g)) {
      const name = unescapeXml(tag.match(/\bname="([^"]*)"/)?.[1] ?? '');
      const target = (rels[tag.match(/\br:id="([^"]*)"/)?.[1]] ?? '').replace(/^\//, '');
      const xml = read(target.startsWith('xl/') ? target : 'xl/' + target);
      if (xml === null) continue;
      const rows = [];
      for (const m of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
        const r = +(m[1].match(/\br="(\d+)"/)?.[1] ?? rows.length + 1) - 1;
        const row = (rows[r] = []);
        for (const c of (m[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const ref = c[1].match(/\br="([A-Z]+\d+)"/)?.[1];
          const type = c[1].match(/\bt="([^"]*)"/)?.[1];
          const body = c[2] ?? '';
          const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
          const value = type === 's' ? shared[+raw] : type === 'inlineStr' ? textOf(body) : raw === undefined ? '' : unescapeXml(raw);
          row[ref ? columnIndex(ref) : row.length] = value ?? '';
        }
      }
      sheets[name] = Array.from(rows, (r) => r ?? []);
    }
    return sheets;
  }

  /** เทมเพลต 3 ชีตพร้อมแถวตัวอย่าง (Blob .xlsx) */
  function makeTemplate(examples = true) {
    const sample = {
      project: [['โครงการตัวอย่าง', 'ไม่']],
      groups: [['A', 'แปลงใหญ่', '#f9a825', 'ขาย', '1500000'], ['B', 'แปลงเล็ก', '#1e88e5', 'จอง', '']],
      parcels: [['1001', 'A', '', '12', '3', '22.4'], ['1002', 'B', '1800000', '', '', '']],
    };
    const cell = (v, r, c) => `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(v)}</t></is></c>`;
    const sheetXml = (key) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      [HEADERS[key], ...(examples ? sample[key] : [])].map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join('')}</row>`).join('') + '</sheetData></worksheet>';
    const keys = Object.keys(SHEETS);
    const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    return zip({
      '[Content_Types].xml': xml + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        keys.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>',
      '_rels/.rels': xml + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml': xml + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>` +
        keys.map((k, i) => `<sheet name="${SHEETS[k]}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>',
      'xl/_rels/workbook.xml.rels': xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        keys.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + '</Relationships>',
      ...Object.fromEntries(keys.map((k, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(k)])),
    });
  }

  // ----- ตรวจรายแถว -----
  const clean = (v) => String(v ?? '').trim();
  const number = (v) => (clean(v) === '' ? undefined : Number(clean(v).replace(/,/g, '')));
  const statusOf = (v) => Object.keys(STATUS_WORDS).find((k) => STATUS_WORDS[k].includes(clean(v).toLowerCase().replace(/\s+/g, '')));
  const table = (rows, key) => {
    const [header = [], ...body] = rows;
    const index = HEADERS[key].map((h) => header.findIndex((c) => clean(c) === h));
    return {
      missing: HEADERS[key].filter((_, i) => index[i] < 0),
      rows: body.map((r, n) => ({ line: n + 2, cells: index.map((i) => (i < 0 ? '' : clean(r[i]))) })).filter((r) => r.cells.some(Boolean)),
    };
  };
  const tenthsOf = (rai = 0, ngan = 0, wa = 0) => Math.round((rai * 400 + ngan * 100 + wa) * 10);
  const isPrice = (n) => Number.isFinite(n) && n >= 0 && n <= 1e12;

  /**
   * ตรวจข้อมูลที่อ่านมาเทียบกับโครงการปัจจุบัน ไม่แก้ project
   * @returns { errors, warnings: [{sheet,line,message}], plan }
   */
  function check(project, sheets) {
    const errors = [], warnings = [];
    const err = (sheet, line, message) => errors.push({ sheet: SHEETS[sheet], line, message });
    const warn = (sheet, line, message) => warnings.push({ sheet: SHEETS[sheet], line, message });
    const plan = { groups: [], parcels: [] };
    const tables = {};
    for (const key of Object.keys(SHEETS)) {
      if (!sheets[SHEETS[key]]) continue;
      tables[key] = table(sheets[SHEETS[key]], key);
      const required = { project: [], groups: ['รหัสกลุ่ม'], parcels: ['เลขโฉนด'] }[key];
      for (const h of tables[key].missing) if (required.includes(h)) err(key, 1, `ไม่พบคอลัมน์ "${h}"`);
    }
    if (!Object.keys(tables).length) err('parcels', 0, 'ไม่พบชีต โครงการ / กลุ่ม / แปลง');
    if (errors.length) return { errors, warnings, plan };

    const p = tables.project?.rows[0];
    if (p) {
      if (p.cells[0].length > 80) err('project', p.line, 'ชื่อโครงการยาวเกิน 80 ตัวอักษร');
      else if (p.cells[0]) plan.name = p.cells[0];
      if (p.cells[1]) plan.showPrice = YES.includes(p.cells[1].toLowerCase());
    }

    const ids = new Set(project.groups.map((g) => g.id));
    const seen = new Set();
    for (const { line, cells: [id, name, color, status, price] } of tables.groups?.rows ?? []) {
      if (!/^[A-Z0-9_-]{1,20}$/.test(id)) { err('groups', line, `รหัสกลุ่ม "${id}" ต้องเป็น A-Z 0-9 _ - ไม่เกิน 20 ตัว`); continue; }
      if (seen.has(id)) { err('groups', line, `รหัสกลุ่ม ${id} ซ้ำในไฟล์`); continue; }
      seen.add(id);
      const g = { id, isNew: !ids.has(id) };
      const before = errors.length;
      if (name) g.name = name.slice(0, 200);
      else if (g.isNew) { err('groups', line, `กลุ่มใหม่ ${id} ต้องมีชื่อ`); continue; }
      if (color) { if (/^#[0-9a-f]{6}$/i.test(color)) g.color = color.toLowerCase(); else err('groups', line, `สี "${color}" ต้องเป็น #RRGGBB`); }
      if (status) { const s = statusOf(status); if (s) g.status = s; else err('groups', line, `สถานะ "${status}" ไม่รู้จัก (ขาย/จอง/ขายแล้ว/ไม่ขาย)`); }
      if (price !== '') { const n = number(price); if (isPrice(n)) g.price = n; else err('groups', line, `ราคา "${price}" ไม่ถูกต้อง`); }
      if (errors.length === before) plan.groups.push(g);
    }
    for (const g of plan.groups) ids.add(g.id);

    const byNo = new Map(project.parcels.map((x) => [x.parcelNo, x]));
    const done = new Set();
    for (const { line, cells: [parcelNo, group, price, rai, ngan, wa] } of tables.parcels?.rows ?? []) {
      const parcel = byNo.get(parcelNo);
      if (!parcel) { err('parcels', line, `ไม่พบโฉนด ${parcelNo} ในโครงการ (ไม่สร้างพิกัดเอง ต้องค้นหาจาก LandsMaps ก่อน)`); continue; }
      if (done.has(parcelNo)) { err('parcels', line, `โฉนด ${parcelNo} ซ้ำในไฟล์`); continue; }
      done.add(parcelNo);
      const item = { parcelNo };
      let bad = false;
      if (group) { if (ids.has(group)) item.group = group; else { err('parcels', line, `ไม่พบกลุ่ม ${group}`); bad = true; } }
      if (price !== '') { const n = number(price); if (isPrice(n)) item.price = n; else { err('parcels', line, `ราคา "${price}" ไม่ถูกต้อง`); bad = true; } }
      const area = [rai, ngan, wa].map(number);
      if (area.some((n) => n !== undefined && !(Number.isFinite(n) && n >= 0))) { err('parcels', line, 'ไร่ งาน ตารางวา ต้องเป็นตัวเลขไม่ติดลบ'); bad = true; }
      else if (area.some((n) => n !== undefined)) {
        if (area[1] >= 4 || area[2] >= 100) warn('parcels', line, 'งานควรน้อยกว่า 4 และตารางวาน้อยกว่า 100');
        const tenths = tenthsOf(...area);
        if (tenths !== parcel.deedTenths) warn('parcels', line, `เนื้อที่ในไฟล์ไม่ตรงกับเนื้อที่ตามโฉนดในโครงการ (${tenths / 10} กับ ${parcel.deedTenths / 10} ตารางวา) ใช้ค่าในโครงการ`);
      }
      if (bad) continue;
      if (item.group || item.price !== undefined) plan.parcels.push(item);
      else warn('parcels', line, `โฉนด ${parcelNo} ไม่มีข้อมูลให้เปลี่ยน`);
    }
    return { errors, warnings, plan };
  }

  /** ใช้แผนที่ผ่าน check แล้วกับสำเนาของโครงการ (ไม่แก้ต้นฉบับ) */
  function apply(project, plan) {
    const result = structuredClone(project);
    for (const { id, name, color, status, price, isNew } of plan.groups) {
      let g = result.groups.find((x) => x.id === id);
      if (!g) result.groups.push((g = { id, name }));
      if (name !== undefined) g.name = name;
      if (color) g.color = color;
      if (status) { g.status = status; g.offered = status !== 'notForSale'; }
      else if (isNew) { g.status = 'sale'; g.offered = true; }
      if (price !== undefined) g.price = price;
    }
    for (const { parcelNo, group, price } of plan.parcels) {
      for (const part of result.parcels.find((x) => x.parcelNo === parcelNo).parts) {
        if (group) { part.group = group; delete part.extraGroups; }
        if (price !== undefined) part.price = price;
      }
    }
    if (plan.showPrice !== undefined) result.showPrice = plan.showPrice;
    return result;
  }

  /** อ่านไฟล์ที่ผู้ใช้เลือก (.xlsx หรือ .csv) -> { ชื่อชีต: แถว[][] } CSV ถือเป็นชีต "แปลง" */
  async function readFile(file) {
    const buffer = await file.arrayBuffer();
    if (/\.csv$/i.test(file.name ?? '')) return { [SHEETS.parcels]: parseCsv(decoder.decode(buffer)) };
    return readXlsx(buffer);
  }

  const api = { SHEETS, HEADERS, parseCsv, readXlsx, readFile, makeTemplate, check, apply };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandImport = api;
})(this);
