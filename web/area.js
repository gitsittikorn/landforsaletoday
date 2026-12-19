// เนื้อที่เก็บเป็นจำนวนเต็มหน่วย "0.1 ตารางวา" เพื่อให้รวมยอดได้แม่นยำ (ใช้ทั้งในเบราว์เซอร์และ Node)
(function (root) {
  'use strict';
  function formatArea(tenths) {
    const rai = Math.floor(tenths / 4000);
    const ngan = Math.floor((tenths % 4000) / 1000);
    return rai + ' ไร่ ' + ngan + ' งาน ' + (tenths % 1000) / 10 + ' ตารางวา';
  }
  const tenthsFromSquareMeters = (m2) => Math.round((m2 / 4) * 10);
  const squareMeters = (tenths) => (tenths * 4) / 10;

  const api = { formatArea, tenthsFromSquareMeters, squareMeters };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandArea = api;
})(this);
