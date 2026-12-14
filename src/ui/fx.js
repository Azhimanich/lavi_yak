// Small "native app" touches for the PWA, adapted for the web from ideas in mobile UI libraries:
// haptic feedback, a step-by-step showcase tour, a success burst and spinner buttons.
import { h } from './dom.js';
import { load } from '../lab/store.js';

/** Short vibration on phones that support it (Android Chrome). Can be turned off in Profil. */
export function buzz(pattern = 10) {
  try {
    if (load('haptics', true) && navigator.vibrate) navigator.vibrate(pattern);
  } catch { /* not supported */ }
}

/** Show a spinner inside a button for `ms` (the action is animating on the bench meanwhile). */
export function busy(btn, ms = 1200) {
  if (!btn?.classList?.contains('btn')) return;
  btn.classList.add('busy');
  setTimeout(() => btn.classList.remove('busy'), ms);
}

const BURST = ['#7A3CC8', '#E8579B', '#2E6FB5', '#1F8F63', '#F2C24B', '#8E2A86'];
/** A check mark with a small burst of coloured drops, centred in `host`. */
export function celebrate(host, label = 'Tercatat') {
  if (!host) return;
  const parts = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
    const d = 70 + Math.random() * 50;
    return `<i style="--dx:${(Math.cos(a) * d).toFixed(0)}px;--dy:${(Math.sin(a) * d).toFixed(0)}px;--c:${BURST[i % BURST.length]};--d:${(Math.random() * 0.12).toFixed(2)}s"></i>`;
  }).join('');
  const el = h(`<div class="celebrate" aria-hidden="true"><div class="cb-core">${parts}
    <span class="cb-check"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span></div>
    <b>${label}</b></div>`);
  host.appendChild(el);
  setTimeout(() => el.remove(), 1700);
}

/**
 * Showcase tour: dims the screen, cuts a spotlight around each target and explains it.
 * steps: [{ el: Element | () => Element, title, text }]
 */
export function tour(steps, { onDone } = {}) {
  const list = steps.filter(s => {
    const el = typeof s.el === 'function' ? s.el() : s.el;
    return el && el.getClientRects().length;
  });
  if (!list.length) return;
  let i = 0;
  const ov = h(`<div class="tour" role="dialog" aria-modal="true" aria-label="Tur singkat">
    <div class="tour-spot"></div>
    <div class="tour-card"><p class="tour-n"></p><h3></h3><p class="tour-t"></p>
      <div class="tour-foot"><span class="tour-dots">${list.map(() => '<i></i>').join('')}</span>
      <button class="btn btn-sm tour-skip">Lewati</button><button class="btn btn-primary btn-sm tour-next">Lanjut</button></div></div></div>`);
  const spot = ov.querySelector('.tour-spot'), card = ov.querySelector('.tour-card');
  document.body.appendChild(ov);

  function place() {
    const s = list[i];
    const el = typeof s.el === 'function' ? s.el() : s.el;
    const r = el.getBoundingClientRect();
    const pad = 6, vw = innerWidth, vh = innerHeight;
    const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad);
    const w = Math.min(vw - 8, r.right + pad) - x, hh = Math.min(vh - 8, r.bottom + pad) - y;
    Object.assign(spot.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${hh}px` });
    const cw = card.offsetWidth, ch = card.offsetHeight;
    let top;
    if (vh - (y + hh) > ch + 24) top = y + hh + 14;
    else if (y > ch + 24) top = y - ch - 14;
    else top = vh - ch - 16;
    const left = Math.min(vw - cw - 12, Math.max(12, x + w / 2 - cw / 2));
    Object.assign(card.style, { left: `${left}px`, top: `${top}px` });
  }
  function show() {
    const s = list[i];
    card.querySelector('.tour-n').textContent = `${i + 1} dari ${list.length}`;
    card.querySelector('h3').textContent = s.title;
    card.querySelector('.tour-t').textContent = s.text;
    card.querySelector('.tour-next').textContent = i === list.length - 1 ? 'Mulai praktikum' : 'Lanjut';
    ov.querySelectorAll('.tour-dots i').forEach((d, k) => d.classList.toggle('on', k === i));
    card.classList.remove('in');
    void card.offsetWidth;
    card.classList.add('in');
    place();
  }
  function end() {
    removeEventListener('resize', place);
    document.removeEventListener('keydown', key);
    ov.classList.add('out');
    setTimeout(() => ov.remove(), 250);
    onDone?.();
  }
  const key = e => { if (e.key === 'Escape') end(); else if (e.key === 'Enter' || e.key === 'ArrowRight') next(); };
  function next() { buzz(6); if (++i >= list.length) end(); else show(); }
  ov.querySelector('.tour-next').onclick = next;
  ov.querySelector('.tour-skip').onclick = end;
  addEventListener('resize', place);
  document.addEventListener('keydown', key);
  show();
}
