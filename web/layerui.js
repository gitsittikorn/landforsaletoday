// Layer Manager (ลากจัดลำดับ เลือก ซ่อน ล็อก) และเมนูคลิกขวา/กดค้างบนวัตถุ
'use strict';
window.LandLayerUi = {
  init({ map, t, el, layers, choose }) {
    const $ = (id) => document.getElementById(id);
    const OPS = [['front', 'layerFront'], ['forward', 'layerForward'], ['backward', 'layerBackward'], ['back', 'layerBack']];
    let dragging = null;

    function flash(id) {
      const pane = map.getPane(layers.paneName(id));
      if (!pane) return;
      pane.classList.add('layer-flash');
      setTimeout(() => pane.classList.remove('layer-flash'), 900);
    }
    function pick(id) {
      if (id.startsWith('item:') && choose(id)) return;
      flash(id);
    }

    function render() {
      const list = layers.list();
      $('layer-empty').hidden = list.length > 0;
      $('layer-list').replaceChildren(...list.map((item, i) => {
        const button = (cls, key, text, onClick, extra = {}) => {
          const b = el('button', { type: 'button', className: cls, title: t(key), textContent: text, ...extra });
          b.setAttribute('aria-label', t(key));
          b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
          return b;
        };
        const li = el('li', { className: 'layer-row' + (item.hidden ? ' off' : '') + (item.locked ? ' locked' : ''), draggable: true },
          el('span', { className: 'layer-name', textContent: item.name }),
          button('layer-up', 'layerForward', '▲', () => layers.move(item.id, 'forward'), { disabled: i === 0 }),
          button('layer-down', 'layerBackward', '▼', () => layers.move(item.id, 'backward'), { disabled: i === list.length - 1 }),
          button('layer-eye', item.hidden ? 'layerShow' : 'layerHide', item.hidden ? '◌' : '●', () => layers.setHidden(item.id, !item.hidden)),
          button('layer-lock', item.locked ? 'layerUnlock' : 'layerLock', item.locked ? '🔒' : '🔓', () => layers.setLocked(item.id, !item.locked)));
        li.dataset.layer = item.id;
        li.addEventListener('click', () => pick(item.id));
        li.addEventListener('dragstart', (e) => {
          dragging = item.id;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', item.id);
        });
        li.addEventListener('dragover', (e) => {
          if (!dragging || dragging === item.id) return;
          e.preventDefault();
          const after = e.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2;
          li.dataset.drop = after ? 'below' : 'above';
        });
        li.addEventListener('dragleave', () => delete li.dataset.drop);
        li.addEventListener('drop', (e) => {
          e.preventDefault();
          const below = li.dataset.drop === 'below';
          delete li.dataset.drop;
          // รายการบนสุดของลิสต์คือด้านหน้าสุด: วางด้านล่างของแถว = อยู่หลังแถวนั้น
          if (dragging) layers.drop(dragging, item.id, !below);
          dragging = null;
        });
        li.addEventListener('dragend', () => (dragging = null));
        return li;
      }));
    }
    layers.onList(render);
    layers.onState(render);

    $('tool-layers').addEventListener('click', () => {
      const open = $('layer-panel').hidden;
      $('layer-panel').hidden = !open;
      $('tool-layers').setAttribute('aria-pressed', String(open));
    });
    $('layer-close').addEventListener('click', () => $('tool-layers').click());

    // ----- เมนูคลิกขวา (Desktop) และกดค้าง (Mobile) -----
    const menu = el('div', { id: 'layer-menu', role: 'menu', hidden: true });
    document.body.append(menu);
    const closeMenu = () => (menu.hidden = true);
    map.getContainer().addEventListener('contextmenu', (e) => {
      const pane = e.target.closest?.('.leaflet-pane[data-layer]');
      if (!pane) return closeMenu();
      e.preventDefault();
      const id = pane.dataset.layer;
      menu.replaceChildren(...OPS.map(([op, key]) => {
        const b = el('button', { type: 'button', role: 'menuitem', textContent: t(key) });
        b.addEventListener('click', () => {
          layers.move(id, op);
          closeMenu();
        });
        return b;
      }));
      menu.hidden = false;
      const { clientWidth: w, clientHeight: h } = document.documentElement;
      menu.style.left = Math.min(e.clientX, w - menu.offsetWidth - 4) + 'px';
      menu.style.top = Math.min(e.clientY, h - menu.offsetHeight - 4) + 'px';
    });
    document.addEventListener('pointerdown', (e) => !menu.contains(e.target) && closeMenu(), true);
    document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu());
    map.on('movestart zoomstart', closeMenu);
    render();
  },
};
