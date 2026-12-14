// Arc dial for the buret stopcock (in the spirit of arc seek bars / radial sliders).
// Four detents along a half circle: Tutup · Tetes · Pelan · Deras. Drag or tap to choose.
const MODES = ['closed', 'drop', 'slow', 'fast'];
const LABEL = { closed: 'Tutup', drop: 'Tetes', slow: 'Pelan', fast: 'Deras' };
const CX = 60, CY = 60, R = 44;
const angleOf = i => 180 - i * 60; // degrees: 180 = left (closed) … 0 = right (fast)
const pt = (deg, r = R) => [CX + r * Math.cos((deg * Math.PI) / 180), CY - r * Math.sin((deg * Math.PI) / 180)];
const arc = (from, to) => {
  const [x1, y1] = pt(from), [x2, y2] = pt(to);
  return `M${x1.toFixed(2)},${y1.toFixed(2)} A${R},${R} 0 0 1 ${x2.toFixed(2)},${y2.toFixed(2)}`;
};

export function createDial(host, { onChange }) {
  host.innerHTML = `<svg viewBox="0 4 120 66" class="dial-svg" role="slider" tabindex="0" aria-label="Kran buret" aria-valuemin="0" aria-valuemax="3">
    <path class="d-track" d="${arc(180, 0)}"/>
    <path class="d-val" d=""/>
    ${MODES.map((m, i) => { const [x, y] = pt(angleOf(i), R); return `<circle class="d-tick" data-i="${i}" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="2.6"/>`; }).join('')}
    <circle class="d-knob" r="8.5"/>
    <text class="d-cap" x="${CX}" y="${CY - 15}" text-anchor="middle">KRAN</text>
    <text class="d-lbl" x="${CX}" y="${CY + 2}" text-anchor="middle">Tutup</text>
  </svg>`;
  const svg = host.querySelector('svg');
  const val = svg.querySelector('.d-val'), knob = svg.querySelector('.d-knob'), lbl = svg.querySelector('.d-lbl');
  let idx = 0, shown = 180, raf = 0;

  function draw(deg) {
    shown = deg;
    val.setAttribute('d', deg < 179.5 ? arc(180, deg) : '');
    const [x, y] = pt(deg);
    knob.setAttribute('cx', x.toFixed(2));
    knob.setAttribute('cy', y.toFixed(2));
  }
  function set(mode) {
    const i = Math.max(0, MODES.indexOf(mode));
    idx = i;
    host.dataset.valve = MODES[i];
    lbl.textContent = LABEL[MODES[i]];
    svg.setAttribute('aria-valuenow', i);
    svg.setAttribute('aria-valuetext', LABEL[MODES[i]]);
    svg.querySelectorAll('.d-tick').forEach(t => t.classList.toggle('on', +t.dataset.i <= i));
    cancelAnimationFrame(raf);
    const from = shown, to = angleOf(i), t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / 260), e = 1 - (1 - k) ** 3;
      draw(from + (to - from) * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  function pick(e) {
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 120, y = ((e.clientY - r.top) / r.height) * 66 + 4;
    let deg = (Math.atan2(CY - y, x - CX) * 180) / Math.PI;
    if (deg < -90) deg = 180; else if (deg < 0) deg = 0;
    const i = Math.round((180 - deg) / 60);
    if (i !== idx) onChange(MODES[i]);
  }
  let dragging = false;
  svg.addEventListener('pointerdown', e => { dragging = true; svg.setPointerCapture(e.pointerId); pick(e); });
  svg.addEventListener('pointermove', e => { if (dragging) pick(e); });
  const stop = () => { dragging = false; };
  svg.addEventListener('pointerup', stop);
  svg.addEventListener('pointercancel', stop);
  svg.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); onChange(MODES[Math.min(3, idx + 1)]); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); onChange(MODES[Math.max(0, idx - 1)]); }
  });
  draw(180);
  return { set };
}
