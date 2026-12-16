import { ic } from '../core/icons.js';
import { reduceMotion } from '../shell/presentation-state.js';

export function arrangeWidgets(grid, ids, names, wide, commit, slots = null) {
  const cards = new Map(ids.map((id, i) => [id, grid.children[i]]));
  const scroll = grid.closest('.content');
  let order = ids.slice();
  let currentLanes = 0;
  const gripById = new Map();
  if (slots) {
    const help = document.createElement('p');
    help.id = 'dashboard-navigation-help';
    help.className = 'dashboard-keyboard-help';
    help.textContent = 'Tab moves down each column, then across. On a widget move button, Alt + Up or Down changes its position in the saved layout.';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Dashboard widgets');
    grid.setAttribute('aria-describedby', help.id);
    grid.before(help);
  }
  const laneCount = () => (slots ? Number(getComputedStyle(grid).getPropertyValue('--dashboard-lanes')) || 3 : 2);
  function layout(count = laneCount()) {
    currentLanes = count;
    const fragment = document.createDocumentFragment();
    let columns, side;
    // Keep a stable slot for a conditional card, e.g. when tomorrow has no deadlines.
    const positions = slots && count === 3 && !order.some(wide) ? slots.flatMap((id, i) => (cards.has(id) ? [i % count] : [])) : null;
    for (const [i, id] of order.entries()) {
      const card = cards.get(id);
      card.style.order = i;
      const full = wide(id);
      card.classList.toggle('xwide', full);
      if (full || count === 1) {
        fragment.append(card);
        columns = null;
      } else {
        if (!columns) {
          columns = Array.from({ length: count }, () => document.createElement('div'));
          columns.forEach(c => (c.className = 'xstack'));
          columns.forEach(column => (column.style.order = i));
          fragment.append(...columns);
          side = 0;
        }
        columns[positions?.[i] ?? side].append(card);
        side = (side + 1) % count;
      }
    }
    if (slots) {
      // Do not leave empty lanes in workspaces with only a few enabled cards.
      for (const col of fragment.querySelectorAll('.xstack:empty')) col.remove();
      const lanes = [...fragment.children];
      for (const [i, col] of lanes.entries()) {
        if (!col.classList.contains('xstack')) continue;
        const sameRow = el => el?.classList.contains('xstack');
        if (!sameRow(lanes[i - 1]) && !sameRow(lanes[i + 1])) col.classList.add('xwide');
        else if (count === 3 && sameRow(lanes[i - 1]) && !sameRow(lanes[i - 2]) && !sameRow(lanes[i + 1])) col.classList.add('span-two');
      }
    }
    if (slots && count > 1) {
      const lanes = [...fragment.children];
      for (let i = 0; i < lanes.length;) {
        if (!lanes[i].classList.contains('xstack')) {
          i++;
          continue;
        }
        let end = i;
        while (lanes[end]?.classList.contains('xstack')) end++;
        if (end - i > 1) {
          for (let col = i; col < end; col++) {
            lanes[col].setAttribute('role', 'group');
            lanes[col].setAttribute('aria-label', 'Column ' + (col - i + 1) + ' of ' + (end - i));
          }
        }
        i = end;
      }
    }
    for (const [index, id] of order.entries()) {
      gripById.get(id)?.setAttribute('aria-label', 'Move ' + names[id] + ', position ' + (index + 1) + ' of ' + order.length + ' in the saved layout');
    }
    grid.replaceChildren(fragment);
  }
  function move(id, index) {
    if (index < 0 || index >= order.length || index === order.indexOf(id)) return;
    const before = new Map([...cards.values()].map(el => [el, el.getBoundingClientRect()]));
    const top = scroll.scrollTop;
    order.splice(order.indexOf(id), 1);
    order.splice(index, 0, id);
    layout();
    scroll.scrollTop = top;
    commit(order);
    if (!reduceMotion()) {
      for (const [el, old] of before) {
        const box = el.getBoundingClientRect();
        el.animate([{ transform: 'translate(' + (old.left - box.left) + 'px,' + (old.top - box.top) + 'px)' }, { transform: 'none' }], {
          duration: 210,
          easing: 'ease-out',
        });
      }
    }
  }
  let dragging = false;
  for (const [id, card] of cards) {
    card.dataset.widget = id;
    if (ids.length < 2) continue;
    const grip = document.createElement('button');
    grip.className = 'widget-grip';
    grip.type = 'button';
    grip.title = 'Drag to move · Alt + ↑ / ↓';
    gripById.set(id, grip);
    grip.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
    grip.innerHTML = ic('grip-vertical', 16);
    card.querySelector('.panel-h,.warning-title').prepend(grip);
    grip.onkeydown = e => {
      if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key) || dragging) return;
      e.preventDefault();
      e.stopPropagation();
      move(id, order.indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1));
      grip.focus();
    };
    grip.onpointerdown = e => {
      if (e.button !== 0 || !e.isPrimary || dragging) return;
      e.preventDefault();
      dragging = true;
      grip.setPointerCapture(e.pointerId);
      const ghost = document.createElement('div');
      ghost.className = 'widget-ghost';
      ghost.textContent = names[id];
      document.body.append(ghost);
      card.classList.add('moving-widget');
      let x = e.clientX,
        y = e.clientY,
        frame,
        target,
        finished = false;
      function preview() {
        if (!grid.isConnected) return finish(false);
        const box = scroll.getBoundingClientRect();
        const dy = y < box.top + 52 ? -1 : y > box.bottom - 52 ? 1 : 0;
        if (dy) scroll.scrollTop += dy * 12;
        ghost.style.transform = 'translate3d(' + Math.min(x + 12, innerWidth - ghost.offsetWidth - 6) + 'px,' + Math.max(4, y - 42) + 'px,0)';
        const hit = document.elementFromPoint(x, y)?.closest('[data-widget]');
        const next = hit && grid.contains(hit) && hit !== card ? hit : null;
        if (next !== target) {
          target?.classList.remove('widget-before', 'widget-after');
          target = next;
          if (target) target.classList.add(order.indexOf(target.dataset.widget) < order.indexOf(id) ? 'widget-before' : 'widget-after');
        }
        frame = requestAnimationFrame(preview);
      }
      function escape(ev) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          finish(false);
        }
      }
      function cancel() {
        finish(false);
      }
      function finish(apply) {
        if (finished) return;
        finished = true;
        dragging = false;
        cancelAnimationFrame(frame);
        window.removeEventListener('keydown', escape, true);
        window.removeEventListener('blur', cancel);
        grip.onpointermove = grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = null;
        if (grip.hasPointerCapture(e.pointerId)) grip.releasePointerCapture(e.pointerId);
        ghost.remove();
        card.classList.remove('moving-widget');
        target?.classList.remove('widget-before', 'widget-after');
        if (apply && target) move(id, order.indexOf(target.dataset.widget));
        else if (slots && grid.isConnected) syncWidth();
      }
      grip.onpointermove = ev => {
        x = ev.clientX;
        y = ev.clientY;
      };
      grip.onpointerup = ev => {
        x = ev.clientX;
        y = ev.clientY;
        cancelAnimationFrame(frame);
        preview();
        finish(true);
      };
      grip.onpointercancel = grip.onlostpointercapture = cancel;
      window.addEventListener('keydown', escape, true);
      window.addEventListener('blur', cancel);
      preview();
    };
  }
  function syncWidth() {
    const count = laneCount();
    if (count === currentLanes || dragging) return;
    const focus = grid.contains(document.activeElement) ? document.activeElement : null;
    layout(count);
    focus?.focus({ preventScroll: true });
  }
  layout();
  if (slots) {
    const resize = new ResizeObserver(() => {
      if (!grid.isConnected) resize.disconnect();
      else syncWidth();
    });
    resize.observe(grid);
  }
}
