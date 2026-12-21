'use strict';
/* global L, LandLayers, LandLayerUi, LandArea, LandView, LandNotice, LandUnify, LandI18n, LandMeasure, LandTools, LandMove, LandSheet, LandProject, LandEditor, LandPublish */
(async () => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const toLogin = (reason) =>
    location.replace('/login?' + (reason ? 'reason=' + reason + '&' : '') + 'next=' + encodeURIComponent(location.pathname + location.search));

  // ----- ภาษา: ไทยเป็นค่าเริ่มต้น จำค่าที่เลือกไว้ใน LocalStorage -----
  let lang = LandI18n.load();
  const t = (key, ...args) => LandI18n.t(lang, key, ...args);
  const areaText = (tenths) => LandArea.describeArea(tenths, lang);
  const number = (value) => value.toLocaleString('en-US');
  function translatePage() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
    for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
    for (const node of document.querySelectorAll('[data-i18n-label]')) node.setAttribute('aria-label', t(node.dataset.i18nLabel));
    for (const node of document.querySelectorAll('[data-i18n-title]')) node.title = t(node.dataset.i18nTitle);
    for (const node of document.querySelectorAll('[data-i18n-placeholder]')) node.placeholder = t(node.dataset.i18nPlaceholder);
    $('toggle').textContent = t($('panel').classList.contains('collapsed') ? 'show' : 'hide');
    $('lang').value = lang;
  }
  let applyLanguage = translatePage; // เมื่อแผนที่พร้อมแล้วจะวาดใหม่ด้วย
  translatePage();
  $('lang').addEventListener('change', () => {
    lang = $('lang').value;
    LandI18n.save(lang);
    applyLanguage();
  });

  // modal แจ้งสาเหตุ: kind เป็นชื่อใน LandNotice.NOTICES หรือ 'help' (แสดงทุกสาเหตุ)
  function notify(kind, code = '') {
    const help = kind === 'help';
    const translated = (name) => LandI18n.notice(lang, name, LandNotice.NOTICES[name]);
    const notice = help ? { title: t('helpTitle'), cause: '', action: '' } : translated(kind);
    $('notice').dataset.kind = kind;
    $('notice-title').textContent = notice.title;
    $('notice-cause').textContent = notice.cause;
    $('notice-action').textContent = notice.action;
    $('notice-code').textContent = code ? t('code', code) : '';
    const all = help
      ? [...Object.keys(LandNotice.NOTICES).map(translated), ...LandI18n.extraNotices(lang)]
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
      throw Object.assign(new Error(t('offlineError')), { kind: 'offline' });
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
    if (!projects) return LandProject.fromBundle(await getJson('/api/data'));
    const record = await getJson('/api/projects/' + current.id);
    const { rev = 0 } = record;
    // legacy = โครงการหลักที่ยังไม่เคยแก้ไข ใช้ข้อมูลเดิมจาก KV
    if (record.legacy) return { rev, ...LandProject.fromBundle(await getJson('/api/data')) };
    if (!record.project) return { rev, ...LandProject.empty() };
    return { rev, assetsKey: record.assetsKey, project: record.project, assets: await getJson('/api/assets/' + record.assetsKey) };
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
    delete $('total').dataset.i18n;
    $('total').textContent = t('loadFailed', error.message);
    notify(error.kind || 'server', error.message);
    return;
  }

  delete $('total').dataset.i18n; // ต่อจากนี้ยอดรวมวาดโดย render()
  // สิ่งที่จำในเบราว์เซอร์แยกตามโครงการ (โครงการเดิมใช้ชื่อคีย์เดิม)
  const storageSuffix = current.id === DEFAULT_ID ? '' : '.' + current.id;
  // สีกลุ่มที่แก้ใหม่: ระบายภาพสีของแปลงใหม่โดยคงรูปร่างเดิม
  await Promise.all(data.units.filter((u) => u.recolor).map(async (u) => {
    const img = new Image();
    img.src = u.fill.url;
    await img.decode().catch(() => {});
    const canvas = el('canvas', { width: img.width || 1, height: img.height || 1 });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = u.color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    u.fill = { ...u.fill, url: canvas.toDataURL() };
  }));
  const available = data.groups.map((g) => g.id);
  const groupName = (g) => g.names?.[lang] || g.name;
  const view = LandView.parseView(location.search, available);
  const selected = new Set(view.groups);
  // แปลงแสดงเมื่อเลือกกลุ่มหลักหรือกลุ่มเพิ่มของมัน (ยังนับพื้นที่ครั้งเดียว)
  const isShown = (u) => selected.has(u.group) || Boolean(u.extraGroups?.some((g) => selected.has(g)));
  const statusOf = (id) => data.groups.find((g) => g.id === id)?.status;
  const statusText = (id) => (['reserved', 'sold'].includes(statusOf(id)) ? t('status.' + statusOf(id)) : '');
  const presets = data.presets ?? LandView.PRESETS;
  const presetLabel = (p) => (data.presets && p.name ? p.name : t('preset.' + p.id));
  const money = (value) => number(Math.round(value));
  const baht = (value) => t('baht', money(value));
  /** บรรทัดราคาของแปลง: ว่างเมื่อไม่ได้ตั้งราคาหรือขายบางส่วน */
  function priceLines(u) {
    if (!u.offered) return [];
    const lines = [];
    if (u.saleTenths !== undefined) lines.push(t('salePart', areaText(u.saleTenths)));
    if (u.price !== undefined) lines.push(t('priceLine', baht(u.price), baht((u.price * (u.saleTenths ?? u.tenths)) / 4000)));
    return lines;
  }
  /** สรุปพื้นที่และมูลค่าขาย แสดงเมื่อมีราคา ขายบางส่วน จอง หรือขายแล้ว */
  function saleSummary(shown) {
    const summary = LandProject.summarize(shown, statusOf);
    const relevant = shown.some((u) => u.price !== undefined || u.saleTenths !== undefined) || summary.reserved.count || summary.sold.count;
    if (!relevant) return [];
    const lines = ['sale', 'reserved', 'sold'].filter((key) => summary[key].count).map((key) => {
      const { tenths, value } = summary[key];
      return el('small', { className: 'sum-' + key, textContent: t('sum.' + key, areaText(tenths)) + (value ? ' · ' + baht(value) : '') });
    });
    const unpriced = summary.sale.unpriced + summary.reserved.unpriced + summary.sold.unpriced;
    const priced = shown.some((u) => u.offered && u.price !== undefined);
    if (priced && unpriced) lines.push(el('small', { className: 'unpriced', textContent: t('unpriced', unpriced) }));
    return lines;
  }

  const link = data.accessLink; // ข้อมูลชุดเก่าไม่มีทางเชื่อม: ซ่อนตัวเลือก
  let access = Boolean(link) && view.access;
  const map = L.map('map', { maxZoom: 21, zoomSnap: 0.25, zoomControl: false });
  const zoomControl = L.control.zoom({ position: 'topright' }).addTo(map);
  const satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 21, maxNativeZoom: 18, attribution: t('attribution'),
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
    const box = el('div', {}, el('b', { textContent: `${u.order}. ${t('deed', u.parcelNo)}` }));
    if (u.subdistrict) box.append(el('div', { textContent: t('subdistrict', LandI18n.dataText(lang, u.subdistrict)) }));
    for (const [label, tenths] of u.details) {
      box.append(el('div', { textContent: `${LandI18n.dataText(lang, label)} ${areaText(tenths)}` }));
    }
    if (statusText(u.group)) box.append(el('div', { className: 'status', textContent: statusText(u.group) }));
    for (const line of priceLines(u)) box.append(el('div', { textContent: line }));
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
    // แปลงที่เพิ่มในเว็บไม่มีภาพสี: วาดจากขอบเขตที่ผู้ใช้กรอกหรือที่ได้รับจริง (ไม่มีขอบเขตก็แสดงเฉพาะหมุด)
    else if (u.boundary) {
      layers.push(L.polygon(u.boundary, { pane: 'fills', color: u.color, weight: 2, fillColor: u.color, fillOpacity: u.offered ? 0.45 : 0.25, interactive: false, className: 'boundary' }));
    }
    const marker = L.marker(u.marker, {
      title: t('deed', u.parcelNo),
      icon: L.divIcon({
        className: 'num' + (u.offered ? '' : ' unsold'),
        html: `<span style="background:${u.color}">${Number(u.order)}</span>`,
        iconSize: u.offered ? [22, 22] : [18, 18],
      }),
    }).bindPopup(() => popupFor(u), { autoPanPadding: [56, 24] }); // เว้นที่ให้ปุ่มซูม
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
  const accessPopup = () => el('div', {}, el('b', { textContent: t('access') }),
    el('div', { textContent: t('accessPart', link.order) }),
    el('div', { textContent: t('accessArea', areaText(link.tenths)) }),
    el('div', { textContent: t('notForSale') }));

  let tools = null;
  let collectUi = null;
  let sheet = null;
  let editor = null;
  map.on('click', (e) => {
    if (tools?.drawing() || editor?.drawing()) return; // คลิกเป็นของเครื่องมือวาด ไม่เปิดข้อมูลแปลง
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
      if (!isShown(u) || !u.fill || !u.mask.width) continue;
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
      // แผงเต็มจอไม่เหลือแผนที่ให้จัด จึงคิดไม่เกินระดับ 60%
      ? { paddingTopLeft: [24, 24], paddingBottomRight: [24, Math.min(panel.height, window.innerHeight * 0.6) + 24] }
      : { paddingTopLeft: [panel.right + 24, 24], paddingBottomRight: [56, 40] };
  };

  function fit() {
    const bounds = L.latLngBounds([]);
    for (const u of units) {
      if (!isShown(u)) continue;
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
      const { mask, width, height, west, north, res } = mergeMasks(chosen, units.filter((u) => u.fill && !isShown(u)));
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
        popup: () => el('div', {}, el('b', { textContent: t('mergedTitle') }),
          el('div', { textContent: areaText(tenths) }),
          el('div', { textContent: t('byDeed') })),
      };
      $('pieces').textContent = merged.pieces > 1 ? t('piecesMany', merged.pieces) : t('piecesOne');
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

  // ----- เส้นบอกระยะ: วัดจากเส้นรอบพื้นที่ที่เลือก (Polygon พิกัดจริงที่สกัดจากภาพเส้นแปลง) -----
  const MEASURE_COLORS = { north: '#1565c0', south: '#c62828', east: '#ef6c00', west: '#6a1b9a', width: '#00838f', length: '#111111' };
  const MEASURE_ORDER = ['north', 'south', 'east', 'west', 'width', 'length'];
  const LINE_HALF = 2; // ขยายถึงกึ่งกลางเส้นแปลง (พิกเซล)
  const measuring = new Set();
  const measureLayer = L.layerGroup().addTo(map);
  const move = LandMove.init(map, L, storageSuffix); // ตำแหน่งป้ายและเส้นที่ผู้ใช้จัดเอง
  const layers = LandLayers.init(map, L, storageSuffix); // ลำดับซ้อนทับ ซ่อน และล็อกวัตถุทุกประเภท
  let measureVersion = 0;

  async function renderMeasure() {
    const mine = ++measureVersion;
    measureLayer.clearLayers();
    window.landMeasure = null;
    if (!measuring.size) {
      layers.set('measure', []);
      delete document.body.dataset.measure;
      return;
    }
    document.body.dataset.measure = 'pending';
    await Promise.all(units.map((u) => u.loaded));
    if (mine !== measureVersion) return; // ตัวเลือกเปลี่ยนระหว่างรอ

    const chosen = units.filter((u) => isShown(u) && u.fill);
    const results = [];
    if (chosen.length) {
      const grid = mergeMasks(chosen, units.filter((u) => u.fill && !isShown(u)));
      const { width, height, west, north, res } = grid;
      const loops = LandUnify.outline(LandUnify.dilate(grid.mask, width, height, LINE_HALF), width, height);
      for (const loop of loops) {
        // พื้นที่เป็นบวกคือเส้นรอบนอก (ลบคือรู) และข้ามเศษชิ้นเล็ก
        const area = loop.reduce((sum, [x, y], i) => sum + x * loop[(i + 1) % loop.length][1] - loop[(i + 1) % loop.length][0] * y, 0) / 2;
        if (area < SPECK * 4) continue;
        results.push(LandMeasure.measure(LandUnify.simplify(loop, 3).map(([x, y]) => [north - y * res, west + x * res])));
      }
    }

    const groups = available.filter((g) => selected.has(g)).join();
    results.forEach((result, piece) => {
      const keyOfMeasure = (name) => `land:${groups}:${piece}:${name}`;
      // ป้ายของเส้น: ลากแยกได้ และเลื่อนตามเมื่อลากเส้น
      const label = (key, kind, meters, anchor) =>
        move.label({
          group: measureLayer, pane: layers.pane('measure:' + kind), key: key + ':label', anchor: () => LandMove.shift(anchor, move.offset(key)), zIndexOffset: 1000,
          icon: L.divIcon({ className: 'measure-label', iconSize: [0, 0],
            html: `<span data-kind="${kind}" style="border-color:${MEASURE_COLORS[kind]}">${t('short.' + kind)} ${t('meters', number(Math.round(meters)))}</span>` }),
        });
      for (const side of LandMeasure.SIDES) {
        const { edges, meters, label: at } = result.sides[side];
        if (!measuring.has(side) || !at) continue;
        const key = keyOfMeasure(side);
        let text = null;
        move.bar({
          group: measureLayer, pane: layers.pane('measure:' + side), key, ties: [[at, at]], onUpdate: () => text?.update(),
          lines: [{ points: edges, options: { color: MEASURE_COLORS[side], weight: 5, className: 'measure-' + side } }],
        });
        text = label(key, side, meters, at);
      }
      // ความยาวก่อน: ความกว้างจึงอยู่หน้าตั้งต้น ป้ายความกว้างอยู่จุดที่เส้นตัดกัน ต้องไม่ถูกเส้นความยาวบัง
      for (const kind of ['length', 'width']) {
        if (!measuring.has(kind)) continue;
        const { line: [a, b], guides, meters } = result[kind];
        const key = keyOfMeasure(kind);
        // ป้ายความยาวอยู่คนละฝั่งกับจุดที่เส้นความกว้างตัดผ่าน จะได้ไม่ทับกัน
        let at = 0.5;
        if (kind === 'length') {
          const [c, d] = result.width.line;
          const along = [0, 1].reduce((sum, i) => sum + ((c[i] + d[i]) / 2 - a[i]) * (b[i] - a[i]), 0) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
          at = along > 0.5 ? 0.25 : 0.75;
        }
        const ends = [];
        let text = null;
        move.bar({
          group: measureLayer, pane: layers.pane('measure:' + kind), key,
          // ความยาวมีเส้นโยงไปปลายแปลงอยู่แล้ว ความกว้างโยงกลับจุดเดิมเมื่อถูกเลื่อน
          ties: guides ? guides.map(([end, corner]) => [corner, end]) : [[a, a], [b, b]],
          onUpdate: () => {
            ends.forEach((end, i) => end.setLatLng(LandMove.shift([a, b][i], move.offset(key))));
            text?.update();
          },
          lines: [
            { points: [a, b], options: { color: '#fff', weight: 6 } },
            { points: [a, b], options: { color: MEASURE_COLORS[kind], weight: 2, dashArray: '8 5', className: 'measure-' + kind } },
          ],
        });
        for (const end of [a, b]) {
          ends.push(L.circleMarker(LandMove.shift(end, move.offset(key)), { pane: layers.pane('measure:' + kind), radius: 4, color: '#fff', weight: 2, fillColor: MEASURE_COLORS[kind], fillOpacity: 1, interactive: false }).addTo(measureLayer));
        }
        text = label(key, kind, meters, [a[0] + (b[0] - a[0]) * at, a[1] + (b[1] - a[1]) * at]);
      }
    });
    layers.set('measure', [...MEASURE_ORDER].filter((kind) => measuring.has(kind) && results.some((r) => (r.sides[kind]?.label ?? r[kind]))).map((kind) => ({ id: 'measure:' + kind, name: t('layer.measure', t('short.' + kind)) })));
    window.landMeasure = results;
    document.body.dataset.measure = 'ready';
  }

  // หมุดที่ซ้อนกันตอนซูมออกจะถูกแยกออก มีเส้นชี้กลับตำแหน่งจริง
  const leaders = L.layerGroup().addTo(map);
  function declutter() {
    leaders.clearLayers();
    if (unified) return;
    const shown = units.filter(isShown).sort((a, b) => a.order - b.order);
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
    for (const u of units) u.group_[!unified && isShown(u) ? 'addTo' : 'removeFrom'](map);
    $('parcels').hidden = unified;
    $('unified').checked = unified;
    // แนวแบ่ง 13 ไร่: ซ่อนเมื่อผืนรวมมีทั้งส่วนเสนอขายและส่วนคงเหลือ เพราะรวมกลับเป็นแปลงเดียว
    for (const s of splitLines) {
      const visible = s.groups.some((g) => selected.has(g)) && !(unified && s.groups.every((g) => selected.has(g)));
      s.layer[visible ? 'addTo' : 'removeFrom'](map);
    }

    // เรียงตามหมายเลขแปลง (แปลงที่แบ่งขาย: ส่วนเสนอขายก่อนส่วนคงเหลือ) ไม่เรียงเลขใหม่ตามตัวกรอง
    const shown = units.filter(isShown).sort((a, b) => a.order - b.order || b.offered - a.offered);
    const sum = (list) => list.reduce((total, u) => total + u.tenths, 0);
    $('total').replaceChildren(
      el('small', { textContent: t(!units.length ? 'noParcels' : shown.length ? 'totalSelected' : 'noneSelected') }),
      el('strong', {}, LandArea.formatArea(sum(shown), lang), el('span', { textContent: LandArea.squareSuffix(sum(shown), lang) })),
      el('small', { textContent: t('totalDetail', shown.length) }),
      ...saleSummary(shown),
      ...(unified ? [el('small', { id: 'pieces' })] : []),
      ...(access ? [el('small', { id: 'access-note', textContent: t('accessNote', areaText(link.tenths)) })] : [])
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
          el('span', {}, el('b', { textContent: `${u.order}. ${t('deed', u.parcelNo)}${u.tag ? ' · ' + LandI18n.dataText(lang, u.tag) : ''}${statusText(u.group) ? ' · ' + statusText(u.group) : ''}` }),
            ...u.details.map(([label, tenths]) => el('small', { textContent: `${LandI18n.dataText(lang, label)} ${areaText(tenths)}` })),
            ...priceLines(u).map((line) => el('small', { textContent: line }))));
        button.querySelector('.swatch').style.background = u.color;
        button.addEventListener('click', () => {
          if (sheet.level() === 'full' && sheet.active()) sheet.set('expanded'); // ให้เห็นแปลงที่เลือก
          if (u.fill) map.fitBounds(u.fill.bounds, { maxZoom: 19, ...panelPadding() });
          else map.setView(u.marker, 19);
        });
        return el('li', {}, button);
      })
    );
    renderMeasure();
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
  const STORAGE_KEY = 'landmap.hidden' + storageSuffix;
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
    const name = (row.querySelector('b') || row.querySelector('span') || row).textContent.trim();
    return box.closest('#measure') ? `${t('measure')}: ${name}` : name;
  };
  const setChecked = (box, checked) => {
    if (box.checked === checked) return;
    box.checked = checked;
    box.dispatchEvent(new Event('change')); // ใช้ทางเดียวกับการคลิกเอง แผนที่และยอดรวมจึงอัปเดตตาม
  };

  const measureAll = $('measure-all');
  const measureBoxes = [...document.querySelectorAll('#measure input[data-measure]')];
  const shownMeasureBoxes = () => measureBoxes.filter((box) => !hidden.has(keyOf(box)));
  function syncMeasureAll() {
    const shown = shownMeasureBoxes();
    measureAll.checked = shown.length > 0 && shown.every((box) => box.checked);
    measureAll.indeterminate = !measureAll.checked && shown.some((box) => box.checked);
  }
  for (const box of measureBoxes) {
    box.addEventListener('change', () => {
      measuring[box.checked ? 'add' : 'delete'](box.dataset.measure);
      syncMeasureAll();
      renderMeasure();
    });
  }
  measureAll.addEventListener('change', () => {
    const wanted = measureAll.checked;
    for (const box of shownMeasureBoxes()) setChecked(box, wanted);
  });

  /** ซ่อน/แสดงแถวตามการตั้งค่า แถวที่ซ่อนต้องไม่ถูกเลือกค้างไว้ */
  function applySettings() {
    for (const box of boxes()) {
      const hide = hidden.has(keyOf(box));
      box.closest('label').classList.toggle('user-hidden', hide);
      // "แสดงทั้งหมด" เป็นเพียงปุ่มรวม ซ่อนแล้วไม่ล้างระยะที่เลือกไว้
      if (hide && box !== measureAll) setChecked(box, false);
    }
    $('measure-section').classList.toggle('user-hidden', boxes().filter((box) => box.closest('#measure')).every((box) => hidden.has(keyOf(box))));
    syncMeasureAll();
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

  for (const preset of presets) {
    const all = preset.id === 'all' && !(data.presets && preset.name); // ที่ไม่ได้ตั้งชื่อเอง: รวมกลุ่มที่สร้างเพิ่มด้วย
    const groups = all ? available : preset.groups.filter((g) => available.includes(g));
    if (!groups.length || (!all && groups.length !== preset.groups.length)) continue;
    const button = el('button', { type: 'button', textContent: presetLabel(preset) });
    button.dataset.groups = groups.join(',');
    button.dataset.preset = preset.id;
    button.addEventListener('click', () => select(groups));
    $('presets').append(button);
  }

  const groupLabels = [];
  for (const group of data.groups) {
    const total = units.filter((u) => u.group === group.id || u.extraGroups?.includes(group.id)).reduce((sum, u) => sum + u.tenths, 0);
    const sizeText = () => areaText(total) + (statusText(group.id) ? ' · ' + statusText(group.id) : '');
    const box = el('input', { type: 'checkbox', value: group.id });
    const name = el('b', { textContent: groupName(group) });
    const size = el('small', { textContent: sizeText() });
    groupLabels.push(() => {
      name.textContent = groupName(group);
      size.textContent = sizeText();
    });
    box.addEventListener('change', () =>
      select(available.filter((g) => (g === group.id ? box.checked : selected.has(g))))
    );
    $('groups').append(
      el('label', { className: 'row' }, box,
        el('span', {}, name, size))
    );
  }

  if (link) {
    $('access-row').hidden = false;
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
  function setCollapsed(collapsed) {
    $('panel').classList.toggle('collapsed', collapsed);
    $('toggle').textContent = t(collapsed ? 'show' : 'hide');
    $('toggle').setAttribute('aria-expanded', String(!collapsed));
  }
  $('toggle').addEventListener('click', () => {
    const collapsed = !$('panel').classList.contains('collapsed');
    if (sheet.active()) sheet.set(collapsed ? 'compact' : 'expanded');
    else setCollapsed(collapsed);
  });
  $('share').addEventListener('click', async () => {
    history.replaceState(null, '', currentQuery(true));
    try {
      await navigator.clipboard.writeText(location.href);
      $('share').textContent = t('copied');
    } catch {
      $('share').textContent = t('copyManually');
    }
    setTimeout(() => ($('share').textContent = t('share')), 2500);
  });

  const projectName = (p) => (p.id === DEFAULT_ID && p.name === LandProject.DEFAULT_NAME ? t('defaultProject') : p.name);

  // ----- จัดการโครงการ: สลับ เปลี่ยนชื่อ สร้าง สำรอง และกู้คืน -----
  function setupProjects() {
    const open = (id) => location.assign(id === DEFAULT_ID ? '/' : '/?project=' + id);
    const status = (key) => ($('project-status').textContent = key ? t(key) : '');
    const send = async (url, body) => {
      const response = await fetch(url, { method: 'POST', credentials: 'same-origin', body: JSON.stringify(body) });
      if (response.status === 401) toLogin('expired');
      if (response.status === 409) throw new Error(t('conflict'));
      if (!response.ok) throw new Error(response.status === 413 ? t('tooLarge') : t('saveFailed', response.status));
      return response.json();
    };
    const attempt = async (work) => {
      status('working');
      try {
        await work();
      } catch (error) {
        $('project-status').textContent = error.message;
      }
    };
    $('project-bar').hidden = false;
    $('project-select').append(...projects.map((p) => new Option(projectName(p), p.id, false, p.id === current.id)));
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
        $('project-select').selectedOptions[0].textContent = projectName(saved);
        status('nameSaved');
      });
    });
    $('project-create').addEventListener('submit', (e) => {
      e.preventDefault();
      attempt(async () => open((await send('/api/projects', { name: e.target.elements.name.value })).id));
    });
    // ----- แก้ไขกลุ่ม แปลง มุมมองด่วน และทางเชื่อม -----
    const store = (body) => send('/api/projects/' + current.id, { rev: loaded.rev, ...body }).then(() => location.reload());
    editor = LandEditor.init({
      map, t, el, money, project: loaded.project, defaultPresets: LandView.PRESETS,
      selectedGroups: () => available.filter((g) => selected.has(g)),
      groupLabel: groupName,
      presetLabel: (p) => p.name ?? t('preset.' + p.id),
      onDraw: () => {
        if (tools?.drawing()) $('tool-select').click();
        if (sheet?.active()) sheet.set('compact');
      },
      save: async (project) => {
        const assetsKey = loaded.assetsKey ?? (await send('/api/assets', loaded.assets)).key;
        await store({ project, assetsKey });
      },
      reset: current.id === DEFAULT_ID && loaded.assetsKey ? () => store({}) : null,
    });
    LandImportUi.init({
      t, el, getProject: () => loaded.project,
      rename: (name) => send('/api/projects/' + current.id, { name }),
      save: async (project) => {
        const assetsKey = loaded.assetsKey ?? (await send('/api/assets', loaded.assets)).key;
        await store({ project, assetsKey });
      },
    });
    collectUi = LandCollectUi.init({
      t, el, lang: () => lang, getProject: () => loaded.project,
      save: async (project) => {
        const assetsKey = loaded.assetsKey ?? (await send('/api/assets', loaded.assets)).key;
        await store({ project, assetsKey });
      },
    });
    $('project-edit').addEventListener('click', () => {
      $('projects').close();
      editor.open();
    });
    // ----- เผยแพร่ไปเว็บ public (เฉพาะชุดที่ผูกข้อมูลเว็บ public ไว้) -----
    const publisher = LandPublish.init({
      t, el, data, showPrice: Boolean(loaded.project.showPrice), groupLabel: groupName, send, getJson,
    });
    $('project-publish').hidden = false;
    $('project-publish').addEventListener('click', () => {
      $('projects').close();
      publisher.open();
    });
    $('project-export').addEventListener('click', () => {
      const backup = LandProject.toBackup(current.name, loaded.project, loaded.assets);
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
      el('a', { href: url, download: `landmap-${current.id}-${new Date().toISOString().slice(0, 10)}.json` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status('backupDone');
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
          throw new Error(t('badJson'));
        }
        const backup = LandProject.readBackup(json);
        const name = (backup.name || file.name.replace(/\.json$/i, '')).slice(0, 70) + t('restoredSuffix');
        // โครงการที่ยังไม่มีแปลง: สร้างเป็นโครงการเปล่า ไม่ต้องอัปโหลดภาพ
        if (!backup.project.parcels.length) return open((await send('/api/projects', { name })).id);
        const { key } = await send('/api/assets', backup.assets);
        open((await send('/api/projects', { name, project: backup.project, assetsKey: key })).id);
      });
    });
  }

  // ข้อความที่สร้างด้วยสคริปต์ (ส่วนที่อยู่ใน HTML แปลโดย translatePage)
  function translateMap() {
    for (const button of document.querySelectorAll('#presets button')) button.textContent = presetLabel(presets.find((p) => p.id === button.dataset.preset));
    for (const update of groupLabels) update();
    if (projects) for (const option of $('project-select').options) {
      option.textContent = projectName(projects.find((p) => p.id === option.value));
    }
    if (link) $('access-row').querySelector('small').textContent = t('accessHint', areaText(link.tenths));
    for (const u of units) {
      u.pin.options.title = t('deed', u.parcelNo);
      if (u.pin.getElement()) u.pin.getElement().title = u.pin.options.title;
    }
    for (const [selector, key] of [['.leaflet-control-zoom-in', 'zoomIn'], ['.leaflet-control-zoom-out', 'zoomOut']]) {
      const node = zoomControl.getContainer().querySelector(selector);
      node.title = t(key);
      node.setAttribute('aria-label', t(key));
    }
    map.attributionControl.removeAttribution(satellite.options.attribution);
    satellite.options.attribution = t('attribution');
    map.attributionControl.addAttribution(satellite.options.attribution);
  }
  applyLanguage = () => {
    translatePage();
    translateMap();
    render();
    tools.refresh();
    collectUi?.refresh();
  };
  if (projects) setupProjects();
  if (data.units.length) map.setView(data.units[0].marker, 17);
  else map.setView([13.5, 101], 6);
  translateMap(); // หลัง setView: ชั้นภาพถ่ายจึงลงเครดิตแล้ว เปลี่ยนภาษาได้โดยไม่ซ้ำ
  render();
  if (!data.units.length) $('total').replaceChildren(el('small', { textContent: 'โครงการนี้ยังไม่มีข้อมูลแปลง' }));
  applySettings();
  // ก่อน fit(): การจัดแผนที่ใช้ความสูงของแผง
  sheet = LandSheet.init({ panel: $('panel'), handle: $('sheet-handle'), content: $('content'), onLevel: (level) => setCollapsed(level === 'compact') });
  if (view.center) map.setView(view.center, view.zoom, { animate: false });
  else fit();
  tools = LandTools.init({ map, t, lang: () => lang, move, layers, storageSuffix });
  LandLayerUi.init({ map, t, el, layers, choose: (id) => tools.choose(id.replace(/^item:/, '')) });
  // คืนค่าตำแหน่งเริ่มต้นของป้ายและเส้นบอกระยะทั้งหมด (ไม่ลบรายการที่วาด)
  const resetLayout = () => {
    move.reset();
    renderMeasure();
    tools.refresh();
  };
  const syncReset = () => {
    $('measure-reset').disabled = $('tool-reset').disabled = !move.size();
  };
  // เปิดเครื่องมือบนมือถือ: ย่อแผงให้เห็นแผนที่
  $('tools-toggle').addEventListener('click', () => sheet.active() && !$('tools-grid').hidden && sheet.set('compact'));
  move.onChange(syncReset);
  syncReset();
  $('measure-reset').addEventListener('click', resetLayout);
  $('tool-reset').addEventListener('click', resetLayout);
  document.body.dataset.ready = 'true';
})();
