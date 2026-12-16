// Each group handles only its own drag, leaving card and project drags alone.
export function reorderable(nodes, horizontal = false, commit) {
  const items = Array.from(nodes);
  if (items.length < 2) return;
  const root = items[0].parentElement;
  let source;
  const clear = () => items.forEach(x => x.classList.remove('move-before', 'move-after', 'move-source'));
  const current = () => Array.from(root.children).filter(x => items.includes(x));
  function move(from, to) {
    const order = current();
    if (!to || to === from) return;
    if (order.indexOf(from) < order.indexOf(to)) to.after(from);
    else to.before(from);
    commit?.(current(), from);
  }
  for (const item of items) {
    item.draggable = true;
    item.classList.add('movable');
    item.ondragstart = e => {
      e.stopPropagation();
      source = item;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', item.dataset.tab || item.dataset.order);
      item.classList.add('move-source');
    };
    item.ondragover = e => {
      if (!source) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      const order = current();
      for (const x of items) x.classList.remove('move-before', 'move-after');
      if (item !== source) item.classList.add(order.indexOf(source) < order.indexOf(item) ? 'move-after' : 'move-before');
      if (horizontal) {
        const box = root.getBoundingClientRect();
        if (e.clientX < box.left + 32) root.scrollLeft -= 24;
        if (e.clientX > box.right - 32) root.scrollLeft += 24;
      }
    };
    item.ondrop = e => {
      if (!source) return;
      e.preventDefault();
      e.stopPropagation();
      const from = source;
      source = null;
      clear();
      move(from, item);
    };
    item.ondragend = () => {
      source = null;
      clear();
    };
    item.onkeydown = e => {
      if (!e.altKey) return;
      const delta = e.key === (horizontal ? 'ArrowLeft' : 'ArrowUp') ? -1 : e.key === (horizontal ? 'ArrowRight' : 'ArrowDown') ? 1 : 0;
      if (!delta) return;
      e.preventDefault();
      e.stopPropagation();
      const order = current().filter(x => x.style.display !== 'none');
      const focused = document.activeElement;
      move(item, order[order.indexOf(item) + delta]);
      if (focused?.isConnected) focused.focus();
    };
  }
}

export function arrangeTabs(nodes, p, allIds, saveOrder) {
  const tabs = Array.from(nodes);
  if (!tabs.length) return;
  const root = tabs[0].parentElement;
  const sorted = [...new Set([...(p.tabOrder || []), ...tabs.map(x => x.dataset.tab)])];
  const byId = new Map(tabs.map(x => [x.dataset.tab, x]));
  const end = tabs.at(-1).nextSibling;
  if (p.tabOrder) for (const id of sorted) if (byId.has(id)) root.insertBefore(byId.get(id), end);
  const bar = root.matches('.tabs');
  for (const el of tabs) {
    if (p.hiddenTabs?.includes(el.dataset.tab)) el.style.display = 'none';
    el.title = el.textContent.trim() + ' · Drag to reorder';
    el.setAttribute('aria-keyshortcuts', bar ? 'Alt+ArrowLeft Alt+ArrowRight' : 'Alt+ArrowUp Alt+ArrowDown');
  }
  reorderable(tabs, bar, (order, from) => {
    const ids = order.map(x => x.dataset.tab);
    const all = bar ? sorted.filter(id => byId.has(id)) : [...new Set([...allIds, ...sorted])];
    const queue = ids.slice();
    const next = all.map(id => (byId.has(id) ? queue.shift() : id));
    saveOrder(next, from.dataset.tab, bar);
  });
}
