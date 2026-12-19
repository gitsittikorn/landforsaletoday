'use strict';
// เขียนผลลัพธ์เป็น JSON, CSV, GeoJSON, KML และแผนที่ภาพรวม (HTML)
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { findRegion, splitRegion } = require('./regions');
const { areaText } = require('./parcel');

const COLORS = ['#f9a825', '#1e88e5', '#8e24aa', '#00acc1', '#43a047', '#e53935', '#d81b60', '#6d4c41'];

const xml = (v) =>
  String(v ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);

const located = (records) => records.filter((r) => r.status === 'ok');

function toCsv(records) {
  const columns = [
    ['order', (r) => r.order],
    ['parcel_no', (r) => r.parcelNo],
    ['status', (r) => r.status],
    ['parcel_no_from_site', (r) => r.parcelNoFromSite],
    ['parcel_no_match', (r) => r.parcelNoMatch],
    ['province', (r) => r.province],
    ['district', (r) => r.district],
    ['subdistrict', (r) => r.subdistrict],
    ['latitude', (r) => r.latitude],
    ['longitude', (r) => r.longitude],
    ['rai', (r) => r.area?.rai],
    ['ngan', (r) => r.area?.ngan],
    ['square_wa', (r) => r.area?.squareWa],
    ['square_meters', (r) => r.area?.squareMeters],
    ['map_sheet', (r) => r.mapSheet],
    ['has_polygon', (r) => (r.boundary ? 'yes' : 'no')],
    ['google_maps_url', (r) => r.googleMapsUrl],
    ['notes', (r) => [...(r.problems || []), ...(r.warnings || []), r.error].filter(Boolean).join(' | ')],
  ];
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`; // กัน formula injection ใน Excel
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [columns.map((c) => c[0]), ...records.map((r) => columns.map((c) => c[1](r)))];
  // BOM เพื่อให้ Excel อ่านภาษาไทยถูกต้อง
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

function toGeoJson(records) {
  const features = [];
  for (const r of located(records)) {
    const properties = {
      order: r.order,
      parcelNo: r.parcelNo,
      parcelNoMatch: r.parcelNoMatch,
      subdistrict: r.subdistrict,
      district: r.district,
      province: r.province,
      area: r.area.text,
      squareMeters: r.area.squareMeters,
      googleMapsUrl: r.googleMapsUrl,
    };
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [r.longitude, r.latitude] },
      properties: { ...properties, kind: 'location' },
    });
    if (r.boundary) {
      features.push({ type: 'Feature', geometry: r.boundary, properties: { ...properties, kind: 'boundary' } });
    }
  }
  return { type: 'FeatureCollection', features };
}

function kmlPolygon(rings) {
  const ring = (c) => `<LinearRing><coordinates>${c.map(([lon, lat]) => `${lon},${lat},0`).join(' ')}</coordinates></LinearRing>`;
  const [outer, ...holes] = rings;
  return (
    `<Polygon><outerBoundaryIs>${ring(outer)}</outerBoundaryIs>` +
    holes.map((h) => `<innerBoundaryIs>${ring(h)}</innerBoundaryIs>`).join('') +
    '</Polygon>'
  );
}

function toKml(records, splitLines = []) {
  const placemarks = located(records).map((r) => {
    const point = `<Point><coordinates>${r.longitude},${r.latitude},0</coordinates></Point>`;
    let geometry = point;
    if (r.boundary) {
      const polygons = r.boundary.type === 'Polygon' ? [r.boundary.coordinates] : r.boundary.coordinates;
      geometry = `<MultiGeometry>${point}${polygons.map(kmlPolygon).join('')}</MultiGeometry>`;
    }
    const description = `ต.${r.subdistrict} อ.${r.district} จ.${r.province}\n${r.area.text}\n${r.googleMapsUrl}`;
    return `  <Placemark><name>${r.order}. โฉนด ${xml(r.parcelNo)}</name><description>${xml(description)}</description>${geometry}</Placemark>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <name>แปลงที่ดิน LandsMaps</name>
${[...placemarks, ...splitLines.map(splitPlacemark)].join('\n')}
</Document>
</kml>
`;
}

const SPLIT_NOTE = 'แนวแบ่งโดยประมาณเพื่อประกอบการเสนอขายเบื้องต้น ไม่ใช่แนวเขตจากการรังวัดของกรมที่ดิน';

/** เตรียมข้อมูลแบ่งขายของแต่ละแปลง (ไม่แก้ข้อมูลโฉนดต้นฉบับ) */
function splitFor(record, splits) {
  const split = splits.find((s) => String(s.parcelNo) === record.parcelNo);
  if (!split) return null;
  const total = record.area.squareMeters;
  const offered = split.offeredSquareMeters;
  if (!(offered > 0 && offered < total)) throw new Error(`พื้นที่เสนอขายของโฉนด ${record.parcelNo} ต้องมากกว่า 0 และน้อยกว่า ${total} ตร.ม.`);
  const remaining = Number((total - offered).toFixed(2));
  const line = (label, m2) => `${label} ${areaText(m2)} (${m2.toLocaleString('en-US')} ตร.ม.)`;
  return {
    ratio: offered / total,
    titleSquareMeters: total,
    offeredSquareMeters: offered,
    remainingSquareMeters: remaining,
    lines: [line('พื้นที่ตามโฉนด', total), line('พื้นที่เสนอขาย', offered), line('พื้นที่คงเหลือ', remaining)],
    remainderColor: '#d9d9d9',
  };
}

const splitProperties = (s) => ({
  kind: 'subdivision-line',
  approximate: true,
  order: s.order,
  parcelNo: s.parcelNo,
  titleSquareMeters: s.titleSquareMeters,
  offeredSquareMeters: s.offeredSquareMeters,
  remainingSquareMeters: s.remainingSquareMeters,
  offeredRatioPercent: Number((s.ratio * 100).toFixed(8)),
  note: SPLIT_NOTE,
});

function splitFeature(s) {
  const geometry = s.segments.length === 1
    ? { type: 'LineString', coordinates: s.segments[0] }
    : { type: 'MultiLineString', coordinates: s.segments };
  return { type: 'Feature', geometry, properties: splitProperties(s) };
}

function splitPlacemark(s) {
  const lines = s.segments.map((seg) => `<LineString><coordinates>${seg.map(([lon, lat]) => `${lon},${lat},0`).join(' ')}</coordinates></LineString>`);
  const geometry = lines.length === 1 ? lines[0] : `<MultiGeometry>${lines.join('')}</MultiGeometry>`;
  const data = Object.entries(splitProperties(s)).map(([k, v]) => `<Data name="${k}"><value>${xml(v)}</value></Data>`).join('');
  return `  <Placemark><name>แนวแบ่งโดยประมาณ โฉนด ${xml(s.parcelNo)}</name><description>${xml(SPLIT_NOTE)}</description><Style><LineStyle><color>ffffffff</color><width>2</width></LineStyle></Style><ExtendedData>${data}</ExtendedData>${geometry}</Placemark>`;
}

/** tiles: [{ bbox: [west, south, east, north], png: Buffer }] ภาพเส้นแปลงที่เบราว์เซอร์ได้รับจากเว็บ */
function toMapHtml(records, tiles, splits = []) {
  const points = located(records).map((r) => {
    const split = splitFor(r, splits);
    const detail = split ? split.lines.map(xml).join('<br>') : xml(r.area.text);
    return {
    split,
    parcelNo: r.parcelNo,
    order: r.order,
    color: COLORS[(r.order - 1) % COLORS.length],
    squareMeters: r.area.squareMeters,
    lat: r.latitude,
    lon: r.longitude,
    boundary: r.boundary,
    popup: `<b>${r.order}. โฉนด ${xml(r.parcelNo)}</b><br>ต.${xml(r.subdistrict)}<br>${detail}<br><a href="${xml(r.googleMapsUrl)}" target="_blank">Google Maps</a>`,
    label: `${r.order}. โฉนด ${xml(r.parcelNo)} — ${detail}`,
    };
  });
  const overlays = tiles.map((t) => ({ bbox: t.bbox, url: `data:image/png;base64,${t.png.toString('base64')}` }));
  const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>แผนที่ภาพรวมแปลงที่ดิน</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
  html, body, #map { height: 100%; margin: 0; font-family: "Leelawadee UI", Tahoma, sans-serif; }
  .num { color: #fff; }
  .num span { display: block; border: 2px solid #fff; border-radius: 50%; width: 18px; height: 18px; line-height: 18px; font-size: 12px; text-align: center; font-weight: bold; box-shadow: 0 1px 4px #000a; }
  .swatch { display: inline-block; width: 11px; height: 11px; margin-right: 6px; border-radius: 2px; }
  .info { background: #fff; padding: 8px 12px; border-radius: 6px; box-shadow: 0 1px 6px #0006; font-size: 13px; max-width: 460px; }
</style>
</head>
<body>
<div id="map"></div>
<script>
const points = ${json(points)};
const overlays = ${json(overlays)};
const findRegion = ${findRegion.toString()};
const splitRegion = ${splitRegion.toString()};
${paintParcels.toString()}
const map = L.map('map', { maxZoom: 21, zoomSnap: 0.25 });
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
  maxZoom: 21, maxNativeZoom: 18, attribution: 'ภาพถ่าย: Esri World Imagery | เส้นแปลง: LandsMaps กรมที่ดิน'
}).addTo(map);
(async () => {
const painted = await paintParcels(points, overlays);
for (const p of painted) if (p.fill) L.imageOverlay(p.fill.url, p.fill.bounds).addTo(map);
const lines = L.layerGroup(overlays.map(o => L.imageOverlay(o.url, [[o.bbox[1], o.bbox[0]], [o.bbox[3], o.bbox[2]]]))).addTo(map);
L.control.layers(null, { 'เส้นรูปแปลง (ภาพจาก LandsMaps)': lines }).addTo(map);
for (const p of points) {
  if (p.boundary) L.geoJSON(p.boundary, { style: { color: p.color, weight: 3, fillOpacity: 0.35 } }).addTo(map);
  const result = painted.find(x => x.order === p.order);
  const at = result && result.fill ? result.fill.label : [p.lat, p.lon];
  L.marker(at, { icon: L.divIcon({ className: 'num', html: '<span style="background:' + p.color + '">' + p.order + '</span>', iconSize: [22, 22] }) }).bindPopup(p.popup).addTo(map);
}
if (points.length) {
  // ให้เห็นทั้งแปลงที่ระบายสี ไม่ใช่เฉพาะจุดพิกัด
  const all = L.latLngBounds(points.map(p => [p.lat, p.lon]));
  for (const p of painted) if (p.fill) all.extend(p.fill.bounds);
  map.fitBounds(all, { maxZoom: 19, padding: [30, 30] });
}
else map.setView([8.29, 98.3], 12);
window.splitResults = [];
for (const p of points) {
  const result = painted.find(x => x.order === p.order);
  if (!p.split || !result || !result.fill) continue;
  // แนวแบ่ง: เส้นประสีขาว อยู่ภายในแปลงเท่านั้น
  for (const seg of result.fill.segments) {
    L.polyline(seg.map(([lon, lat]) => [lat, lon]), { color: '#fff', weight: 2, dashArray: '5 4', opacity: 1, interactive: false }).addTo(map);
  }
  window.splitResults.push(Object.assign({ order: p.order, parcelNo: p.parcelNo, segments: result.fill.segments, paintedOfferedRatio: result.fill.offeredShare }, p.split));
}
window.parcelFills = painted.map(p => ({ order: p.order, ratio: p.ratio, painted: !!p.fill }));
const info = L.control({ position: 'bottomright' });
info.onAdd = () => {
  const d = L.DomUtil.create('div', 'info');
  d.innerHTML = points.map(p => {
    const painted_ = painted.find(x => x.order === p.order);
    const swatch = c => '<span class="swatch" style="background:' + c + '"></span>';
    const note = painted_ && painted_.fill ? '' : ' (ไม่ได้ระบายสี)';
    if (!p.split) return swatch(p.color) + p.label + note;
    return swatch(p.color) + p.order + '. โฉนด ' + p.parcelNo + note + '<br>' +
      [swatch('transparent') + p.split.lines[0], swatch(p.color) + p.split.lines[1], swatch(p.split.remainderColor) + p.split.lines[2]].map(t => '&emsp;' + t).join('<br>');
  }).join('<br>') + '<br><small>สีแปลงประมาณจากภาพเส้นแปลง ไม่ใช่ขอบเขตรังวัด<br>ตำแหน่งและเส้นแปลงแสดงโดยสังเขป ใช้อ้างอิงทางกฎหมายไม่ได้</small>';
  return d;
};
info.addTo(map);
window.mapReady = true;
})();
</script>
</body>
</html>
`;
}

