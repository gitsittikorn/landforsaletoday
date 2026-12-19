// ข้อความอธิบายเมื่อระบบใช้งานไม่ได้หรือแสดงผลไม่เหมือนเดิม (ใช้ทั้งในเบราว์เซอร์และ Node)
(function (root) {
  'use strict';
  // โควตาฟรีของ Cloudflare รีเซ็ตเวลา 00:00 UTC
  const RESET = '07:00 น. (เวลาไทย)';
  const NOTICES = {
    quota: { title: 'ใช้งานถึงโควตาของวันนี้แล้ว', cause: 'ระบบใช้บริการฟรีของ Cloudflare ซึ่งจำกัดจำนวนการใช้งานต่อวัน', action: 'ลองใหม่หลัง ' + RESET },
    cpu: { title: 'เซิร์ฟเวอร์ประมวลผลเกินขีดจำกัด', cause: 'คำขอใช้เวลาประมวลผลเกินที่แพ็กเกจกำหนด', action: 'รอสักครู่แล้วลองใหม่ หากเกิดซ้ำให้แจ้งผู้ดูแลระบบ' },
    nodata: { title: 'ยังไม่มีข้อมูลแผนที่', cause: 'ผู้ดูแลระบบยังไม่ได้อัปโหลดข้อมูล', action: 'แจ้งผู้ดูแลระบบ' },
    offline: { title: 'ไม่มีการเชื่อมต่ออินเทอร์เน็ต', cause: 'อุปกรณ์ติดต่อเซิร์ฟเวอร์ไม่ได้', action: 'ตรวจ Wi-Fi หรือสัญญาณมือถือ แล้วลองใหม่' },
    server: { title: 'ระบบขัดข้องชั่วคราว', cause: 'เซิร์ฟเวอร์ตอบกลับผิดปกติ', action: 'รอสักครู่แล้วลองใหม่ หากยังไม่ได้ให้แจ้งผู้ดูแลระบบพร้อมรหัสด้านล่าง' },
    tiles: { title: 'ภาพดาวเทียมโหลดไม่ครบ', cause: 'บริการภาพถ่ายดาวเทียม (Esri) ไม่ตอบสนอง ถูกจำกัดการใช้งาน หรือเครือข่ายบล็อกไว้', action: 'ข้อมูลแปลงและเส้นแปลงยังใช้ได้ตามปกติ ลองโหลดหน้าใหม่ภายหลัง' },
  };

  /** จัดประเภทจากคำตอบของเซิร์ฟเวอร์ (body อาจเป็น JSON ของเรา หรือหน้า error ของ Cloudflare) */
  function classify(status, body) {
    const text = String(body || '');
    if (/"error"\s*:\s*"no-data"/.test(text)) return 'nodata';
    if (status === 429 || /"error"\s*:\s*"quota"|\b10(15|27)\b/.test(text)) return 'quota';
    if (/\b1102\b|exceeded resource limits/i.test(text)) return 'cpu';
    return 'server';
  }

  const api = { NOTICES, classify };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandNotice = api;
})(this);
