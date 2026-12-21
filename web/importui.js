// หน้านำเข้า Excel/CSV: ดาวน์โหลดเทมเพลต เลือกไฟล์ ดู Preview และข้อผิดพลาดรายแถว แล้วยืนยัน
'use strict';
window.LandImportUi = {
  init({ t, el, getProject, save, rename }) {
    const $ = (id) => document.getElementById(id);
    const I = window.LandImport;
    let pending = null;
    const status = (text) => ($('import-status').textContent = text);

    $('project-template').addEventListener('click', async () => {
      const url = URL.createObjectURL(I.makeTemplate());
      el('a', { href: url, download: 'landmap-import-template.xlsx' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    $('project-sheet').addEventListener('click', () => $('project-sheet-file').click());
    $('project-sheet-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const project = getProject();
      let result;
      try {
        result = I.check(project, await I.readFile(file));
      } catch (error) {
        result = { errors: [{ sheet: '', line: 0, message: error.message }], warnings: [], plan: null };
      }
      pending = result;
      const row = ({ sheet, line, message }) => el('li', {}, `${sheet}${line ? ' ' + t('importRow', line) : ''}: ${message}`);
      const { plan } = result;
      $('import-summary').textContent = plan && !result.errors.length
        ? t('importSummary', plan.groups.length, plan.parcels.length) : t('importErrors', result.errors.length);
      $('import-errors').replaceChildren(...result.errors.map(row));
      $('import-warnings').replaceChildren(...result.warnings.map(row));
      $('import-run').disabled = Boolean(result.errors.length) || !(plan.groups.length || plan.parcels.length || plan.name !== undefined || plan.showPrice !== undefined);
      status('');
      $('projects').close();
      $('import').showModal();
    });
    $('import-run').addEventListener('click', async () => {
      if (!pending || pending.errors.length) return;
      $('import-run').disabled = true;
      status(t('working'));
      try {
        const project = getProject();
        const next = window.LandProject.finishEdit(project, I.apply(project, pending.plan));
        window.LandProject.validate(next);
        if (pending.plan.name !== undefined) await rename(pending.plan.name);
        await save(next);
      } catch (error) {
        status(error.message);
        $('import-run').disabled = false;
      }
    });
    $('import-close').addEventListener('click', () => $('import').close());
  },
};