/** โค้ดฝั่งเบราว์เซอร์ (ฝังใน map.html): รวมภาพเส้นแปลงแล้วระบายพื้นที่รอบหมุดของแต่ละแปลง */
async function paintParcels(points, overlays) {
  if (!points.length || !overlays.length) return [];
  const images = await Promise.all(overlays.map(o => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ img, bbox: o.bbox });
    img.onerror = () => resolve(null);
    img.src = o.url;
  })));
  const tiles = images.filter(Boolean).sort((a, b) => (b.bbox[2] - b.bbox[0]) - (a.bbox[2] - a.bbox[0]));
  const west = Math.min(...tiles.map(t => t.bbox[0])), south = Math.min(...tiles.map(t => t.bbox[1]));
  const east = Math.max(...tiles.map(t => t.bbox[2])), north = Math.max(...tiles.map(t => t.bbox[3]));
  let res = Math.min(...tiles.map(t => t.bbox[2] - t.bbox[0])) / 256; // องศาต่อพิกเซล
  res = Math.max(res, (east - west) / 4000, (north - south) / 4000);
  const width = Math.ceil((east - west) / res), height = Math.ceil((north - south) / res);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const covered = Object.assign(document.createElement('canvas'), { width, height });
  const cctx = covered.getContext('2d', { willReadFrequently: true });
  // วาดภาพหยาบก่อน แล้วให้ภาพละเอียดกว่าแทนที่
  for (const { img, bbox } of tiles) {
    const x = Math.round((bbox[0] - west) / res), y = Math.round((north - bbox[3]) / res);
    const w = Math.round((bbox[2] - west) / res) - x, h = Math.round((north - bbox[1]) / res) - y;
    ctx.clearRect(x, y, w, h);
    ctx.drawImage(img, x, y, w, h);
    cctx.fillRect(x, y, w, h);
  }
  const lineAlpha = ctx.getImageData(0, 0, width, height).data;
  const coverAlpha = cctx.getImageData(0, 0, width, height).data;
  const wall = new Uint8Array(width * height), outside = new Uint8Array(width * height);
  for (let i = 0; i < wall.length; i++) {
    outside[i] = coverAlpha[i * 4 + 3] ? 0 : 1;
    wall[i] = outside[i] || lineAlpha[i * 4 + 3] > 40 ? 1 : 0;
  }

  return points.map((p) => {
    const pixelM2 = (res * 111320 * Math.cos(p.lat * Math.PI / 180)) * (res * 110574);
    const expected = p.squareMeters / pixelM2;
    const region = findRegion(wall, outside, width, height,
      Math.floor((p.lon - west) / res), Math.floor((north - p.lat) / res), expected * 1.5);
    if (!region) return { order: p.order, ratio: null, fill: null };
    const xs = region.pixels.map(i => i % width), ys = region.pixels.map(i => Math.floor(i / width));
    const minX = xs.reduce((a, b) => Math.min(a, b)), maxX = xs.reduce((a, b) => Math.max(a, b));
    const minY = ys.reduce((a, b) => Math.min(a, b)), maxY = ys.reduce((a, b) => Math.max(a, b));
    const pad = 2; // ขยายสีให้ชิดกึ่งกลางเส้น
    const out = Object.assign(document.createElement('canvas'), { width: maxX - minX + 1 + pad * 2, height: maxY - minY + 1 + pad * 2 });
    const octx = out.getContext('2d');
    octx.fillStyle = p.color;
    xs.forEach((x, i) => octx.fillRect(x - minX, ys[i] - minY, pad * 2 + 1, pad * 2 + 1));
    let count = 0;
    const alpha = octx.getImageData(0, 0, out.width, out.height).data;
    for (let i = 3; i < alpha.length; i += 4) if (alpha[i]) count++;
    // ค่าเฉลี่ยระหว่างพื้นที่ด้านในเส้นกับพื้นที่ที่ขยายแล้ว เทียบกับเนื้อที่ตามโฉนด
    const ratio = (region.pixels.length + count) / 2 / expected;
    if (ratio < 0.8 || ratio > 1.2) return { order: p.order, ratio, fill: null };
    let segments = [], offeredShare = null, partUrls = null, restLabel = null;
    if (p.split) {
      const split = splitRegion(region.pixels, width, p.split.ratio, Math.cos(p.lat * Math.PI / 180));
      // ระบายส่วนคงเหลือเป็นสีเทา โดยคงรูปทรงเดิมของแปลงไว้
      const image = octx.getImageData(0, 0, out.width, out.height);
      const rgb = [1, 3, 5].map(i => parseInt(p.split.remainderColor.slice(i, i + 2), 16));
      for (let i = 0; i < image.data.length; i += 4) {
        const x = minX - pad + (i / 4) % out.width, y = minY - pad + Math.floor(i / 4 / out.width);
        if (image.data[i + 3] && !split.isFirst(x, y)) image.data.set(rgb, i);
      }
      octx.putImageData(image, 0, 0);
      partUrls = [true, false].map(first => {
        const part = new ImageData(new Uint8ClampedArray(image.data), out.width, out.height);
        for (let i = 0; i < part.data.length; i += 4) {
          const x = minX - pad + (i / 4) % out.width, y = minY - pad + Math.floor(i / 4 / out.width);
          part.data[i + 3] = part.data[i + 3] && split.isFirst(x, y) === first ? 102 : 0; // ความทึบ 0.4
        }
        const c = Object.assign(document.createElement('canvas'), { width: out.width, height: out.height });
        c.getContext('2d').putImageData(part, 0, 0);
        return c.toDataURL();
      });
      const rest = region.pixels.filter(i => !split.isFirst(i % width, Math.floor(i / width)));
      const mx = rest.reduce((s, i) => s + i % width, 0) / rest.length, my = rest.reduce((s, i) => s + Math.floor(i / width), 0) / rest.length;
      const away = i => Math.hypot(i % width - mx, Math.floor(i / width) - my);
      const middle = rest.reduce((a, b) => (away(a) <= away(b) ? a : b));
      restLabel = [north - (Math.floor(middle / width) + 0.5) * res, west + (middle % width + 0.5) * res];
      offeredShare = region.pixels.filter(i => split.isFirst(i % width, Math.floor(i / width))).length / region.pixels.length;
      segments = split.segments.map(seg => seg.map(([x, y]) => [
        Number((west + (x + 0.5) * res).toFixed(8)), Number((north - (y + 0.5) * res).toFixed(8))]));
    }
    const translucent = Object.assign(document.createElement('canvas'), { width: out.width, height: out.height });
    const tctx = translucent.getContext('2d');
    tctx.globalAlpha = 0.4;
    tctx.drawImage(out, 0, 0);
    const left = west + (minX - pad) * res, top = north - (minY - pad) * res;
    return {
      order: p.order,
      ratio,
      fill: {
        url: translucent.toDataURL(),
        segments,
        offeredShare,
        partUrls,
        restLabel,
        bounds: [[top - out.height * res, left], [top, left + out.width * res]],
        label: [north - (region.label[1] + 0.5) * res, west + (region.label[0] + 0.5) * res],
      },
    };
  });
}

