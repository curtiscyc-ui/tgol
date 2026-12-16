const hex = rgb => '#' + rgb.map(n => Math.round(n).toString(16).padStart(2, '0')).join('');
export function resolveColor(c) {
  if (/^#[a-f0-9]{6}$/i.test(c)) return c;
  const tmp = document.createElement('span');
  tmp.style.color = c;
  document.body.append(tmp);
  const v = getComputedStyle(tmp).color;
  tmp.remove();
  return hex(v.match(/\d+/g).slice(0, 3).map(Number));
}
export function chooseColor(color, apply, reset) {
  const d = document.createElement('dialog');
  d.className = 'studio spectrum';
  d.innerHTML = `<form><div class="modal-h"><h2>Choose color</h2><button class="btn btn-ghost" type="button" data-cancel>Cancel</button></div><div class="modal-b">
 <div class="disk"><canvas width="256" height="256" aria-label="Hue and saturation"></canvas><i></i></div>
 <label>Brightness<input type="range" min="0" max="255" step="1"></label>
 <div class="row"><b></b><input aria-label="Hex color" class="input" pattern="#?[0-9a-fA-F]{6}" maxlength="7" required></div></div>
 <div class="modal-f">${reset ? '<button type="button" data-reset class="btn btn-ghost">Reset</button>' : ''}<span class="sp"></span><button class="btn btn-primary">Apply</button></div></form>`;
  document.body.append(d);
  const get = s => d.querySelector(s),
    canvas = get('canvas'),
    ctx = canvas.getContext('2d'),
    value = get('[type=range]'),
    field = get('[pattern]');
  const image = ctx.createImageData(256, 256);
  function rgb(h, s, v) {
    const at = n => {
      const k = (n + (h * 3) / Math.PI + 6) % 6;
      return v * (1 - s * Math.max(0, Math.min(1, k, 4 - k)));
    };
    return [at(5), at(3), at(1)];
  }
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const dx = x - 127.5,
        dy = y - 127.5;
      image.data.set([...rgb(Math.atan2(dy, dx), Math.min(1, Math.hypot(dx, dy) / 128), 255), 255], (y * 256 + x) * 4);
    }
  ctx.putImageData(image, 0, 0);
  let h = 0,
    s = 0;
  function paint(write = true) {
    const c = hex(rgb(h, s, +value.value));
    if (write) field.value = c;
    canvas.style.filter = 'brightness(' + value.value / 255 + ')';
    get('i').style.left = 50 + 50 * s * Math.cos(h) + '%';
    get('i').style.top = 50 + 50 * s * Math.sin(h) + '%';
    get('b').style.background = c;
  }
  function parse(c) {
    const [r, g, b] = c.match(/[a-f\d]{2}/gi).map(v => parseInt(v, 16));
    const m = Math.max(r, g, b),
      a = m - Math.min(r, g, b);
    h = a ? ((m === r ? (g - b) / a : m === g ? 2 + (b - r) / a : 4 + (r - g) / a) * Math.PI) / 3 : 0;
    s = m ? a / m : 0;
    value.value = m;
    paint(false);
  }
  field.value = resolveColor(color);
  parse(field.value);
  field.oninput = () => {
    if (field.validity.valid) parse(field.value);
  };
  value.oninput = () => paint();
  function point(e) {
    const box = canvas.getBoundingClientRect(),
      x = ((e.clientX - box.left) / box.width) * 2 - 1,
      y = ((e.clientY - box.top) / box.height) * 2 - 1;
    h = Math.atan2(y, x);
    s = Math.min(1, Math.hypot(x, y));
    paint();
  }
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId);
    point(e);
  };
  canvas.onpointermove = e => {
    if (canvas.hasPointerCapture(e.pointerId)) point(e);
  };
  get('[data-cancel]').onclick = () => d.close();
  if (reset)
    get('[data-reset]').onclick = () => {
      d.close();
      reset();
    };
  get('form').onsubmit = e => {
    e.preventDefault();
    d.close();
    apply('#' + field.value.replace('#', '').toLowerCase());
  };
  d.onclose = () => d.remove();
  d.showModal();
}
