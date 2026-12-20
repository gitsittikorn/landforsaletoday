'use strict';
/* global L, LandArea, LandView, LandNotice, LandUnify, LandProject */
(async () => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const toLogin = (reason) =>
    location.replace('/login?' + (reason ? 'reason=' + reason + '&' : '') + 'next=' + encodeURIComponent(location.pathname + location.search));

  // modal แจ้งสาเหตุ: kind เป็นชื่อใน LandNotice.NOTICES หรือ 'help' (แสดงทุกสาเหตุ)
  function notify(kind, code = '') {
    const help = kind === 'help';
    const notice = help ? { title: 'ใช้งานไม่ได้ เกิดจากอะไรได้บ้าง', cause: '', action: '' } : LandNotice.NOTICES[kind];
    $('notice').dataset.kind = kind;
    $('notice-title').textContent = notice.title;
    $('notice-cause').textContent = notice.cause;
    $('notice-action').textContent = notice.action;
    $('notice-code').textContent = code ? 'รหัส: ' + code : '';
    const all = help
      ? [...Object.values(LandNotice.NOTICES),
         { title: 'ถูกพากลับหน้า Login', cause: 'เข้าใช้ได้ครั้งละ 1 ชั่วโมง', action: 'เข้าสู่ระบบใหม่' },
         { title: 'Login ไม่ได้ชั่วคราว', cause: 'ใส่รหัสผิด 5 ครั้งภายใน 15 นาที', action: 'รอ 15 นาที' },
         { title: 'เห็นหน้า error ของ Cloudflare (เช่น 1027)', cause: 'ถึงโควตาของวันนี้', action: 'ลองใหม่หลัง 07:00 น.' }]
      : [];
    $('notice-all').replaceChildren(...all.map((n) => el('li', {}, el('b', { textContent: n.title }), el('span', { textContent: n.cause + ' · ' + n.action }))));
    if (!$('notice').open) $('notice').showModal();
  }
  $('notice-close').addEventListener('click', () => $('notice').close());
  $('notice-retry').addEventListener('click', () => location.reload());
  $('help').addEventListener('click', () => notify('help'));
  window.addEventListener('offline', () => notify('offline'));
  window.addEventListener('online', () => $('notice').dataset.kind === 'offline' && $('notice').close());

  const getJson = async (url) => {
    let response;
    try {
      response = await fetch(url, { credentials: 'same-origin' });
    } catch {
      throw Object.assign(new Error('เชื่อมต่อไม่ได้'), { kind: 'offline' });
    }
    if (response.status === 401) {
      toLogin('expired');
      return new Promise(() => {});
    }
    if (!response.ok) {
      const kind = LandNotice.classify(response.status, await response.text().catch(() => ''));
      throw Object.assign(new Error('HTTP ' + response.status), { kind });
    }
    return response.json();
  };

  // กลับมาจากปุ่ม Back ต้องตรวจ session ใหม่
  window.addEventListener('pageshow', (e) => e.persisted && location.reload());

  const { DEFAULT_ID } = LandProject;
  const wantedId = new URLSearchParams(location.search).get('project');
  let projects = null; // null = เว็บชุดนี้ไม่เปิดการจัดการโครงการ (public)
  let current = { id: DEFAULT_ID, name: '' };

  /** โหลดข้อมูลของโครงการที่เลือก ทุกโครงการผ่านโครงสร้างเดียวกัน */
  async function loadProject() {
    const response = await fetch('/api/projects', { credentials: 'same-origin' }).catch(() => null);
    if (response?.ok) projects = await response.json();
    else if (response && response.status !== 404) await getJson('/api/projects'); // ให้ getJson แจ้งสาเหตุ
    current = projects?.find((p) => p.id === wantedId) ?? projects?.[0] ?? current;
    if (current.id === DEFAULT_ID) return LandProject.fromBundle(await getJson('/api/data'));
    const record = await getJson('/api/projects/' + current.id);
    if (!record.project) return LandProject.empty();
    return { project: record.project, assets: await getJson('/api/assets/' + record.assetsKey) };
  }

  let loaded, data;
  try {
    const session = await getJson('/api/session');
    // session หมดอายุ: กลับหน้า Login (ตรวจซ้ำเมื่อกลับมาที่แท็บ เพราะตัวจับเวลาอาจหยุดตอนพักเครื่อง)
    const expiresAt = Date.now() + session.expiresIn * 1000;
    const checkExpiry = () => Date.now() >= expiresAt && toLogin('expired');
    setTimeout(() => toLogin('expired'), session.expiresIn * 1000);
    document.addEventListener('visibilitychange', checkExpiry);
    loaded = await loadProject();
    data = LandProject.toBundle(loaded.project, loaded.assets);
  } catch (error) {
    $('total').textContent = 'โหลดข้อมูลไม่สำเร็จ (' + error.message + ')';
    notify(error.kind || 'server', error.message);
    return;
  }

  const available = data.groups.map((g) => g.id);
  const view = LandView.parseView(location.search, available);
  const selected = new Set(view.groups);

  const link = data.accessLink; // ข้อมูลชุดเก่าไม่มีทางเชื่อม: ซ่อนตัวเลือก
  let access = Boolean(link) && view.access;
  const map = L.map('map', { maxZoom: 21, zoomSnap: 0.25, zoomControl: false });
  L.control.zoom({ position: 'topright' }).addTo(map);
  const satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 21, maxNativeZoom: 18, attribution: 'ภาพถ่าย: Esri World Imagery | เส้นแปลง: LandsMaps กรมที่ดิน',
  }).addTo(map);
  // เตือนครั้งเดียวเมื่อภาพดาวเทียมโหลดไม่ได้หลายแผ่น
  let tileFailures = 0;
  satellite.on('tileerror', () => ++tileFailures === 6 && navigator.onLine && !$('notice').open && notify('tiles'));
  map.createPane('fills').style.zIndex = 350;
  map.createPane('parcelLines').style.zIndex = 360;

  const lines = L.layerGroup(
    data.tiles.map((t) => L.imageOverlay(t.url, [[t.bbox[1], t.bbox[0]], [t.bbox[3], t.bbox[2]]], { pane: 'parcelLines' }))
  ).addTo(map);

  const popupFor = (u) => {
    const box = el('div', {}, el('b', { textContent: `${u.order}. โฉนด ${u.parcelNo}` }));
    if (u.subdistrict) box.append(el('div', { textContent: 'ต.' + u.subdistrict }));
    for (const [label, tenths] of u.details) {
      box.append(el('div', { textContent: `${label} ${LandArea.formatArea(tenths)} (${LandArea.squareMeters(tenths).toLocaleString('en-US')} ตร.ม.)` }));
    }
    box.append(el('a', { href: u.googleMapsUrl, target: '_blank', rel: 'noopener noreferrer', textContent: 'Google Maps' }));
    return box;
  };

  function loadImage(url) {
    const img = new Image();
    img.src = url;
    return img.decode().then(() => img);
  }

  // ชั้นแผนที่ของแต่ละแปลง และภาพ mask สำหรับตรวจว่าคลิกโดนแปลงใด (กรอบภาพของแปลงแนวทแยงซ้อนกัน)
  const units = data.units.map((u) => {
    const layers = [];
    if (u.fill) layers.push(L.imageOverlay(u.fill.url, u.fill.bounds, { pane: 'fills', className: 'fill' }));
    const marker = L.marker(u.marker, {
      title: 'โฉนด ' + u.parcelNo,
      icon: L.divIcon({
        className: 'num' + (u.offered ? '' : ' unsold'),
        html: `<span style="background:${u.color}">${Number(u.order)}</span>`,
        iconSize: u.offered ? [22, 22] : [18, 18],
      }),
    }).bindPopup(popupFor(u), { autoPanPadding: [56, 24] }); // เว้นที่ให้ปุ่มซูม
    layers.push(marker);

    const mask = document.createElement('canvas');
    const loaded = !u.fill ? Promise.resolve() : loadImage(u.fill.url).then((img) => {
      mask.width = img.width;
      mask.height = img.height;
      mask.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
    });
    return { ...u, pin: marker, layers, mask, loaded, group_: L.layerGroup(layers) };
  });

  const splitLines = data.splitLines.map((s) => ({
    groups: s.groups,
    layer: L.layerGroup(
      s.segments.map((seg) =>
        L.polyline(seg.map(([lon, lat]) => [lat, lon]), { color: '#fff', weight: 2, dashArray: '5 4', opacity: 1, interactive: false, className: 'split' })
      )
    ),
  }));

  // ทางเชื่อมแปลงเล็ก: สีเทาเข้ม ขอบเส้นประ แยกจากพื้นที่ขาย และไม่อยู่ใน units จึงไม่ถูกรวมยอด
  const accessLayer = L.layerGroup(
    link ? [
      L.polygon(link.rings, { stroke: false, fillColor: '#757575', fillOpacity: 0.75, interactive: false, className: 'access' }),
      L.polygon(link.rings, { color: '#212121', weight: 4, fill: false, interactive: false }),
      L.polygon(link.rings, { color: '#fff', weight: 2, dashArray: '6 5', fill: false, interactive: false }),
    ] : []
  );
  const accessPopup = () => el('div', {}, el('b', { textContent: 'ทางเชื่อมแปลงเล็ก' }),
    el('div', { textContent: `ส่วนหนึ่งของแปลงลำดับที่ ${link.order}` }),
    el('div', { textContent: `พื้นที่โดยประมาณ ${LandArea.formatArea(link.tenths)}` }),
    el('div', { textContent: 'ไม่รวมในพื้นที่ขาย' }));

  map.on('click', (e) => {
    const { lat, lng } = e.latlng;
    if (access && link.rings.some((ring) => LandView.insideRing(lat, lng, ring))) {
      L.popup().setLatLng(e.latlng).setContent(accessPopup()).openOn(map);
      return;
    }
    if (unified) {
      if (merged && merged.contains(lat, lng)) L.popup().setLatLng(e.latlng).setContent(merged.popup()).openOn(map);
      return;
    }
    for (const u of units) {
      if (!selected.has(u.group) || !u.fill || !u.mask.width) continue;
      const [[south, west], [north, east]] = u.fill.bounds;
      if (lat < south || lat > north || lng < west || lng > east) continue;
      const x = Math.floor(((lng - west) / (east - west)) * u.mask.width);
      const y = Math.floor(((north - lat) / (north - south)) * u.mask.height);
      if (u.mask.getContext('2d').getImageData(x, y, 1, 1).data[3]) {
        L.popup().setLatLng(e.latlng).setContent(popupFor(u)).openOn(map);
        return;
      }
    }
  });

  const panelPadding = () => {
    const panel = $('panel').getBoundingClientRect();
    return window.matchMedia('(max-width: 700px)').matches
      ? { paddingTopLeft: [24, 24], paddingBottomRight: [24, panel.height + 24] }
      : { paddingTopLeft: [panel.right + 24, 24], paddingBottomRight: [56, 40] };
  };

  function fit() {
    const bounds = L.latLngBounds([]);
    for (const u of units) {
      if (!selected.has(u.group)) continue;
      if (u.fill) bounds.extend(u.fill.bounds);
      bounds.extend(u.marker);
    }
    if (bounds.isValid()) map.fitBounds(bounds, { maxZoom: 19, animate: false, ...panelPadding() });
  }

  // ----- มุมมองผืนรวม -----
  const UNIFIED_COLOR = '#43a047';
  const SEAM = 2; // ปิดรอยต่อกว้างไม่เกิน 4 พิกเซล (ความหนาเส้นแปลง)
  const SPECK = 80; // รูเล็กกว่านี้คือเศษตรงจุดตัดเส้น
  let unified = view.unified;
  let merged = null; // ผืนรวมที่แสดงอยู่
  let version = 0;
  let tileImages = null;

  const mergedFill = L.layerGroup();
  const mergedLines = L.layerGroup();
  const showLines = () => {
    const wanted = $('lines').checked ? (merged ? mergedLines : lines) : null;
    for (const layer of [lines, mergedLines]) layer[layer === wanted ? 'addTo' : 'removeFrom'](map);
  };

  /** รวม mask ของแปลงที่เลือกลงบนกริดเดียวกับภาพต้นฉบับ (ทุกแปลงใช้ความละเอียดเท่ากัน) */
  function mergeMasks(chosen, others) {
    const first = chosen[0];
    const res = (first.fill.bounds[1][1] - first.fill.bounds[0][1]) / first.mask.width;
    const margin = SEAM + 2;
    const west = Math.min(...chosen.map((u) => u.fill.bounds[0][1])) - margin * res;
    const north = Math.max(...chosen.map((u) => u.fill.bounds[1][0])) + margin * res;
    const place = (u) => ({
      x: Math.round((u.fill.bounds[0][1] - west) / res),
      y: Math.round((north - u.fill.bounds[1][0]) / res),
      width: u.mask.width,
      height: u.mask.height,
    });
    const width = Math.max(...chosen.map((u) => place(u).x + u.mask.width)) + margin;
    const height = Math.max(...chosen.map((u) => place(u).y + u.mask.height)) + margin;
    const part = (u) => {
      const p = place(u);
      const rgba = u.mask.getContext('2d').getImageData(0, 0, p.width, p.height).data;
      // ตัดส่วนที่อยู่นอกกริดของพื้นที่ที่เลือก
      const x0 = Math.max(0, -p.x), y0 = Math.max(0, -p.y);
      const w = Math.min(p.width, width - p.x) - x0, h = Math.min(p.height, height - p.y) - y0;
      if (w <= 0 || h <= 0) return null;
      const alpha = new Uint8Array(w * h);
      for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) alpha[row * w + col] = rgba[((row + y0) * p.width + col + x0) * 4 + 3];
      return { alpha, width: w, height: h, x: p.x + x0, y: p.y + y0 };
    };
    const excluded = LandUnify.compose(others.map(part).filter(Boolean), width, height);
    let mask = LandUnify.compose(chosen.map(part).filter(Boolean), width, height);
    mask = LandUnify.close(mask, width, height, SEAM, excluded);
    mask = LandUnify.fillHoles(mask, width, height, SPECK, excluded);
    return { mask, width, height, west, north, res };
  }

  function toCanvas(mask, width, height, color) {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(width, height);
    const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    for (let i = 0; i < mask.length; i++) if (mask[i]) image.data.set([...rgb, 255], i * 4);
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  async function renderUnified(shown) {
    const mine = ++version;
    document.body.dataset.unified = 'pending';
    await Promise.all(units.map((u) => u.loaded));
    tileImages ??= await Promise.all(data.tiles.map(async (t) => ({ ...t, image: await loadImage(t.url) })));
    if (mine !== version) return; // ตัวเลือกเปลี่ยนระหว่างรอ

    mergedFill.clearLayers();
    mergedLines.clearLayers();
    merged = null;
    const chosen = shown.filter((u) => u.fill);
    if (chosen.length) {
      const { mask, width, height, west, north, res } = mergeMasks(chosen, units.filter((u) => u.fill && !selected.has(u.group)));
      const bounds = [[north - height * res, west], [north, west + width * res]];
      L.imageOverlay(toCanvas(mask, width, height, UNIFIED_COLOR).toDataURL(), bounds, { pane: 'fills', opacity: 0.45, className: 'merged' }).addTo(mergedFill);
      const rings = LandUnify.outline(mask, width, height).map((loop) =>
        LandUnify.simplify(loop, 1.5).map(([x, y]) => [north - y * res, west + x * res]));
      L.polygon(rings, { color: '#0d3b1e', weight: 5, fill: false, interactive: false }).addTo(mergedFill);
      L.polygon(rings, { color: '#e9ff70', weight: 2, fill: false, interactive: false, className: 'merged-outline' }).addTo(mergedFill);

      // ลบเส้นแปลงเฉพาะส่วนที่อยู่ในผืนรวม
      const eraser = toCanvas(LandUnify.dilate(mask, width, height, 1), width, height, '#000000');
      for (const t of tileImages) {
        const [w, s, e, n] = t.bbox;
        const canvas = Object.assign(document.createElement('canvas'), { width: t.image.width, height: t.image.height });
        const ctx = canvas.getContext('2d');
        ctx.drawImage(t.image, 0, 0);
        ctx.globalCompositeOperation = 'destination-out';
        const sx = canvas.width / (e - w), sy = canvas.height / (n - s);
        ctx.drawImage(eraser, (west - w) * sx, (n - north) * sy, width * res * sx, height * res * sy);
        L.imageOverlay(canvas.toDataURL(), [[s, w], [n, e]], { pane: 'parcelLines' }).addTo(mergedLines);
      }

      const tenths = shown.reduce((total, u) => total + u.tenths, 0);
      const lat = north - (height / 2) * res;
      const pixelM2 = res * 111320 * Math.cos((lat * Math.PI) / 180) * res * 110574;
      merged = {
        pieces: LandUnify.countPieces(mask, width, height, SPECK),
        areaM2: mask.reduce((n, v) => n + v, 0) * pixelM2,
        contains(latitude, longitude) {
          const x = Math.floor((longitude - west) / res), y = Math.floor((north - latitude) / res);
          return x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
        },
        popup: () => el('div', {}, el('b', { textContent: 'ผืนรวมตามกลุ่มที่เลือก' }),
          el('div', { textContent: LandArea.formatArea(tenths) }),
          el('div', { textContent: LandArea.squareMeters(tenths).toLocaleString('en-US') + ' ตร.ม. (ตามโฉนด)' })),
      };
      $('pieces').textContent = merged.pieces > 1 ? `แยกเป็น ${merged.pieces} ผืนที่ไม่ติดกันบนแผนที่` : 'ติดกันเป็นผืนเดียวบนแผนที่';
    }
    mergedFill.addTo(map);
    showLines();
    window.landUnified = merged;
    document.body.dataset.unified = 'ready';
  }

  function clearUnified() {
    version++;
    merged = null;
    window.landUnified = null;
    mergedFill.removeFrom(map);
    showLines();
    delete document.body.dataset.unified;
  }

  // หมุดที่ซ้อนกันตอนซูมออกจะถูกแยกออก มีเส้นชี้กลับตำแหน่งจริง
  const leaders = L.layerGroup().addTo(map);
  function declutter() {
    leaders.clearLayers();
    if (unified) return;
    const shown = units.filter((u) => selected.has(u.group)).sort((a, b) => a.order - b.order);
    const zoom = map.getZoom();
    const points = shown.map((u) => ({ ...map.project(u.marker, zoom), size: u.offered ? 22 : 18 }));
    LandView.spread(points).forEach((p, i) => {
      const moved = Math.hypot(p.x - points[i].x, p.y - points[i].y) > 1;
      const at = moved ? map.unproject([p.x, p.y], zoom) : shown[i].marker;
      shown[i].pin.setLatLng(at);
      if (moved) leaders.addLayer(L.polyline([shown[i].marker, at], { color: '#fff', weight: 1.5, interactive: false, className: 'leader' }));
    });
  }
  map.on('zoomend', declutter);

  function render() {
    map.closePopup();
    // ผืนรวม: ซ่อนสีและหมายเลขรายแปลง
    for (const u of units) u.group_[!unified && selected.has(u.group) ? 'addTo' : 'removeFrom'](map);
    $('parcels').hidden = unified;
    $('unified').checked = unified;
    // แนวแบ่ง 13 ไร่: ซ่อนเมื่อผืนรวมมีทั้งส่วนเสนอขายและส่วนคงเหลือ เพราะรวมกลับเป็นแปลงเดียว
    for (const s of splitLines) {
      const visible = s.groups.some((g) => selected.has(g)) && !(unified && s.groups.every((g) => selected.has(g)));
      s.layer[visible ? 'addTo' : 'removeFrom'](map);
    }

    // เรียงตามหมายเลขแปลง (แปลงที่แบ่งขาย: ส่วนเสนอขายก่อนส่วนคงเหลือ) ไม่เรียงเลขใหม่ตามตัวกรอง
    const shown = units.filter((u) => selected.has(u.group)).sort((a, b) => a.order - b.order || b.offered - a.offered);
    const sum = (list) => list.reduce((total, u) => total + u.tenths, 0);
    $('total').replaceChildren(
      el('small', { textContent: shown.length ? 'พื้นที่รวมที่เลือก' : 'ยังไม่ได้เลือกกลุ่ม' }),
      el('strong', { textContent: LandArea.formatArea(sum(shown)) }),
      el('small', { textContent: `${LandArea.squareMeters(sum(shown)).toLocaleString('en-US')} ตร.ม. · ${shown.length} รายการ` }),
      ...(unified ? [el('small', { id: 'pieces' })] : []),
      ...(access ? [el('small', { id: 'access-note', textContent: `(พื้นที่ทางเชื่อมแปลงเล็ก ${LandArea.formatArea(link.tenths)} ไม่รวมในพื้นที่ขาย · ค่าประมาณ)` })] : [])
    );
    accessLayer[access ? 'addTo' : 'removeFrom'](map);
    $('access').checked = access;
    if (unified) renderUnified(shown);
    else clearUnified();
    declutter();
    for (const box of document.querySelectorAll('#groups input')) box.checked = selected.has(box.value);
    for (const button of document.querySelectorAll('#presets button')) {
      const wanted = button.dataset.groups.split(',');
      button.setAttribute('aria-pressed', String(wanted.length === selected.size && wanted.every((g) => selected.has(g))));
    }
    $('legend').replaceChildren(
      ...shown.map((u) => {
        const button = el('button', { type: 'button' },
          el('span', { className: 'swatch' }),
          el('span', {}, el('b', { textContent: `${u.order}. โฉนด ${u.parcelNo}${u.tag ? ' · ' + u.tag : ''}` }),
            ...u.details.map(([label, tenths]) => el('small', { textContent: `${label} ${LandArea.formatArea(tenths)}` }))));
        button.querySelector('.swatch').style.background = u.color;
        button.addEventListener('click', () => {
          if (u.fill) map.fitBounds(u.fill.bounds, { maxZoom: 19, ...panelPadding() });
          else map.setView(u.marker, 19);
        });
        return el('li', {}, button);
      })
    );
  }

  const currentQuery = (withView) => {
    const query = LandView.buildQuery(
      available.filter((g) => selected.has(g)),
      withView ? [map.getCenter().lat, map.getCenter().lng] : null,
      map.getZoom(),
      unified,
      access
    );
    return current.id === DEFAULT_ID ? query : `?project=${current.id}&${query.slice(1)}`;
  };

  // ----- ตั้งค่าการแสดงผล: จำเฉพาะตัวเลือกที่ซ่อน ตัวเลือกที่เพิ่มในอนาคตจึงแสดงเองโดยอัตโนมัติ -----
  const STORAGE_KEY = current.id === DEFAULT_ID ? 'landmap.hidden' : 'landmap.hidden.' + current.id; // แยกตามโครงการ
  const hidden = new Set();
  try {
    JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]').forEach((key) => hidden.add(key));
  } catch {} // อ่านไม่ได้หรือค่าเสีย: แสดงทุกตัวเลือก
  const save = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...hidden]));
    } catch {} // เบราว์เซอร์ไม่ให้บันทึก: ใช้ได้จนกว่าจะปิดหน้า
  };
  // รายการอ่านจาก Checkbox ที่อยู่ในแผงจริง (แถวที่ระบบซ่อนเพราะไม่มีข้อมูลไม่นับ)
  const boxes = () => [...$('panel').querySelectorAll('input[type=checkbox]')].filter((box) => !box.closest('[hidden]:not(#parcels)'));
  const keyOf = (box) => box.id || 'group:' + box.value;
  const nameOf = (box) => {
    const row = box.closest('label');
    return (row.querySelector('b') || row.querySelector('span') || row).textContent.trim();
  };
  const setChecked = (box, checked) => {
    if (box.checked === checked) return;
    box.checked = checked;
    box.dispatchEvent(new Event('change')); // ใช้ทางเดียวกับการคลิกเอง แผนที่และยอดรวมจึงอัปเดตตาม
  };

  /** ซ่อน/แสดงแถวตามการตั้งค่า แถวที่ซ่อนต้องไม่ถูกเลือกค้างไว้ */
  function applySettings() {
    for (const box of boxes()) {
      const hide = hidden.has(keyOf(box));
      box.closest('label').classList.toggle('user-hidden', hide);
      if (hide) setChecked(box, false);
    }
    // มุมมองด่วนต้องใช้ทุกกลุ่มของมัน: ซ่อนกลุ่มใดกลุ่มหนึ่งก็ซ่อนปุ่มนั้น
    const presets = [...document.querySelectorAll('#presets button')];
    for (const button of presets) button.classList.toggle('user-hidden', button.dataset.groups.split(',').some((g) => hidden.has('group:' + g)));
    $('presets').closest('section').classList.toggle('user-hidden', presets.every((b) => b.classList.contains('user-hidden')));
  }

  function listSettings() {
    $('settings-list').replaceChildren(
      ...boxes().map((box) => {
        const toggle = el('input', { type: 'checkbox', role: 'switch', checked: !hidden.has(keyOf(box)) });
        toggle.dataset.key = keyOf(box);
        toggle.addEventListener('change', () => {
          hidden[toggle.checked ? 'delete' : 'add'](keyOf(box));
          save();
          applySettings();
        });
        return el('li', {}, el('label', {}, el('span', { textContent: nameOf(box) }), toggle));
      })
    );
  }

  const showAll = () => {
    hidden.clear();
    save();
    applySettings();
  };
  $('settings-open').addEventListener('click', () => {
    listSettings();
    $('settings').showModal();
  });
  $('settings-close').addEventListener('click', () => $('settings').close());
  $('settings-all').addEventListener('click', () => {
    showAll();
    listSettings();
  });
  // คืนค่าเริ่มต้น: แสดงทุกตัวเลือก และเลือกเหมือนตอนเปิดเว็บครั้งแรก
  $('settings-reset').addEventListener('click', () => {
    showAll();
    for (const box of boxes()) if (!box.closest('#groups')) setChecked(box, box.defaultChecked);
    select(LandView.parseView('', available).groups);
    listSettings();
  });

  function select(groups) {
    selected.clear();
    groups.filter((g) => available.includes(g) && !hidden.has('group:' + g)).forEach((g) => selected.add(g));
    render();
    fit();
    history.replaceState(null, '', currentQuery(false));
  }

  for (const preset of LandView.PRESETS) {
    const groups = preset.groups.filter((g) => available.includes(g));
    if (!groups.length || (groups.length !== preset.groups.length && preset.id !== 'all')) continue;
    const button = el('button', { type: 'button', textContent: preset.name });
    button.dataset.groups = groups.join(',');
    button.dataset.preset = preset.id;
    button.addEventListener('click', () => select(groups));
    $('presets').append(button);
  }

  for (const group of data.groups) {
    const total = units.filter((u) => u.group === group.id).reduce((sum, u) => sum + u.tenths, 0);
    const box = el('input', { type: 'checkbox', value: group.id });
    box.addEventListener('change', () =>
      select(available.filter((g) => (g === group.id ? box.checked : selected.has(g))))
    );
    $('groups').append(
      el('label', { className: 'row' }, box,
        el('span', {}, el('b', { textContent: group.name }), el('small', { textContent: LandArea.formatArea(total) })))
    );
  }

  if (link) {
    $('access-row').hidden = false;
    $('access-row').querySelector('small').textContent = `โดยประมาณ ${LandArea.formatArea(link.tenths)} · ไม่รวมในพื้นที่ขาย`;
  }
  $('access').addEventListener('change', (e) => {
    access = e.target.checked;
    render(); // คงตำแหน่งและระดับซูมเดิม
    history.replaceState(null, '', currentQuery(false));
  });
  $('lines').addEventListener('change', showLines);
  $('unified').addEventListener('change', (e) => {
    unified = e.target.checked;
    render(); // คงตำแหน่งและระดับซูมเดิม
    history.replaceState(null, '', currentQuery(false));
  });
  $('toggle').addEventListener('click', () => {
    const collapsed = $('panel').classList.toggle('collapsed');
    $('toggle').textContent = collapsed ? 'แสดง' : 'ซ่อน';
    $('toggle').setAttribute('aria-expanded', String(!collapsed));
  });
  $('share').addEventListener('click', async () => {
    history.replaceState(null, '', currentQuery(true));
    try {
      await navigator.clipboard.writeText(location.href);
      $('share').textContent = 'คัดลอกแล้ว';
    } catch {
      $('share').textContent = 'คัดลอกจากแถบที่อยู่ได้เลย';
    }
    setTimeout(() => ($('share').textContent = 'คัดลอกลิงก์มุมมองนี้'), 2500);
  });

  // ----- จัดการโครงการ: สลับ เปลี่ยนชื่อ สร้าง สำรอง และกู้คืน -----
  function setupProjects() {
    const open = (id) => location.assign(id === DEFAULT_ID ? '/' : '/?project=' + id);
    const status = (text) => ($('project-status').textContent = text);
    const send = async (url, body) => {
      const response = await fetch(url, { method: 'POST', credentials: 'same-origin', body: JSON.stringify(body) });
      if (response.status === 401) toLogin('expired');
      if (!response.ok) throw new Error(response.status === 413 ? 'ไฟล์ใหญ่เกินไป' : `บันทึกไม่สำเร็จ (HTTP ${response.status})`);
      return response.json();
    };
    const attempt = async (work) => {
      status('กำลังทำงาน…');
      try {
        await work();
      } catch (error) {
        status(error.message);
      }
    };
    $('project-bar').hidden = false;
    $('project-select').append(...projects.map((p) => new Option(p.name, p.id, false, p.id === current.id)));
    $('project-select').addEventListener('change', (e) => open(e.target.value));
    $('project-manage').addEventListener('click', () => {
      $('project-rename').elements.name.value = current.name;
      status('');
      $('projects').showModal();
    });
    $('projects-close').addEventListener('click', () => $('projects').close());
    $('project-rename').addEventListener('submit', (e) => {
      e.preventDefault();
      attempt(async () => {
        const saved = await send('/api/projects/' + current.id, { name: e.target.elements.name.value });
        current = { ...current, name: saved.name };
        $('project-select').selectedOptions[0].textContent = saved.name;
        status('บันทึกชื่อแล้ว');
      });
    });
    $('project-create').addEventListener('submit', (e) => {
      e.preventDefault();
      attempt(async () => open((await send('/api/projects', { name: e.target.elements.name.value })).id));
    });
    $('project-export').addEventListener('click', () => {
      const backup = LandProject.toBackup(current.name, loaded.project, loaded.assets);
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
      el('a', { href: url, download: `landmap-${current.id}-${new Date().toISOString().slice(0, 10)}.json` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status('ดาวน์โหลดแล้ว ไฟล์มีข้อมูลแปลงที่ดิน ควรเก็บไว้ในที่ปลอดภัย');
    });
    $('project-import').addEventListener('click', () => $('project-file').click());
    $('project-file').addEventListener('change', (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      attempt(async () => {
        let json;
        try {
          json = JSON.parse(await file.text());
        } catch {
          throw new Error('อ่านไฟล์ JSON ไม่ได้');
        }
        const backup = LandProject.readBackup(json);
        const name = (backup.name || file.name.replace(/\.json$/i, '')).slice(0, 70) + ' (กู้คืน)';
        // โครงการที่ยังไม่มีแปลง: สร้างเป็นโครงการเปล่า ไม่ต้องอัปโหลดภาพ
        if (!backup.project.parcels.length) return open((await send('/api/projects', { name })).id);
        const { key } = await send('/api/assets', backup.assets);
        open((await send('/api/projects', { name, project: backup.project, assetsKey: key })).id);
      });
    });
  }

  if (projects) setupProjects();
  if (data.units.length) map.setView(data.units[0].marker, 17);
  else map.setView([13.5, 101], 6);
  render();
  if (!data.units.length) $('total').replaceChildren(el('small', { textContent: 'โครงการนี้ยังไม่มีข้อมูลแปลง' }));
  applySettings();
  if (view.center) map.setView(view.center, view.zoom, { animate: false });
  else fit();
  document.body.dataset.ready = 'true';
})();
