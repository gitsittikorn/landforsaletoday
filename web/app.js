'use strict';
/* global L, LandArea, LandView */
(async () => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const toLogin = () => location.replace('/login?next=' + encodeURIComponent(location.pathname + location.search));
  const getJson = async (url) => {
    const response = await fetch(url, { credentials: 'same-origin' });
    if (response.status === 401) {
      toLogin();
      return new Promise(() => {});
    }
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  };

  // กลับมาจากปุ่ม Back ต้องตรวจ session ใหม่
  window.addEventListener('pageshow', (e) => e.persisted && location.reload());

  let data;
  try {
    const session = await getJson('/api/session');
    // session หมดอายุ: กลับหน้า Login (ตรวจซ้ำเมื่อกลับมาที่แท็บ เพราะตัวจับเวลาอาจหยุดตอนพักเครื่อง)
    const expiresAt = Date.now() + session.expiresIn * 1000;
    const checkExpiry = () => Date.now() >= expiresAt && toLogin();
    setTimeout(toLogin, session.expiresIn * 1000);
    document.addEventListener('visibilitychange', checkExpiry);
    data = await getJson('/api/data');
  } catch (error) {
    $('total').textContent = 'โหลดข้อมูลไม่สำเร็จ (' + error.message + ')';
    return;
  }

  const available = data.groups.map((g) => g.id);
  const view = LandView.parseView(location.search, available);
  const selected = new Set(view.groups);

  const map = L.map('map', { maxZoom: 21, zoomSnap: 0.25, zoomControl: false });
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 21, maxNativeZoom: 18, attribution: 'ภาพถ่าย: Esri World Imagery | เส้นแปลง: LandsMaps กรมที่ดิน',
  }).addTo(map);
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
    }).bindPopup(popupFor(u));
    layers.push(marker);

    const mask = document.createElement('canvas');
    if (u.fill) {
      const img = new Image();
      img.onload = () => {
        mask.width = img.width;
        mask.height = img.height;
        mask.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
      };
      img.src = u.fill.url;
    }
    return { ...u, layers, mask, group_: L.layerGroup(layers) };
  });

  const splitLines = data.splitLines.map((s) => ({
    groups: s.groups,
    layer: L.layerGroup(
      s.segments.map((seg) =>
        L.polyline(seg.map(([lon, lat]) => [lat, lon]), { color: '#fff', weight: 2, dashArray: '5 4', opacity: 1, interactive: false, className: 'split' })
      )
    ),
  }));

  map.on('click', (e) => {
    const { lat, lng } = e.latlng;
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

  function render() {
    map.closePopup();
    for (const u of units) u.group_[selected.has(u.group) ? 'addTo' : 'removeFrom'](map);
    for (const s of splitLines) s.layer[s.groups.some((g) => selected.has(g)) ? 'addTo' : 'removeFrom'](map);

    const shown = units.filter((u) => selected.has(u.group));
    const sum = (list) => list.reduce((total, u) => total + u.tenths, 0);
    $('total').replaceChildren(
      el('small', { textContent: shown.length ? 'พื้นที่รวมที่เลือก' : 'ยังไม่ได้เลือกกลุ่ม' }),
      el('strong', { textContent: LandArea.formatArea(sum(shown)) }),
      el('small', { textContent: `${LandArea.squareMeters(sum(shown)).toLocaleString('en-US')} ตร.ม. · ${shown.length} รายการ` })
    );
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

  const currentQuery = (withView) =>
    LandView.buildQuery(
      available.filter((g) => selected.has(g)),
      withView ? [map.getCenter().lat, map.getCenter().lng] : null,
      map.getZoom()
    );

  function select(groups) {
    selected.clear();
    groups.filter((g) => available.includes(g)).forEach((g) => selected.add(g));
    render();
    fit();
    history.replaceState(null, '', currentQuery(false));
  }

  for (const preset of LandView.PRESETS) {
    const groups = preset.groups.filter((g) => available.includes(g));
    if (groups.length !== preset.groups.length && preset.id !== 'all') continue;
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

  $('lines').addEventListener('change', (e) => lines[e.target.checked ? 'addTo' : 'removeFrom'](map));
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

  map.setView(data.units[0].marker, 17);
  render();
  if (view.center) map.setView(view.center, view.zoom, { animate: false });
  else fit();
  document.body.dataset.ready = 'true';
})();
