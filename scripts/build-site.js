'use strict';
// Static build (ไม่มีข้อมูลแปลงที่ดิน) -> dist/site
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const out = path.join(ROOT, 'dist', 'site');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'vendor'), { recursive: true });
for (const name of ['index.html', 'app.js', 'app.css', 'area.js', 'view.js', 'notice.js', 'unify.js', 'project.js', 'editor.js', 'publish.js', 'importer.js', 'layers.js', 'layerui.js', 'importui.js', 'collect.js', 'collectui.js', 'i18n.js', 'measure.js', 'draw.js', 'move.js', 'tools.js', 'sheet.js', 'login.js', 'favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'login.html', 'login.css']) {
  fs.copyFileSync(path.join(ROOT, 'web', name), path.join(out, name));
}
const leaflet = path.dirname(require.resolve('leaflet/dist/leaflet.js'));
for (const name of ['leaflet.js', 'leaflet.css']) fs.copyFileSync(path.join(leaflet, name), path.join(out, 'vendor', name));
console.log('สร้าง dist/site แล้ว');
