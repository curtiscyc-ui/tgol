// Bend only the backdrop at the rounded edge. Text and hit targets stay flat.
const ns = 'http://www.w3.org/2000/svg';
let defs, observer, lit, frame, point, previous;
const reduced = matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)');
const active = () => document.documentElement.hasAttribute('data-glass') && !reduced.matches && !document.documentElement.hasAttribute('data-motion');
function lens(el) {
  const w = el.offsetWidth,
    h = el.offsetHeight;
  if (!w || !h || !active()) return;
  const radius = Math.min(w / 2, h / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 18);
  const key = 'lens-' + w + '-' + h + '-' + Math.round(radius);
  if (!document.getElementById(key)) {
    const canvas = document.createElement('canvas');
    const width = (canvas.width = Math.ceil(w / 2)),
      height = (canvas.height = Math.ceil(h / 2));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pixels = ctx.createImageData(width, height),
      data = pixels.data;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const dx = x * 2 + 1 - w / 2,
          dy = y * 2 + 1 - h / 2;
        const a = Math.max(0, Math.abs(dx) - w / 2 + radius),
          b = Math.max(0, Math.abs(dy) - h / 2 + radius);
        const len = Math.hypot(a, b);
        const bend = len ? Math.max(0, 1 - (radius - len) / Math.min(radius, 14)) ** 2 : 0;
        const i = 4 * (x + y * width);
        data[i] = 128 - ((120 * Math.sign(dx) * a) / (len || 1)) * bend;
        data[i + 1] = 128 - ((120 * Math.sign(dy) * b) / (len || 1)) * bend;
        data[i + 3] = 255;
      }
    ctx.putImageData(pixels, 0, 0);
    const f = document.createElementNS(ns, 'filter');
    f.id = key;
    for (const [k, v] of Object.entries({ x: 0, y: 0, width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
    f.innerHTML = `<feImage width="${w}" height="${h}" preserveAspectRatio="none" href="${canvas.toDataURL()}" result="lensMap"/><feDisplacementMap in="SourceGraphic" in2="lensMap" scale="22" xChannelSelector="R" yChannelSelector="G"/>`;
    defs.append(f);
    while (defs.childElementCount > 16) defs.firstElementChild.remove();
  }
  el.style.setProperty('--lens', 'url(#' + key + ')');
}
function light() {
  frame = 0;
  const el = point?.target.closest?.('.btn,.sitem,.tab,.seg button,.topsearch,.kcard,.tcard,.ibtn');
  if (lit !== el) {
    lit?.style.removeProperty('--shine');
    lit = el;
  }
  if (!el?.isConnected || !active()) return;
  const box = el.getBoundingClientRect();
  el.style.setProperty('--shine', `radial-gradient(ellipse 105px 68px at ${point.clientX - box.left}px ${point.clientY - box.top}px,#ffffff28,transparent)`);
}
export function refreshGlass() {
  observer?.disconnect();
  if (!active()) {
    previous = null;
    if (defs) {
      defs.replaceChildren();
      lit = null;
      point = null;
    }
    return;
  }
  if (!defs) {
    defs = document.createElementNS(ns, 'svg');
    defs.setAttribute('aria-hidden', 'true');
    defs.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
    document.body.append(defs);
    observer = new ResizeObserver(entries => {
      for (const { target } of entries) if (target.isConnected) lens(target);
    });
    document.addEventListener(
      'pointermove',
      e => {
        if (!active()) return;
        point = e;
        if (!frame) frame = requestAnimationFrame(light);
      },
      { passive: true },
    );
    document.addEventListener('pointerout', e => {
      if (!e.relatedTarget) lit?.style.removeProperty('--shine');
    });
  }
  for (const el of document.querySelectorAll('.side,.topbar,.pop,.palette,.modal,.drawer:not(.full)')) observer.observe(el);
  const tab = document.querySelector('.proj-h .tabs .tab.on');
  if (tab && previous?.id === tab.dataset.id && previous.key !== tab.dataset.tab) {
    const delta = previous.x - tab.getBoundingClientRect().left;
    if (Math.abs(delta) < window.innerWidth)
      tab.animate(
        [
          { translate: delta + 'px 0', scale: '1.06 0.94' },
          { translate: '0 0', scale: '1 1' },
        ],
        { pseudoElement: '::before', duration: 340, easing: 'cubic-bezier(.2,.86,.28,1.08)' },
      );
  }
  previous = tab ? { id: tab.dataset.id, key: tab.dataset.tab, x: tab.getBoundingClientRect().left } : null;
}
