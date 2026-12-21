// หน้า "ค้นหาแปลงและข้อจำกัด": คิวค้นหา นำผลเข้า กรอกเอง ตรวจเนื้อที่ และข้อจำกัด (แท็บเดียวกันใน dialog เดียว)
'use strict';
window.LandCollectUi = {
  // กลุ่มข้อจำกัด: [รหัสกลุ่ม, จำนวนข้อ] ข้อความอยู่ใน i18n เป็น lim.<กลุ่ม> และ lim.<กลุ่ม>.<ลำดับ>
  LIMITS: [['A', 5], ['B', 7], ['C', 3], ['D', 2], ['E', 2], ['F', 2]],
  TABS: ['queue', 'results', 'manual', 'check', 'limits'],
  FLAG: 'landmap.collect',

  init({ t, el, lang, getProject, save }) {
    const $ = (id) => document.getElementById(id);
    const C = window.LandCollect;
    const area = (tenths) => window.LandArea.formatArea(tenths, lang());
    let tab = 'queue';
    let parsed = null; // ผลลัพธ์ที่อ่านแล้ว รอกดเพิ่ม
    const status = (text) => ($('collect-status').textContent = text);
    const errors = (list) => $('collect-errors').replaceChildren(...list.map((m) => el('li', {}, m)));
    const textList = (items) => el('ul', { className: 'collect-list' }, ...items.map((m) => el('li', {}, m)));
    const section = (title, items) => items.length ? el('div', {}, el('h4', {}, `${title} (${items.length})`), textList(items)) : null;

    // บันทึกแล้วหน้าโหลดใหม่ จึงจำแท็บและข้อความไว้เปิดต่อ
    const saveAndReopen = async (project, message) => {
      sessionStorage.setItem(this.FLAG, JSON.stringify({ tab, message }));
      await save(project);
    };

    const groupOptions = () => getProject().groups.map((g) => new Option(`${g.id} · ${g.names?.[lang()] ?? g.name}`, g.id));

    function renderQueue() {
      const queue = getProject().queue ?? [];
      $('queue-list').replaceChildren(...(queue.length
        ? queue.map((q) => el('li', { className: 'q-' + q.status }, el('b', {}, q.parcelNo), ` ${q.district} ${q.province} · ${t('queue.' + q.status)}${q.note ? ' · ' + q.note : ''}`))
        : [el('li', {}, t('queueEmpty'))]));
      $('queue-download').disabled = !queue.some((q) => q.status !== 'done');
      $('queue-clear').disabled = !queue.some((q) => q.status === 'done');
    }

    function renderResults() {
      const select = $('results-group');
      const keep = select.value;
      select.replaceChildren(...groupOptions());
      if (keep) select.value = keep;
      if (!parsed) {
        $('results-summary').textContent = '';
        $('results-lists').replaceChildren();
        $('results-run').disabled = true;
        return;
      }
      const r = C.applyResults(getProject(), parsed, select.value);
      const row = ({ parcelNo, message }) => `${parcelNo ? t('deed', parcelNo) + ': ' : ''}${message}`;
      $('results-summary').textContent = t('resultsSummary', r.added.length, r.skipped.length, r.failed.length);
      $('results-lists').replaceChildren(...[section(t('resultsAdded'), r.added.map(row)), section(t('resultsWarnings'), r.warnings.map(row)),
        section(t('resultsSkipped'), r.skipped.map(row)), section(t('resultsFailed'), r.failed.map(row))].filter(Boolean));
      $('results-run').disabled = !r.added.length;
      $('results-run').dataset.ready = r.added.length ? '1' : '';
    }

    function renderManual() {
      const [rai, ngan, wa] = window.LandArea.UNITS[lang()];
      $('manual-rai').textContent = rai;
      $('manual-ngan').textContent = `${ngan} (0-3)`;
      $('manual-wa').textContent = wa;
      const select = $('manual-group');
      const keep = select.value;
      select.replaceChildren(...groupOptions());
      if (keep) select.value = keep;
    }

    function renderCheck() {
      const audit = C.auditAreas(getProject());
      $('check-intro').textContent = t('checkIntro', C.MISMATCH * 100);
      const row = (c) => t('checkRow', c.parcelNo, area(c.deedTenths), area(c.polygonTenths), c.percent);
      const block = (title, items) => el('div', {}, el('h4', {}, `${title} (${items.length})`), items.length ? textList(items) : el('p', {}, t('checkNone')));
      $('check-body').replaceChildren(
        block(t('checkMismatch'), audit.mismatched.map(row)),
        block(t('checkMatched'), audit.matched.map(row)),
        block(t('checkUnchecked'), audit.unchecked.map((no) => t('deed', no))),
      );
    }

    function renderLimits() {
      let n = 0;
      $('limits-body').replaceChildren(...this.LIMITS.map(([id, count]) => el('section', { className: 'limit-group' },
        el('h3', {}, t('lim.' + id)),
        el('ol', {}, ...Array.from({ length: count }, (_, i) => { n++; return el('li', {}, t(`lim.${id}.${i + 1}`)); })))));
    }

    const render = () => {
      for (const b of document.querySelectorAll('#collect-tabs [data-tab]')) {
        b.setAttribute('aria-selected', String(b.dataset.tab === tab));
        b.classList.toggle('on', b.dataset.tab === tab);
      }
      for (const p of document.querySelectorAll('#collect [data-panel]')) p.hidden = p.dataset.panel !== tab;
      renderQueue();
      renderResults();
      renderManual();
      renderCheck();
      renderLimits.call(this);
    };
    const open = (name) => {
      tab = this.TABS.includes(name) ? name : 'queue';
      status('');
      errors([]);
      render();
      $('projects').close();
      if (!$('collect').open) $('collect').showModal();
    };

    for (const b of document.querySelectorAll('#collect-tabs [data-tab]')) {
      b.addEventListener('click', () => { tab = b.dataset.tab; status(''); errors([]); render(); });
    }
    $('project-collect').addEventListener('click', () => open('queue'));
    $('project-limits').addEventListener('click', () => open('limits'));
    $('collect-close').addEventListener('click', () => $('collect').close());

    $('queue-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target.elements;
      const r = C.enqueue(getProject(), { province: f.province.value, district: f.district.value, deeds: C.parseDeeds(f.deeds.value) });
      errors(r.problems);
      if (r.problems.length) return;
      if (!r.added.length) return status(t('queueAdded', 0, r.skipped.length));
      await saveAndReopen(r.project, t('queueAdded', r.added.length, r.skipped.length));
    });
    $('queue-download').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(C.toQueueFile(getProject()), null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      el('a', { href: url, download: 'landmap-queue.json' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    $('queue-clear').addEventListener('click', () => saveAndReopen(C.removeDone(getProject()), ''));

    $('results-pick').addEventListener('click', () => $('results-file').click());
    $('results-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      errors([]);
      try {
        parsed = C.readResults(JSON.parse(await file.text()));
      } catch (error) {
        parsed = null;
        errors([error.message]);
      }
      renderResults();
    });
    $('results-group').addEventListener('change', renderResults);
    $('results-run').addEventListener('click', async () => {
      if (!parsed) return;
      const r = C.applyResults(getProject(), parsed, $('results-group').value);
      if (!r.added.length) return;
      $('results-run').disabled = true;
      try {
        window.LandProject.validate(r.project);
        await saveAndReopen(r.project, t('resultsSummary', r.added.length, r.skipped.length, r.failed.length));
      } catch (error) {
        errors([error.message]);
        $('results-run').disabled = false;
      }
    });

    $('manual-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const r = C.addManual(getProject(), f);
      errors(r.errors);
      if (r.errors.length) return;
      try {
        window.LandProject.validate(r.project);
        await saveAndReopen(r.project, [t('manualAdded', f.parcelNo), ...r.warnings].join(' · '));
      } catch (error) {
        errors([error.message]);
      }
    });

    // เปิดต่อหลังบันทึก (หน้าโหลดใหม่)
    const flag = sessionStorage.getItem(this.FLAG);
    if (flag) {
      sessionStorage.removeItem(this.FLAG);
      try {
        const { tab: saved, message } = JSON.parse(flag);
        open(saved === 'manual' || saved === 'results' ? 'check' : saved);
        status(message || '');
      } catch { /* ข้อมูลที่จำไว้เสีย ไม่ต้องเปิด */ }
    }
    return { open, refresh: () => { if ($('collect').open) render(); } };
  },
};
