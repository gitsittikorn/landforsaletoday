// เครื่องมือบนแผนที่: วัดระยะ กล่องข้อความ Undo/Redo บันทึกใน LocalStorage
// ใช้ชั้นแผนที่ (pane) ของตัวเอง ไม่แตะข้อมูลแปลงที่ดิน
'use strict';
/* global L, LandArea, LandDraw, LandMove */
window.LandTools = {
  init({ map, t, lang, move, layers, storageSuffix = '' }) {
    const $ = (id) => document.getElementById(id);
    const STORAGE_KEY = 'landmap.drawings' + storageSuffix;
    const CACHE_KEY = 'landmap.translations.v2'; // เปลี่ยนเลขเมื่อพจนานุกรมเปลี่ยน ไม่ให้ใช้คำแปลเก่า
    const DRAW_MODES = ['line', 'polyline', 'text'];
    const COLOR = '#ffd54f';
    const SNAP = 10; // คลิกใกล้จุดสุดท้ายไม่เกินกี่พิกเซลถือว่าจบเส้น

    let stored = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {} // อ่านไม่ได้: เริ่มจากว่าง
    const saved = LandDraw.parse(stored);
    const history = LandDraw.createHistory(saved.items);
    let visible = saved.visible;
    let mode = 'none';
    let draft = []; // จุดของเส้นที่กำลังวาด
    let selected = null;
    let vertex = null; // จุดที่เลือกของเส้นที่เลือกอยู่

    for (const [name, z] of [['tools', 620], ['toolText', 630], ['toolLabels', 635], ['toolHandles', 640]]) map.createPane(name).style.zIndex = z;
    const layer = L.layerGroup().addTo(map);

    let statusTimer = 0;
    function status(key) {
      clearTimeout(statusTimer);
      $('tools-status').hidden = !key;
      $('tools-status').textContent = key ? t(key) : '';
      $('tools-status').dataset.kind = key || '';
      if (key && key !== 'translating') statusTimer = setTimeout(() => status(''), 6000);
    }

    function save() {
      try {
        localStorage.setItem(STORAGE_KEY, LandDraw.serialize(visible, history.items()));
      } catch {
        status('storageFailed');
      }
    }
    const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const find = (id) => history.items().find((item) => item.id === id);
    const commit = (items) => {
      history.commit(items);
      save();
      render();
    };
    const replace = (item) => commit(history.items().map((other) => (other.id === item.id ? item : other)));
    const add = (item) => {
      selected = item.id;
      vertex = null;
      commit([...history.items(), item]);
    };

    // ----- วาดรายการ -----
    const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const icon = (kind) => L.divIcon({ className: 'tool-label ' + kind, iconSize: [0, 0], html: '<span></span>' });

    /**
     * เส้นพร้อมตัวเลขระยะ คืนฟังก์ชันปรับตำแหน่ง (ใช้ระหว่างลากจุดโดยไม่สร้างชั้นใหม่)
     * points คือจุดวัดจริงเสมอ ส่วนที่แสดงอาจถูกเลื่อนตามที่ผู้ใช้จัด ตัวเลขคิดจากจุดจริง
     */
    function drawLine(item, group) {
      const own = item.draft ? null : layers.pane('item:' + item.id); // ชั้นของวัตถุนี้ในลำดับซ้อนทับ
      const options = { pane: own ?? 'tools', interactive: false };
      const barKey = `draw:${item.id}:bar`;
      const real = L.polyline([], { ...options, color: '#fff', weight: 1.5, dashArray: '3 4', className: 'tool-real' }).addTo(group);
      const casing = L.polyline([], { ...options, color: '#111', weight: 6, className: 'tool-casing' }).addTo(group);
      const line = L.polyline([], { ...options, color: COLOR, weight: 3, className: 'tool-line', dashArray: item.draft ? '6 6' : null }).addTo(group);
      const parts = [casing, line];
      let points = item.points ?? [];
      let shown = points;
      let hit = null;
      // ลากจัดตำแหน่งได้เฉพาะโหมดเลือก (เหมือนกล่องข้อความ) โหมดอื่นคลิกข้อมูลแปลงได้ตามเดิม
      const editable = mode === 'select' && !item.draft && !layers.isLocked('item:' + item.id);
      if (editable) {
        // เส้นโปร่งใสหนา: แตะเลือกและลากจัดตำแหน่งได้ง่ายบนมือถือ
        hit = L.polyline([], { pane: own, weight: 18, opacity: 0, className: 'tool-hit', bubblingMouseEvents: false }).addTo(group);
        hit.on('click', () => select(item.id));
        parts.push(hit);
      }
      const segmentLabels = [];
      let totalLabel = null;
      const text = (label, value) => {
        const span = label.marker.getElement()?.firstChild;
        if (span) span.textContent = value;
      };
      function labelAt(kind, key, anchor) {
        if (!item.draft) return move.label({ group, key, anchor, pane: own, icon: icon(kind), movable: editable });
        const marker = L.marker(anchor(), { pane: 'toolLabels', interactive: false, keyboard: false, icon: icon(kind) }).addTo(group);
        return { marker, update: () => marker.setLatLng(anchor()), remove: () => marker.remove() };
      }
      function update(next = points) {
        points = next;
        const offset = item.draft ? null : move.offset(barKey);
        shown = LandMove.shiftAll(points, offset);
        for (const part of parts) part.setLatLngs(shown);
        const last = points.length - 1;
        real.setLatLngs(offset ? [points, [points[0], shown[0]], [points[last], shown[last]]] : []);
        const lengths = LandDraw.segments(points);
        while (segmentLabels.length > lengths.length) segmentLabels.pop().remove();
        lengths.forEach((meters, i) => {
          segmentLabels[i] ??= labelAt('segment', `draw:${item.id}:seg:${i}`, () => middle(shown[i], shown[i + 1]));
          segmentLabels[i].update();
          text(segmentLabels[i], t('distance', LandDraw.formatMeters(meters)));
        });
        if (item.type === 'polyline' && lengths.length) {
          totalLabel ??= labelAt('total', `draw:${item.id}:total`, () => shown[shown.length - 1]);
          totalLabel.update();
          text(totalLabel, t('distanceTotal', LandDraw.formatMeters(LandDraw.total(points))));
        }
      }
      // ลากเส้นเพื่อจัดตำแหน่ง: เรียกหลังเส้นมีพิกัดแล้ว
      return { update, movable: () => hit && move.drag(hit, barKey, () => update()) };
    }

    function handle(at, className, onClick) {
      const marker = L.marker(at, {
        pane: 'toolHandles', draggable: true, keyboard: false, bubblingMouseEvents: false,
        icon: L.divIcon({ className: 'tool-handle ' + className, iconSize: [24, 24], html: '<span></span>' }),
      });
      if (onClick) marker.on('click', onClick);
      return marker;
    }

    /** จุดสำหรับลากของเส้นที่เลือก: ปลายและจุดหัก รวมจุดกลางช่วงสำหรับเพิ่มจุด (เฉพาะหลายมุม) */
    function drawHandles(item, update) {
      const points = item.points.map((p) => [...p]);
      const attach = (marker, start, index) => {
        let at;
        marker.on('dragstart', () => {
          at = start();
        });
        marker.on('drag', () => {
          const { lat, lng } = marker.getLatLng();
          points[at] = [lat, lng];
          update(points);
        });
        marker.on('dragend', () => {
          vertex = index ?? at;
          replace({ ...item, points });
        });
        marker.addTo(layer);
      };
      points.forEach((point, i) => {
        const marker = handle(point, i === vertex ? 'vertex active' : 'vertex', () => {
          vertex = i;
          render();
        });
        attach(marker, () => i, i);
      });
      if (item.type !== 'polyline') return;
      item.points.slice(1).forEach((point, i) => {
        attach(handle(middle(item.points[i], point), 'middle'), () => {
          move.drop(`draw:${item.id}:seg:`); // ลำดับช่วงเปลี่ยน ตำแหน่งป้ายช่วงกลับค่าเริ่มต้น
          points.splice(i + 1, 0, middle(points[i], points[i + 1]));
          return i + 1;
        });
      });
    }

    const boxes = new Map(); // id -> กล่องที่แสดงอยู่
    const HANDLES = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };

    function sizeBox(box, w, h) {
      box.classList.toggle('manual', w !== undefined);
      box.style.width = w === undefined ? '' : w + 'px';
      // สูงอย่างน้อยเท่าที่กำหนด ข้อความยาวกว่านั้นกล่องขยายเอง จึงไม่ล้น
      box.style.minHeight = h === undefined ? '' : h + 'px';
    }

    /** จุดปรับขนาด 8 จุด: ด้านตรงข้ามกับจุดที่ลากอยู่กับที่ */
    function resizeHandles(item, box, marker) {
      for (const [name, [dx, dy]] of Object.entries(HANDLES)) {
        const grip = document.createElement('i');
        grip.className = 'resize ' + name;
        for (const type of ['click', 'dblclick', 'mousedown', 'touchstart']) grip.addEventListener(type, (e) => e.stopPropagation());
        grip.addEventListener('pointerdown', (down) => {
          if (down.button > 0) return;
          down.preventDefault();
          down.stopPropagation();
          map.dragging.disable();
          marker.dragging.disable();
          const center = map.latLngToContainerPoint(marker.getLatLng());
          const start = { w: box.offsetWidth, h: box.offsetHeight };
          let w = item.w, h = item.h, moved = false;
          const move = (e) => {
            if (e.pointerId !== down.pointerId) return;
            moved = true;
            if (dx) w = LandDraw.boxSize('w', start.w + dx * (e.clientX - down.clientX));
            if (dy) h = LandDraw.boxSize('h', start.h + dy * (e.clientY - down.clientY));
            sizeBox(box, w, h);
            // ลากด้านข้าง: ขอบบนอยู่กับที่ ข้อความที่ตัดบรรทัดใหม่จึงยืดลงล่าง
            marker.setLatLng(map.containerPointToLatLng([
              center.x + (dx * (box.offsetWidth - start.w)) / 2,
              center.y + ((dy || 1) * (box.offsetHeight - start.h)) / 2,
            ]));
          };
          const up = (e) => {
            if (e.pointerId !== down.pointerId) return;
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            document.removeEventListener('pointercancel', up);
            map.dragging.enable();
            marker.dragging.enable();
            // การปล่อยหลังลากไม่นับเป็นคลิก (ไม่ให้เปิดหน้าต่างแก้ข้อความ)
            const swallow = (click) => click.stopPropagation();
            window.addEventListener('click', swallow, true);
            setTimeout(() => window.removeEventListener('click', swallow, true), 50);
            if (!moved) return;
            const { lat, lng } = marker.getLatLng();
            // ความสูงที่บันทึกคือความสูงจริง ไม่เล็กกว่าเนื้อความ
            replace({ ...item, at: [lat, lng], ...(w !== undefined && { w }), ...(h !== undefined && { h: LandDraw.boxSize('h', box.offsetHeight) }) });
          };
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
          document.addEventListener('pointercancel', up);
        });
        box.append(grip);
      }
    }

    function drawText(item) {
      const box = document.createElement('div');
      box.textContent = LandDraw.textFor(item, lang());
      box.lang = lang() === 'zh' ? 'zh-CN' : lang();
      const rgb = [1, 3, 5].map((i) => parseInt(item.bg.slice(i, i + 2), 16));
      Object.assign(box.style, { fontSize: item.size + 'px', color: item.color, background: `rgba(${rgb}, ${item.opacity})` });
      sizeBox(box, item.w, item.h);
      boxes.set(item.id, box);
      const locked = layers.isLocked('item:' + item.id);
      const movable = mode === 'select' && !locked;
      const marker = L.marker(item.at, {
        pane: layers.pane('item:' + item.id), draggable: movable, interactive: movable, keyboard: false, bubblingMouseEvents: false,
        icon: L.divIcon({ className: 'tool-text' + (selected === item.id ? ' selected' : ''), iconSize: [0, 0], html: box }),
      }).addTo(layer);
      marker.on('click', () => (selected === item.id ? openEditor(item) : select(item.id)));
      marker.on('dragend', () => {
        const { lat, lng } = marker.getLatLng();
        selected = item.id;
        replace({ ...item, at: [lat, lng] });
      });
      if (movable && selected === item.id) resizeHandles(item, box, marker);
      if (locked) marker.options.interactive = false;
    }

    const nameOf = (item) => (item.type === 'text' ? LandDraw.textFor(item, lang()).replace(/\s+/g, ' ').slice(0, 24) : t(item.type === 'line' ? 'layer.line' : 'layer.polyline'));
    function render() {
      layer.clearLayers();
      boxes.clear();
      if (selected && !find(selected)) selected = null;
      const current = selected && find(selected);
      layers.set('tools', history.items().map((item) => ({ id: 'item:' + item.id, name: nameOf(item) })));
      if (!current || current.type === 'text' || vertex >= (current.points?.length ?? 0)) vertex = null;
      if (visible) {
        for (const item of history.items()) {
          if (item.type === 'text') {
            drawText(item);
            continue;
          }
          const shape = drawLine(item, layer);
          shape.update(item.points);
          shape.movable();
          if (mode === 'select' && item.id === selected && !layers.isLocked('item:' + item.id)) drawHandles(item, shape.update);
        }
      }
      if (draft.length) {
        drawLine({ type: mode, draft: true }, layer).update(draft);
        for (const point of draft) {
          L.circleMarker(point, { pane: 'toolHandles', radius: 4, color: '#111', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(layer);
        }
      }
      controls();
    }

    function controls() {
      const current = selected && find(selected);
      const drawingNow = DRAW_MODES.includes(mode);
      for (const button of document.querySelectorAll('#tools [data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
      $('tool-undo').disabled = !draft.length && !history.canUndo();
      $('tool-redo').disabled = draft.length > 0 || !history.canRedo();
      $('tool-delete').disabled = !current;
      $('tool-clear').disabled = !history.items().length;
      const toggle = $('tool-visible');
      const key = visible ? 'tool.hide' : 'tool.showItems';
      toggle.dataset.i18nTitle = toggle.dataset.i18nLabel = key;
      toggle.title = t(key);
      toggle.setAttribute('aria-label', t(key));
      toggle.setAttribute('aria-pressed', String(!visible));

      $('tools-bar').hidden = mode === 'none';
      if (mode === 'none') return;
      const hint = mode === 'select' && current ? (current.type === 'text' ? 'hint.resize' : 'hint.vertex') : 'hint.' + mode;
      $('tools-hint').textContent = t(hint);
      $('draw-finish').hidden = mode !== 'polyline' || draft.length < 2;
      $('draw-undo-point').hidden = !draft.length;
      $('draw-cancel').hidden = !drawingNow;
      $('edit-point-delete').hidden = !(current?.type === 'polyline' && vertex !== null && current.points.length > 2);
      $('edit-text').hidden = !(mode === 'select' && current?.type === 'text');
      $('edit-delete').hidden = !(mode === 'select' && current);
    }

    function setMode(next) {
      mode = next;
      draft = [];
      vertex = null;
      if (next !== 'select') selected = null;
      if (next !== 'none' && !visible) {
        visible = true;
        save();
      }
      const drawingNow = DRAW_MODES.includes(mode);
      if (drawingNow) map.closePopup();
      map.getContainer().classList.toggle('drawing', drawingNow);
      map.doubleClickZoom[drawingNow ? 'disable' : 'enable']();
      render();
    }

    function select(id) {
      selected = id;
      vertex = null;
      render();
    }

    function finish() {
      if (mode !== 'polyline' || draft.length < 2) return;
      const item = { id: newId(), type: 'polyline', points: draft };
      draft = [];
      setMode('select');
      add(item);
    }

    function removeSelected() {
      if (!selected || layers.isLocked('item:' + selected)) return;
      const id = selected;
      selected = null;
      commit(history.items().filter((item) => item.id !== id));
    }

    function step(direction) {
      if (direction === 'undo' && draft.length) {
        draft = draft.slice(0, -1);
      } else if (!draft.length && history[direction]()) {
        vertex = null;
        save();
      }
      render();
    }

    map.on('click', (e) => {
      const point = [e.latlng.lat, e.latlng.lng];
      if (mode === 'select') {
        if (selected) select(null);
        return;
      }
      if (mode === 'text') {
        openEditor(null, point);
        return;
      }
      if (mode !== 'line' && mode !== 'polyline') return;
      const last = draft[draft.length - 1];
      if (last && map.latLngToContainerPoint(last).distanceTo(e.containerPoint) < SNAP) {
        finish(); // คลิกจุดสุดท้ายซ้ำ (หรือดับเบิลคลิก) ในโหมดหลายมุม
        return;
      }
      draft = [...draft, point];
      if (mode === 'line' && draft.length === 2) {
        const item = { id: newId(), type: 'line', points: draft };
        draft = [];
        setMode('select');
        add(item);
      } else render();
    });

    // ----- คำแปล: แคชตามข้อความต้นฉบับ ไม่เรียกซ้ำ -----
    const cache = (() => {
      try {
        return new Map(Object.entries(JSON.parse(localStorage.getItem(CACHE_KEY) || '{}')));
      } catch {
        return new Map();
      }
    })();
    const inflight = new Map();
    // fresh: ผู้ใช้กดปุ่มแปลเอง ขอคำแปลใหม่ไม่อ่านจากแคช
    function translate(source, fresh = false) {
      if (!fresh && cache.has(source)) return Promise.resolve(cache.get(source));
      if (!inflight.has(source)) {
        inflight.set(source, (async () => {
          const response = await fetch('/api/translate', {
            method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: source }),
          });
          if (!response.ok) throw new Error('HTTP ' + response.status);
          const result = await response.json();
          if (!result.zh || !result.en) throw new Error('empty');
          cache.set(source, { zh: result.zh, en: result.en });
          while (cache.size > 100) cache.delete(cache.keys().next().value);
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(cache)));
          } catch {}
          return cache.get(source);
        })().finally(() => inflight.delete(source)));
      }
      return inflight.get(source);
    }

    async function fillTranslations(source) {
      status('translating');
      try {
        const result = await translate(source);
        history.patch((item) => LandDraw.withTranslation(item, source, result));
        save();
        status('');
        render();
      } catch {
        status('translateFailed'); // แสดงข้อความต้นฉบับต่อไป
      }
    }

    // ----- หน้าต่างแก้ไขข้อความ -----
    let editing = null; // { item, at, auto, basis, busy }
    const field = (l) => $('text-' + l);
    const fieldTexts = () => Object.fromEntries(LandDraw.LANGS.map((l) => [l, field(l).value.trim()]));
    function editorState() {
      const busy = Boolean(editing.busy);
      const button = $('text-translate');
      button.disabled = busy || !field('th').value.trim();
      button.setAttribute('aria-busy', String(busy));
      button.querySelector('span').textContent = t(busy ? 'translating' : 'translate');
      for (const l of ['zh', 'en']) field(l).readOnly = busy;
      $('text-stale').hidden = busy || !LandDraw.isStale(fieldTexts(), editing.basis);
    }
    function openEditor(item, at) {
      editing = { item, at: item?.at ?? at, auto: { ...item?.auto }, basis: {} };
      for (const l of ['zh', 'en']) editing.basis[l] = item?.src?.[l] ?? item?.text.th ?? '';
      for (const l of LandDraw.LANGS) field(l).value = item?.text[l] ?? '';
      const style = item ?? LandDraw.DEFAULT_STYLE;
      $('text-size').value = style.size;
      $('text-color').value = style.color;
      $('text-bg').value = style.bg;
      $('text-opacity').value = Math.round(style.opacity * 100);
      $('text-sizing').value = item && (item.w !== undefined || item.h !== undefined) ? 'manual' : 'auto';
      $('text-error').textContent = '';
      editorState();
      $('text-editor').showModal();
      field(lang()).focus();
    }

    field('th').addEventListener('input', editorState);
    for (const l of ['zh', 'en']) {
      // พิมพ์เอง = คำแปลของผู้ใช้สำหรับต้นฉบับปัจจุบัน
      field(l).addEventListener('input', () => {
        editing.auto[l] = false;
        editing.basis[l] = field('th').value.trim();
        editorState();
      });
    }

    $('text-translate').addEventListener('click', async () => {
      const typed = field('th').value.trim();
      if (!typed) return;
      // เติมตารางเมตรในต้นฉบับก่อน แสดงได้ทันทีแม้แปลไม่สำเร็จ
      const source = LandArea.annotate(typed);
      if (source !== typed) field('th').value = source;
      const session = editing;
      session.busy = true;
      $('text-error').textContent = '';
      editorState();
      const current = () => session === editing && $('text-editor').open;
      try {
        const result = await translate(source, true);
        // ต้นฉบับถูกแก้ระหว่างรอ: ทิ้งผลนี้ ให้กดแปลใหม่
        if (current() && field('th').value.trim() === source) {
          for (const l of ['zh', 'en']) {
            field(l).value = result[l];
            session.auto[l] = true;
            session.basis[l] = source;
          }
        }
      } catch {
        if (current()) $('text-error').textContent = t('translateFailed');
      } finally {
        session.busy = false;
        if (current()) editorState();
      }
    });

    $('text-editor').querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const { item, at, auto, basis } = editing;
      const typed = fieldTexts();
      if (!LandDraw.LANGS.some((l) => typed[l])) {
        $('text-error').textContent = t('textRequired');
        return;
      }
      const next = {
        id: item?.id ?? newId(), type: 'text', at, ...LandDraw.settle(typed, auto, basis),
        size: Math.min(48, Math.max(10, Number($('text-size').value) || LandDraw.DEFAULT_STYLE.size)),
        color: $('text-color').value, bg: $('text-bg').value, opacity: Number($('text-opacity').value) / 100,
      };
      if ($('text-sizing').value === 'manual') {
        // คงขนาดที่กำหนดไว้ หรือเริ่มจากขนาดที่เห็นอยู่ แล้วลากปรับต่อได้
        const shownBox = item && boxes.get(item.id);
        next.w = item?.w ?? LandDraw.boxSize('w', shownBox?.offsetWidth ?? 200);
        next.h = item?.h ?? LandDraw.boxSize('h', shownBox?.offsetHeight ?? 60);
      }
      $('text-editor').close();
      if (mode !== 'select') setMode('select');
      selected = next.id;
      if (item) replace(next);
      else add(next);
      if (LandDraw.missing(next).length) fillTranslations(next.text.th);
    });
    $('text-cancel').addEventListener('click', () => $('text-editor').close());

    // ----- ปุ่ม -----
    $('tools-toggle').addEventListener('click', () => {
      const open = $('tools-grid').hidden;
      $('tools-grid').hidden = !open;
      $('tools-toggle').setAttribute('aria-expanded', String(open));
      if (!open) setMode('none');
    });
    for (const button of document.querySelectorAll('#tools [data-mode]')) {
      button.addEventListener('click', () => setMode(mode === button.dataset.mode ? 'none' : button.dataset.mode));
    }
    $('tool-undo').addEventListener('click', () => step('undo'));
    $('tool-redo').addEventListener('click', () => step('redo'));
    $('draw-undo-point').addEventListener('click', () => step('undo'));
    $('draw-finish').addEventListener('click', finish);
    $('draw-cancel').addEventListener('click', () => setMode('none'));
    $('tool-delete').addEventListener('click', removeSelected);
    $('edit-delete').addEventListener('click', removeSelected);
    $('edit-text').addEventListener('click', () => openEditor(find(selected)));
    $('edit-point-delete').addEventListener('click', () => {
      const item = find(selected);
      const points = item.points.filter((_, i) => i !== vertex);
      vertex = null;
      move.drop(`draw:${item.id}:seg:`);
      replace({ ...item, points });
    });
    $('tool-clear').addEventListener('click', () => {
      if (!window.confirm(t('confirmClear'))) return;
      selected = null;
      draft = [];
      commit([]);
    });
    $('tool-visible').addEventListener('click', () => {
      visible = !visible;
      if (!visible) setMode('none');
      save();
      render();
    });

    document.addEventListener('keydown', (e) => {
      if ($('tools-grid').hidden || document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, select')) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
        e.preventDefault();
        step(key === 'y' || e.shiftKey ? 'redo' : 'undo');
      } else if (key === 'escape' && mode !== 'none') setMode('none');
      else if (key === 'enter' && draft.length >= 2 && !e.target.closest?.('button')) finish();
      else if ((key === 'delete' || key === 'backspace') && mode === 'select') removeSelected();
    });

    layers.onState(() => render());
    $('tools').hidden = false;
    render();
    return {
      /** เลือกวัตถุจาก Layer Manager */
      choose(id) {
        if (!find(id)) return false;
        if (!visible) {
          visible = true;
          save();
        }
        $('tools-grid').hidden = false;
        $('tools-toggle').setAttribute('aria-expanded', 'true');
        if (mode !== 'select') setMode('select');
        select(id);
        return true;
      },
      drawing: () => DRAW_MODES.includes(mode),
      refresh() {
        status('');
        render();
      },
      items: () => history.items(),
    };
  },
};
