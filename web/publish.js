// เผยแพร่ข้อมูลที่แสดงอยู่ไปเว็บ public: เลือกกลุ่ม ยืนยัน และย้อนการเผยแพร่ได้
'use strict';
window.LandPublish = {
  init({ t, el, data, showPrice, groupLabel, send, getJson }) {
    const $ = (id) => document.getElementById(id);
    const status = (text) => ($('publish-status').textContent = text);
    const chosen = () => [...$('publish-groups').querySelectorAll('input:checked')].map((box) => box.value);

    async function run(body, done) {
      $('publish-run').disabled = $('publish-undo').disabled = true;
      status(t('working'));
      try {
        await send('/api/publish', body);
        status(t(done));
        $('publish-undo').hidden = false;
      } catch (error) {
        status(error.message);
      }
      $('publish-run').disabled = $('publish-undo').disabled = false;
    }

    $('publish-run').addEventListener('click', () => {
      const groupIds = chosen();
      const bundle = window.LandProject.toPublic(data, { groupIds, showPrice });
      if (!bundle.units.length) return status(t('publishNone'));
      const names = data.groups.filter((g) => groupIds.includes(g.id)).map(groupLabel).join(', ');
      if (window.confirm(t('publishConfirm', names))) run({ bundle }, 'published');
    });
    $('publish-undo').addEventListener('click', () => window.confirm(t('publishUndoConfirm')) && run({ undo: true }, 'publishUndone'));
    $('publish-close').addEventListener('click', () => $('publish').close());

    return {
      async open() {
        const current = await getJson('/api/publish');
        // ติ๊กตามที่เว็บ public แสดงอยู่ ถ้ายังไม่เคยมีข้อมูลให้ติ๊กกลุ่มที่เสนอขาย
        const ticked = new Set(current.groups.length ? current.groups : data.groups.filter((g) => g.offered !== false).map((g) => g.id));
        $('publish-groups').replaceChildren(...data.groups.map((g) =>
          el('label', {}, el('input', { type: 'checkbox', value: g.id, checked: ticked.has(g.id) }), el('span', { textContent: groupLabel(g) }))));
        $('publish-price').textContent = t(showPrice ? 'publishWithPrice' : 'publishNoPrice');
        $('publish-undo').hidden = !current.hasPrevious;
        status('');
        $('publish').showModal();
      },
    };
  },
};
