// หน้าแก้ไขกลุ่ม แปลง มุมมองด่วน และทางเชื่อม ของโครงการ (เฉพาะเว็บที่เปิดการจัดการโครงการ)
'use strict';
window.LandEditor = {
  init({ map, t, el, money, project, defaultPresets, selectedGroups, groupLabel, presetLabel, onDraw, save, reset }) {
    const $ = (id) => document.getElementById(id);
    const P = window.LandProject;
    const lang = () => document.documentElement.lang.slice(0, 2);
    let draft = null;
    let ring = null; // จุดของทางเชื่อมที่กำลังวาด
    const preview = window.L.layerGroup();

    const status = (text) => ($('editor-status').textContent = text);
    const button = (key, onClick) => {
      const node = el('button', { type: 'button', textContent: t(key) });
      node.addEventListener('click', onClick);
      return node;
    };
    const input = (props, onInput) => {
      const node = el('input', props);
      node.addEventListener('input', () => onInput(node));
      return node;
    };
    const select = (options, value, onChange) => {
      const node = el('select', {}, ...options.map(([id, text]) => new Option(text, id, false, id === value)));
      node.addEventListener('change', () => onChange(node.value));
      return node;
    };
    const field = (key, control) => el('label', {}, el('span', { textContent: t(key) }), control);
    const partsInGroup = (id) => draft.parcels.reduce((n, p) => n + p.parts.filter((part) => part.group === id).length, 0);

    /** ช่องตัวเลขที่เว้นว่างได้: ว่าง = ลบค่า */
    const optional = (target, key, props, toValue = Number, toInput = (v) => v) => input(
      { type: 'number', min: 0, value: target[key] === undefined ? '' : toInput(target[key]), ...props },
      (n) => {
        if (n.value === '') delete target[key];
        else target[key] = Math.max(0, toValue(Number(n.value)) || 0);
      });

    function groupRow(group) {
      const color = input({ type: 'color', value: group.color ?? '#43a047', disabled: !group.color }, (n) => (group.color = n.value));
      const own = el('input', { type: 'checkbox', checked: Boolean(group.color) });
      own.addEventListener('change', () => {
        color.disabled = !own.checked;
        if (own.checked) group.color = color.value;
        else delete group.color;
      });
      const name = (lang) => input({ value: group.names?.[lang] ?? '', maxLength: 100, lang: lang === 'zh' ? 'zh-CN' : lang }, (n) => {
        group.names = { ...group.names, [lang]: n.value.trim() };
        if (!group.names[lang]) delete group.names[lang];
      });
      const remove = button('remove', () => {
        draft.groups.splice(draft.groups.indexOf(group), 1);
        draw();
      });
      remove.disabled = partsInGroup(group.id) > 0;
      if (remove.disabled) remove.title = t('groupInUse');
      return el('li', { className: 'editor-group' },
        field('textTh', input({ value: group.name, maxLength: 100, required: true, className: 'group-name' }, (n) => (group.name = n.value))),
        field('textZh', name('zh')),
        field('textEn', name('en')),
        field('statusLabel', select(P.STATUSES.map((s) => [s, t('status.' + s)]), group.status, (v) => (group.status = v))),
        field('pricePerRai', optional(group, 'price', { step: 1, className: 'group-price' })),
        el('label', { className: 'editor-color' }, own, el('span', { textContent: t('oneColor') }), color),
        remove);
    }

    function partRow(parcel, part) {
      const title = `${parcel.order}. ${t('deed', parcel.parcelNo)}${part.tag ? ' · ' + window.LandI18n.dataText(lang(), part.tag) : ''}`;
      const main = select(draft.groups.map((g) => [g.id, groupLabel(g)]), part.group, (v) => {
        part.group = v;
        draw();
      });
      main.dataset.parcel = parcel.parcelNo;
      const extra = draft.groups.filter((g) => g.id !== part.group).map((g) => {
        const box = el('input', { type: 'checkbox', checked: Boolean(part.extraGroups?.includes(g.id)), value: g.id });
        box.addEventListener('change', () => {
          const rest = (part.extraGroups ?? []).filter((id) => id !== g.id);
          part.extraGroups = box.checked ? [...rest, g.id] : rest;
        });
        return el('label', {}, box, el('span', { textContent: groupLabel(g) }));
      });
      const groupPrice = draft.groups.find((g) => g.id === part.group)?.price;
      const price = optional(part, 'price', { step: 1, className: 'part-price', placeholder: groupPrice === undefined ? '' : money(groupPrice) });
      const sale = optional(part, 'saleTenths', { step: 0.1, max: part.tenths / 10, className: 'part-sale', placeholder: part.tenths / 10 },
        (v) => Math.min(part.tenths, Math.round(v * 10)), (v) => v / 10);
      return el('li', {}, el('b', { textContent: title }), field('mainGroup', main),
        field('partPrice', price), field('saleSqWa', sale),
        el('small', { textContent: window.LandArea.describeArea(part.tenths, lang()) }),
        el('details', {}, el('summary', { textContent: t('extraGroups') }), ...extra));
    }

    function presetRow(preset) {
      const name = input({ value: preset.name ?? '', placeholder: presetLabel(preset), maxLength: 60 }, (n) => {
        if (n.value.trim()) preset.name = n.value.trim();
        else if (defaultPresets.some((p) => p.id === preset.id)) delete preset.name;
      });
      const labels = draft.groups.filter((g) => preset.groups.includes(g.id)).map(groupLabel).join(', ');
      return el('li', {}, name, el('small', { textContent: labels }), button('remove', () => {
        draft.presets.splice(draft.presets.indexOf(preset), 1);
        draw();
      }));
    }

    const materialPresets = () => (draft.presets ??= defaultPresets.map(({ id, groups }) => ({
      id, groups: id === 'all' ? draft.groups.map((g) => g.id) : groups.filter((g) => draft.groups.some((x) => x.id === g)),
    })).filter((p) => p.groups.length));

    function accessFields() {
      const link = draft.accessLink;
      const nodes = [];
      if (link) {
        const preview = el('small', { textContent: window.LandArea.describeArea(link.tenths, lang()) });
        nodes.push(
          field('accessParcel', select(draft.parcels.map((p) => [String(p.order), `${p.order}. ${t('deed', p.parcelNo)}`]), String(link.order), (v) => (link.order = Number(v)))),
          field('accessSqWa', input({ type: 'number', min: 0, step: 0.1, value: link.tenths / 10, id: 'access-area' }, (n) => {
            link.tenths = Math.max(0, Math.round(Number(n.value) * 10) || 0);
            preview.textContent = window.LandArea.describeArea(link.tenths, lang());
          })),
          preview,
          button('accessRemove', () => {
            delete draft.accessLink;
            draw();
          }));
      }
      const start = button('accessDraw', startRing);
      start.id = 'access-draw';
      start.disabled = !draft.parcels.length;
      return [...nodes, start];
    }

    function draw() {
      const presets = draft.presets ?? defaultPresets.filter((p) => p.groups.some((g) => draft.groups.some((x) => x.id === g)));
      $('editor-groups').replaceChildren(...draft.groups.map(groupRow));
      $('editor-parcels').replaceChildren(...[...draft.parcels].sort((a, b) => a.order - b.order).flatMap((p) => p.parts.map((part) => partRow(p, part))));
      $('editor-presets').replaceChildren(...(draft.presets
        ? presets.map(presetRow)
        : presets.map((p) => el('li', {}, el('span', { textContent: presetLabel(p) }), button('remove', () => {
          const list = materialPresets();
          list.splice(list.findIndex((x) => x.id === p.id), 1);
          draw();
        })))));
      $('editor-access').replaceChildren(...accessFields());
      $('show-price').checked = Boolean(draft.showPrice);
    }

    // ----- วาดทางเชื่อมบนแผนที่ -----
    function showRing() {
      preview.clearLayers();
      for (const point of ring) window.L.circleMarker(point, { radius: 5, color: '#111', fillColor: '#ffd54f', fillOpacity: 1, interactive: false }).addTo(preview);
      if (ring.length > 1) window.L.polygon(ring, { color: '#ffd54f', weight: 3, dashArray: '6 4', interactive: false }).addTo(preview);
      $('ring-done').disabled = ring.length < 3;
      $('ring-undo').disabled = !ring.length;
    }
    function startRing() {
      ring = [];
      $('editor').close();
      $('ring-bar').hidden = false;
      preview.addTo(map);
      map.getContainer().classList.add('drawing');
      map.doubleClickZoom.disable();
      onDraw();
      showRing();
    }
    function endRing(keep) {
      if (keep) {
        const parcel = draft.parcels.find((p) => p.order === draft.accessLink?.order) ?? draft.parcels[0];
        draft.accessLink = { order: parcel.order, rings: [ring], tenths: P.ringTenths(ring) };
      }
      ring = null;
      preview.remove();
      $('ring-bar').hidden = true;
      map.getContainer().classList.remove('drawing');
      map.doubleClickZoom.enable();
      draw();
      $('editor').showModal();
    }
    map.on('click', (e) => {
      if (!ring) return;
      ring.push([Number(e.latlng.lat.toFixed(8)), Number(e.latlng.lng.toFixed(8))]);
      showRing();
    });
    $('ring-done').addEventListener('click', () => endRing(true));
    $('ring-cancel').addEventListener('click', () => endRing(false));
    $('ring-undo').addEventListener('click', () => {
      ring.pop();
      showRing();
    });

    // ----- ปุ่มของหน้าแก้ไข -----
    $('show-price').addEventListener('change', (e) => {
      if (e.target.checked) draft.showPrice = true;
      else delete draft.showPrice;
    });
    $('group-add').addEventListener('click', () => {
      draft.groups.push({ id: P.nextId(draft.groups, 'G'), name: t('newGroup'), offered: true, status: 'sale' });
      draw();
    });
    $('preset-add').addEventListener('click', () => {
      const groups = selectedGroups().filter((id) => draft.groups.some((g) => g.id === id));
      const name = $('preset-name').value.trim();
      if (!name || !groups.length) return status(t('presetNeeds'));
      const list = materialPresets();
      list.push({ id: P.nextId(list, 'v'), name, groups });
      $('preset-name').value = '';
      status('');
      draw();
    });
    $('preset-default').addEventListener('click', () => {
      delete draft.presets;
      draw();
    });
    $('editor-save').addEventListener('click', async () => {
      if (draft.groups.some((g) => !g.name.trim())) return status(t('groupNameRequired'));
      $('editor-save').disabled = true;
      status(t('working'));
      try {
        await save(P.finishEdit(project, draft));
      } catch (error) {
        status(error.message);
        $('editor-save').disabled = false;
      }
    });
    $('editor-cancel').addEventListener('click', () => $('editor').close());
    $('editor-reset').hidden = !reset;
    $('editor-reset').addEventListener('click', async () => {
      if (!window.confirm(t('confirmReset'))) return;
      try {
        await reset();
      } catch (error) {
        status(error.message);
      }
    });

    return {
      drawing: () => Boolean(ring),
      open() {
        draft = P.prepareEdit(project);
        status('');
        draw();
        $('editor').showModal();
      },
    };
  },
};
