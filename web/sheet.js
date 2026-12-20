// แผงข้อมูลบนมือถือเป็น Bottom Sheet ลากได้ 3 ระดับ (จอกว้างกว่านั้นไม่ทำอะไร)
'use strict';
window.LandSheet = {
  init({ panel, handle, content, onLevel }) {
    const LEVELS = ['compact', 'expanded', 'full'];
    const EXPANDED = 0.6;
    const FLICK = 0.4; // พิกเซลต่อมิลลิวินาที: ปัดเร็วกว่านี้ข้ามไประดับถัดไป
    const mobile = window.matchMedia('(max-width: 700px)');
    const screen = () => document.documentElement.clientHeight;
    let level = panel.classList.contains('collapsed') ? 'compact' : 'expanded';
    let drag = null;
    let dragged = false;

    function heightOf(name) {
      if (name === 'full') return screen(); // CSS จำกัดไม่ให้เกิน safe area ด้านบน
      if (name === 'expanded') return Math.round(screen() * EXPANDED);
      // สรุป: จบที่ขอบบนของรายละเอียด รวมเส้นขอบและ safe area ด้านล่าง
      return content.offsetTop + panel.offsetHeight - panel.clientHeight + parseFloat(getComputedStyle(panel).paddingBottom);
    }

    function set(next) {
      level = next;
      panel.dataset.level = level;
      onLevel(level);
      if (level === 'compact') panel.scrollTop = 0;
      panel.style.height = heightOf(level) + 'px';
    }
    const step = (by) => set(LEVELS[Math.max(0, Math.min(LEVELS.length - 1, LEVELS.indexOf(level) + by))]);

    function sync() {
      if (mobile.matches) {
        // สถานะซ่อน/แสดงที่เปลี่ยนตอนจอกว้างมีผลต่อระดับด้วย
        const collapsed = panel.classList.contains('collapsed');
        set(collapsed ? 'compact' : level === 'compact' ? 'expanded' : level);
      } else {
        delete panel.dataset.level;
        panel.style.height = '';
      }
    }

    // ----- ลาก: เฉพาะที่จับและหัวแผง (กับยอดรวมตอนย่อ) ส่วนรายละเอียดเลื่อนตามปกติ -----
    const zone = (target) => !target.closest('select, input, a, label, button:not(#sheet-handle)') &&
      Boolean(target.closest('#sheet-handle, header') || (level === 'compact' && target.closest('#total')));

    panel.addEventListener('pointerdown', (e) => {
      dragged = false;
      if (!mobile.matches || drag || e.button > 0 || !zone(e.target)) return;
      drag = { id: e.pointerId, y: e.clientY, height: panel.offsetHeight, moved: false, samples: [[e.timeStamp, e.clientY]] };
    });
    panel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== drag?.id) return;
      const dy = e.clientY - drag.y;
      if (!drag.moved) {
        if (Math.abs(dy) < 6) return;
        drag.moved = true;
        panel.setPointerCapture(e.pointerId);
        panel.classList.add('dragging');
      }
      drag.samples = [...drag.samples, [e.timeStamp, e.clientY]].filter(([time]) => e.timeStamp - time < 100);
      panel.style.height = Math.max(heightOf('compact'), Math.min(screen(), drag.height - dy)) + 'px';
    });
    function release(e) {
      if (e.pointerId !== drag?.id) return;
      const { moved, samples, height } = drag;
      drag = null;
      if (!moved) return;
      dragged = true;
      panel.classList.remove('dragging');
      const [time, y] = samples[0];
      const speed = e.type === 'pointercancel' ? 0 : (e.clientY - y) / Math.max(1, e.timeStamp - time);
      const now = panel.offsetHeight;
      const nearest = LEVELS.reduce((best, name) => (Math.abs(heightOf(name) - now) < Math.abs(heightOf(best) - now) ? name : best));
      // ปัดเร็ว: ไปอย่างน้อยหนึ่งระดับตามทิศที่ปัด
      const up = speed < 0;
      const passed = up ? heightOf(nearest) > height : heightOf(nearest) < height;
      if (Math.abs(speed) > FLICK && !passed) step(up ? 1 : -1);
      else set(nearest);
    }
    panel.addEventListener('pointerup', release);
    panel.addEventListener('pointercancel', release);

    // แตะที่จับ: ย่อ -> 60% -> เต็มจอ -> ย่อ
    handle.addEventListener('click', () => {
      if (dragged) return;
      set(LEVELS[(LEVELS.indexOf(level) + 1) % LEVELS.length]);
    });
    handle.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      step(e.key === 'ArrowUp' ? 1 : -1);
    });

    // ความสูงของส่วนสรุปเปลี่ยนตามภาษาและยอดรวม
    const summary = new ResizeObserver(() => {
      if (mobile.matches && level === 'compact' && !drag) panel.style.height = heightOf('compact') + 'px';
    });
    for (const node of panel.querySelectorAll('header, #total, .unified-switch')) summary.observe(node);
    window.addEventListener('resize', () => mobile.matches && set(level));
    mobile.addEventListener('change', sync);
    sync();

    return { active: () => mobile.matches, level: () => level, set };
  },
};
