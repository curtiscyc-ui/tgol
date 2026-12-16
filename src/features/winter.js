/* Decorative, original artwork. The scene is mounted only for Christmas Night. */
let scene;

export function updateWinterScene(enabled) {
  if (!enabled) {
    scene?.remove();
    scene = undefined;
    return;
  }
  if (scene) return;
  scene = document.createElement('div');
  scene.className = 'winter-scene';
  scene.setAttribute('aria-hidden', 'true');
  scene.inert = true;
  const snow = Array.from({ length: 54 }, (_, i) => {
    const duration = 16 + ((i * 19) % 23);
    const start = ((i * 617 + 133) % 1000) / 10;
    const size = i % 7 === 0 ? 3 : i % 3 === 0 ? 2 : 1.5;
    return `<i style="--x:${start}%;--sz:${size}px;--speed:${duration}s;--phase:-${(i * 13) % duration}s;--drift:${((i * 23) % 93) - 46}px;--alpha:${0.18 + (i % 5) * 0.1}"></i>`;
  }).join('');
  const bulbs = Array.from(
    { length: 26 },
    (_, i) =>
      `<i style="--bulb:${['#afe7ff', '#ffd78c', '#f59aa7', '#9be8c7'][i % 4]};--phase:-${(i % 9) / 2}s;--sag:${2 + Math.round(Math.sin(i * 0.77) ** 2 * 7)}px"></i>`,
  ).join('');
  scene.innerHTML = `<div class="winter-snow">${snow}</div><div class="winter-garland">${bulbs}</div>
    <svg class="winter-tree" viewBox="0 0 186 230" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id="winter-needles" x2="1" y2="1">
          <stop stop-color="#427c76"/><stop offset="1" stop-color="#132e3e"/>
        </linearGradient>
        <filter id="winter-star-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3"/></filter>
      </defs>
      <ellipse cx="93" cy="213" rx="81" ry="10" fill="#a9d3fa" opacity=".2"/>
      <path d="M86 176h14v31H86z" fill="#6e645a"/>
      <path d="M93 27 49 91l15-4-36 51 21-5-38 54q82 30 164 0l-38-54 21 5-36-51 15 4z"
        fill="url(#winter-needles)" stroke="#629a92" stroke-opacity=".45"/>
      <path d="M64 87q27 22 58 0M49 133q44 30 88 0M25 177q69 41 136 0"
        fill="none" stroke="#d7ebff" stroke-width="2" stroke-linecap="round" opacity=".65"/>
      <path d="m93 5 3 9 10 1-8 6 2 10-7-6-8 6 2-10-8-6 10-1z" fill="#ffd481" opacity=".8" filter="url(#winter-star-glow)"/>
      <path d="m93 5 3 9 10 1-8 6 2 10-7-6-8 6 2-10-8-6 10-1z" fill="#ffdf98"/>
      <g class="winter-ornaments">
        <circle cx="80" cy="98" r="3" fill="#ffd883"/><circle cx="110" cy="95" r="3" fill="#ffa0a5"/>
        <circle cx="70" cy="146" r="3" fill="#9fe8ff"/><circle cx="95" cy="151" r="3" fill="#ffd883"/>
        <circle cx="120" cy="145" r="3" fill="#ffaaaf"/><circle cx="53" cy="191" r="3" fill="#ffd883"/>
        <circle cx="92" cy="201" r="3" fill="#b0eeff"/><circle cx="132" cy="191" r="3" fill="#f6a5bc"/>
      </g>
    </svg>`;
  document.body.append(scene);
}