/**
 * บันทึก map.png / map.webp จาก map.html (ต้องต่ออินเทอร์เน็ต)
 * และเพิ่มแนวแบ่งที่คำนวณได้ลงใน GeoJSON / KML
 */
async function renderMap(context, dir, records) {
  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto(pathToFileURL(path.join(dir, 'map.html')).href);
    await page.waitForFunction(() => window.mapReady, null, { timeout: 60000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    const png = await page.screenshot({ path: path.join(dir, 'map.png') });
    const webp = await page.evaluate(async (base64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + base64;
      await img.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
      canvas.getContext('2d').drawImage(img, 0, 0);
      return canvas.toDataURL('image/webp', 0.92).split(',')[1];
    }, png.toString('base64'));
    fs.writeFileSync(path.join(dir, 'map.webp'), Buffer.from(webp, 'base64'));

    const { fills, splits } = await page.evaluate(() => ({ fills: window.parcelFills, splits: window.splitResults }));
    const geojson = toGeoJson(records);
    geojson.features.push(...splits.map(splitFeature));
    fs.writeFileSync(path.join(dir, 'parcels.geojson'), JSON.stringify(geojson, null, 2), 'utf8');
    fs.writeFileSync(path.join(dir, 'parcels.kml'), toKml(records, splits), 'utf8');
    return { fills, splits };
  } finally {
    await page.close();
  }
}

function writeOutputs(dir, records, tiles, meta, splits = []) {
  fs.mkdirSync(dir, { recursive: true });
  const write = (name, content) => fs.writeFileSync(path.join(dir, name), content, 'utf8');
  write('parcels.json', JSON.stringify({ ...meta, generatedAt: new Date().toISOString(), parcels: records }, null, 2));
  write('parcels.csv', toCsv(records));
  write('parcels.geojson', JSON.stringify(toGeoJson(records), null, 2));
  write('parcels.kml', toKml(records));
  write('map.html', toMapHtml(records, tiles, splits));
}

module.exports = { toCsv, toGeoJson, toKml, toMapHtml, writeOutputs, renderMap, paintParcels, findRegion, splitRegion, COLORS };
