// 2D (SVG) view of the titration bench, in the clean style of educational sims.
// Implements the same interface as view3d.js — see controller.js.
import { FLASK_OUTER, FLASK_LIP, FLOOR, innerRadius, heightForVolume, BURET, buretLevelY } from '../flaskProfile.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 1000, H = 700;
const BENCH_Y = 640, CX = 400;
const SF = 11;                       // flask: px per cm
const FLASK_BASE = 630;              // flask sits on a tile
const TIP_Y = 475;                   // buret tip, inside the flask neck
const SB = (TIP_Y - 40) / BURET.yTop; // buret: px per cm (vertical)
const RB = 9;                        // buret drawn radius (px), exaggerated for clarity
const LENS_R = 84, LENS_PX_PER_ML = 70;
const INK = '#241B35', PURPLE = '#7A3CC8';
// The visible frame: some headroom above the buret, the bench at ~82 % of the height.
const VB0 = { x: 20, y: -110, w: 960, h: 870 };
const VALVE_ANGLE = { closed: 0, drop: 25, slow: 50, fast: 90 };

const yB = local => TIP_Y - local * SB;
const fy = y => FLASK_BASE - y * SF;
const rgbStr = ([r, g, b]) => `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.appendChild(e);
  return e;
}

function flaskPath() {
  const pts = [...FLASK_OUTER, ...FLASK_LIP];
  const right = pts.map(([r, y]) => `${CX + r * SF},${fy(y)}`);
  const left = [...pts].reverse().map(([r, y]) => `${CX - r * SF},${fy(y)}`);
  return `M${right.join(' L')} L${left.join(' L')} Z`;
}

function liquidPath(h) {
  const n = 16, right = [], left = [];
  for (let i = 0; i <= n; i++) {
    const y = FLOOR + ((h - FLOOR) * i) / n;
    right.push(`${CX + innerRadius(y) * SF},${fy(y)}`);
    left.unshift(`${CX - innerRadius(y) * SF},${fy(y)}`);
  }
  return `M${CX},${fy(FLOOR)} L${right.join(' L')} L${left.join(' L')} Z`;
}

export function createView2D(container, handlers) {
  const svg = el('svg', { viewBox: `${VB0.x} ${VB0.y} ${VB0.w} ${VB0.h}`, class: 'view2d', role: 'img', 'aria-label': 'Meja titrasi', preserveAspectRatio: 'xMidYMax meet' });
  container.appendChild(svg);

  const defs = el('defs', {}, svg);
  defs.innerHTML = `
    <linearGradient id="v2wall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a0f63"/><stop offset=".5" stop-color="#1d0833"/><stop offset="1" stop-color="#050108"/></linearGradient>
    <linearGradient id="v2bench" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b3447"/><stop offset="1" stop-color="#16121c"/></linearGradient>
    <linearGradient id="v2glass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff" stop-opacity=".55"/><stop offset=".35" stop-color="#ffffff" stop-opacity=".08"/><stop offset=".8" stop-color="#ffffff" stop-opacity=".02"/><stop offset="1" stop-color="#ffffff" stop-opacity=".35"/></linearGradient>
    <linearGradient id="v2rod" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8d979f"/><stop offset=".5" stop-color="#e4e9ec"/><stop offset="1" stop-color="#8d979f"/></linearGradient>
    <clipPath id="v2lensClip"><rect x="${-LENS_R}" y="${-LENS_R}" width="${2 * LENS_R}" height="${2 * LENS_R}" rx="18"/></clipPath>
    <radialGradient id="v2glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#8b5cf6" stop-opacity=".38"/><stop offset=".55" stop-color="#6b2fb3" stop-opacity=".12"/><stop offset="1" stop-color="#6b2fb3" stop-opacity="0"/></radialGradient>
    <radialGradient id="v2shadow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
    <linearGradient id="v2reflect" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b48cf0" stop-opacity=".18"/><stop offset="1" stop-color="#b48cf0" stop-opacity="0"/></linearGradient>
    <filter id="v2soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>`;

  // Room: squared paper wall and a sand-coloured bench with a dark edge
  el('rect', { x: -400, y: -400, width: W + 800, height: BENCH_Y + 400, fill: '#FBF8F3' }, svg);
  for (let y = BENCH_Y - 40; y > -400; y -= 40) el('line', { x1: -400, x2: W + 400, y1: y, y2: y, stroke: '#EFE7DA', 'stroke-width': 1 }, svg);
  for (let x = -400; x < W + 400; x += 40) el('line', { x1: x, x2: x, y1: -400, y2: BENCH_Y, stroke: '#EFE7DA', 'stroke-width': 1 }, svg);
  el('rect', { x: -400, y: BENCH_Y, width: W + 800, height: 400, fill: '#ECE4D6' }, svg);
  el('rect', { x: -400, y: BENCH_Y - 2, width: W + 800, height: 4, fill: INK }, svg);
  for (const [cx, rx] of [[CX, 110], [600, 26], [720, 48], [845, 42]]) {
    el('ellipse', { cx, cy: BENCH_Y + 6, rx, ry: 5, fill: '#000', opacity: 0.07 }, svg);
  }

  // Stand
  el('rect', { x: CX - 105, y: BENCH_Y - 12, width: 210, height: 12, rx: 3, fill: INK }, svg);
  el('rect', { x: CX - 78, y: 20, width: 9, height: BENCH_Y - 30, rx: 2, fill: INK }, svg);
  for (const local of [9.6, 60.5]) {
    const y = yB(local);
    el('rect', { x: CX - 82, y: y - 8, width: 17, height: 16, rx: 2, fill: INK }, svg);
    el('rect', { x: CX - 66, y: y - 4, width: 54, height: 8, rx: 2, fill: INK }, svg);
    el('rect', { x: CX - RB - 6, y: y - 9, width: 6, height: 18, rx: 2, fill: INK }, svg);
    el('rect', { x: CX + RB, y: y - 9, width: 6, height: 18, rx: 2, fill: INK }, svg);
  }
  el('rect', { x: CX - 70, y: FLASK_BASE - 1, width: 140, height: 9, rx: 2, fill: '#fff', stroke: INK, 'stroke-width': 2 }, svg);

  // Bottles (clickable)
  function bottle(x, w, hgt, { color, glass = '#dfeef5', amber = false, dropper = false, onClick, title }) {
    const g = el('g', { class: 'clickable', tabindex: 0, role: 'button' }, svg);
    el('title', {}, g).textContent = title;
    const top = BENCH_Y - hgt;
    const body = `M${x - w / 2},${BENCH_Y} L${x - w / 2},${top + hgt * 0.3} Q${x - w / 2},${top + hgt * 0.18} ${x - w * 0.2},${top + hgt * 0.12} L${x - w * 0.2},${top} L${x + w * 0.2},${top} L${x + w * 0.2},${top + hgt * 0.12} Q${x + w / 2},${top + hgt * 0.18} ${x + w / 2},${top + hgt * 0.3} L${x + w / 2},${BENCH_Y} Z`;
    const liq = el('rect', { x: x - w / 2 + 3, y: top + hgt * 0.4, width: w - 6, height: hgt * 0.6 - 2, fill: color, opacity: 0.6 }, g);
    el('path', { d: body, fill: amber ? '#8A4B12' : '#ffffff', 'fill-opacity': amber ? 0.95 : 0.55, stroke: INK, 'stroke-width': 3.5, 'stroke-linejoin': 'round' }, g);
    if (dropper) {
      el('rect', { x: x - w * 0.18, y: top - 10, width: w * 0.36, height: 12, rx: 2, fill: INK }, g);
      el('ellipse', { cx: x, cy: top - 18, rx: w * 0.15, ry: 10, fill: INK }, g);
    } else {
      el('rect', { x: x - w * 0.26, y: top - 16, width: w * 0.52, height: 18, rx: 3, fill: INK }, g);
    }
    if (!amber) el('rect', { x: x - w / 2 + 9, y: top + hgt * 0.42, width: w - 18, height: hgt * 0.34, rx: 4, fill: '#EFE7FA' }, g);
    const t1 = el('text', { x, y: top + hgt * (amber ? 0.66 : 0.56), class: amber ? 'lbl1 onAmber' : 'lbl1', 'text-anchor': 'middle' }, g);
    const t2 = el('text', { x, y: top + hgt * 0.7, class: 'lbl2', 'text-anchor': 'middle' }, g);
    const act = e => { e.preventDefault(); onClick(); };
    g.addEventListener('click', act);
    g.addEventListener('keydown', e => (e.key === 'Enter' || e.key === ' ') && act(e));
    return { g, liq, t1, t2 };
  }
  const bTitrant = bottle(720, 86, 150, { color: '#e8f2f7', onClick: handlers.fill, title: 'Botol titran — klik untuk mengisi buret' });
  const bSample = bottle(845, 74, 120, { color: '#e8f2f7', onClick: handlers.sample, title: 'Botol sampel — klik untuk memipet sampel ke erlenmeyer' });
  const bInd = bottle(600, 40, 70, { color: '#c0392b', amber: true, dropper: true, onClick: handlers.indicator, title: 'Indikator — klik untuk meneteskan 3 tetes' });

  // Flask (clickable → swirl)
  const flaskG = el('g', { class: 'clickable', role: 'button', tabindex: 0 }, svg);
  el('title', {}, flaskG).textContent = 'Erlenmeyer — klik untuk menggoyang';
  const flaskInner = el('g', {}, flaskG);
  const flaskLiq = el('path', { d: '', fill: '#dfeefa', opacity: 0 }, flaskInner);
  el('path', { d: flaskPath(), fill: 'url(#v2glass)', stroke: INK, 'stroke-width': 3.5, 'stroke-linejoin': 'round' }, flaskInner);
  el('path', { d: `M${CX - 3.2 * SF},${fy(3)} L${CX - 1.5 * SF},${fy(9.2)}`, stroke: '#ffffff', 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0.7 }, flaskInner);
  for (const [v, y] of [[50, heightForVolume(50)], [100, heightForVolume(100)], [150, heightForVolume(150)]]) {
    const r = innerRadius(y) * SF;
    el('line', { x1: CX - r * 0.25, x2: CX + r * 0.25, y1: fy(y), y2: fy(y), stroke: '#9c94ab', 'stroke-width': 1 }, flaskInner);
    el('text', { x: CX + r * 0.3, y: fy(y) + 3, class: 'tiny' }, flaskInner).textContent = v;
  }
  flaskG.addEventListener('click', handlers.swirl);
  flaskG.addEventListener('keydown', e => (e.key === 'Enter' || e.key === ' ') && handlers.swirl());

  // Falling drops and stream
  const dropLayer = el('g', {}, svg);
  const stream = el('rect', { x: CX - 1.6, width: 3.2, y: TIP_Y, height: 0, fill: '#dfeefa', opacity: 0.9, rx: 1.5 }, svg);

  // Buret
  const buretG = el('g', {}, svg);
  const buretLiq = el('g', {}, buretG);
  const colLiq = el('rect', { x: CX - RB + 1.5, width: 2 * RB - 3, y: 0, height: 0, fill: '#dfeefa' }, buretLiq);
  const stemLiq = el('path', { d: `M${CX - 3},${yB(BURET.yTube)} L${CX - 3},${yB(4)} L${CX - 1},${yB(0.3)} L${CX + 1},${yB(0.3)} L${CX + 3},${yB(4)} L${CX + 3},${yB(BURET.yTube)} Z`, fill: '#dfeefa' }, buretLiq);
  const menisc = el('path', { d: '', fill: 'none', stroke: '#24343d', 'stroke-width': 1.4 }, buretLiq);
  const tubeG = el('g', { class: 'clickable' }, buretG);
  el('title', {}, tubeG).textContent = 'Buret — klik untuk memperbesar skala';
  el('path', {
    d: `M${CX - RB},${yB(BURET.yTop)} L${CX - RB},${yB(BURET.yTube)} L${CX - 4},${yB(BURET.yTube - 1)} L${CX - 4},${yB(4)} L${CX - 1.5},${yB(0)} L${CX + 1.5},${yB(0)} L${CX + 4},${yB(4)} L${CX + 4},${yB(BURET.yTube - 1)} L${CX + RB},${yB(BURET.yTube)} L${CX + RB},${yB(BURET.yTop)}`,
    fill: '#ffffff', 'fill-opacity': 0.6, stroke: INK, 'stroke-width': 3, 'stroke-linejoin': 'round',
  }, tubeG);
  for (let v = 0; v <= 50; v++) {
    const y = yB(buretLevelY(v));
    const major = v % 5 === 0;
    el('line', { x1: CX - RB, x2: CX - RB + (major ? 10 : 5), y1: y, y2: y, stroke: INK, 'stroke-width': major ? 1.6 : 0.9 }, tubeG);
    if (major && v % 10 === 0) el('text', { x: CX + RB + 7, y: y + 4, class: 'scale' }, tubeG).textContent = v;
  }
  tubeG.addEventListener('click', () => handlers.focus('buret'));

  // Stopcock (clickable → open/close)
  const valveY = yB(5.5);
  el('rect', { x: CX - 8, y: valveY - 7, width: 16, height: 14, rx: 4, fill: '#fff', stroke: INK, 'stroke-width': 2.5 }, buretG);
  const valveG = el('g', { class: 'clickable', role: 'button', tabindex: 0 }, buretG);
  el('title', {}, valveG).textContent = 'Keran buret — klik untuk membuka/menutup';
  const handle = el('g', { transform: `translate(${CX},${valveY}) rotate(0)` }, valveG);
  el('rect', { x: -24, y: -5, width: 48, height: 10, rx: 5, fill: PURPLE }, handle);
  el('circle', { r: 6.5, fill: INK }, handle);
  el('rect', { x: -30, y: -14, width: 60, height: 28, fill: 'transparent' }, valveG); // bigger hit area
  valveG.addEventListener('click', handlers.valve);
  valveG.addEventListener('keydown', e => (e.key === 'Enter' || e.key === ' ') && handlers.valve());

  // Magnifier lens following the meniscus
  const lensG = el('g', { class: 'lens' }, svg);
  const lensLine = el('line', { stroke: PURPLE, 'stroke-width': 2, 'stroke-dasharray': '5 4' }, lensG);
  const lensRing = el('circle', { r: 0, fill: 'none' }, lensG);
  const lensBody = el('g', {}, lensG);
  el('rect', { x: -LENS_R - 12, y: -LENS_R - 40, width: 2 * LENS_R + 24, height: 2 * LENS_R + 52, rx: 24, fill: '#fff', stroke: '#E2D6F3', 'stroke-width': 2 }, lensBody);
  el('text', { x: -LENS_R + 2, y: -LENS_R - 14, class: 'lensTag' }, lensBody).textContent = 'BACA SKALA';
  const lensContent = el('g', { 'clip-path': 'url(#v2lensClip)' }, lensBody);
  el('rect', { x: -LENS_R, y: -LENS_R, width: 2 * LENS_R, height: 2 * LENS_R, rx: 18, fill: 'none', stroke: '#E2D6F3', 'stroke-width': 1.5 }, lensBody);

  let state = {
    reading: null, titrant: { rgb: [0.88, 0.94, 0.98], opacity: 0.35 },
    volume: 0, look: { rgb: [0.9, 0.95, 1], opacity: 0.3 },
    valve: 'closed', valveAngle: 0, swirl: false, swirlT: 0, stream: false,
  };
  const drops = [];
  let vb = { ...VB0 }, vbTarget = { ...vb }, focusTarget = 'all';

  function drawLens() {
    const has = state.reading != null;
    lensG.style.display = has ? '' : 'none';
    if (!has) return;
    const levelPx = yB(buretLevelY(Math.min(state.reading, 50)));
    const ly = Math.min(Math.max(levelPx, 150), 380);
    const lx = CX + 190;
    lensBody.setAttribute('transform', `translate(${lx},${ly})`);
    lensRing.setAttribute('cx', CX); lensRing.setAttribute('cy', levelPx);
    lensLine.setAttribute('x1', CX + RB + 2); lensLine.setAttribute('y1', levelPx);
    lensLine.setAttribute('x2', lx - LENS_R - 12); lensLine.setAttribute('y2', ly);

    // Zoomed tube: y = (v − reading) × px/mL, centred on the meniscus.
    const r = state.reading, wall = 46;
    const c = state.titrant.rgb;
    let s = `<rect x="${-LENS_R}" y="${-LENS_R}" width="${2 * LENS_R}" height="${2 * LENS_R}" fill="#FBF8F3"/><rect x="${-wall}" y="${-LENS_R}" width="${2 * wall}" height="${2 * LENS_R}" fill="#fff"/>`;
    s += `<rect x="${-wall}" y="0" width="${2 * wall}" height="${LENS_R}" fill="${rgbStr(c)}" fill-opacity="${Math.max(0.35, state.titrant.opacity)}"/>`;
    // concave meniscus: bottom at y = 0 (the reading line)
    s += `<path d="M${-wall},-9 Q0,9 ${wall},-9 L${wall},0 L${-wall},0 Z" fill="${rgbStr(c)}" fill-opacity="${Math.max(0.35, state.titrant.opacity)}"/>`;
    s += `<path d="M${-wall},-9 Q0,9 ${wall},-9" fill="none" stroke="#1b2a33" stroke-width="2.6"/>`;
    const vMin = Math.max(0, Math.floor((r - 1.5) * 10)), vMax = Math.min(500, Math.ceil((r + 1.5) * 10));
    for (let i = vMin; i <= vMax; i++) {
      const y = (i / 10 - r) * LENS_PX_PER_ML;
      const len = i % 10 === 0 ? 2 * wall - 6 : i % 5 === 0 ? 40 : 24;
      s += `<line x1="${-wall}" x2="${-wall + len}" y1="${y}" y2="${y}" stroke="#10181d" stroke-width="${i % 10 === 0 ? 2 : 1.3}"/>`;
      if (i % 10 === 0) s += `<text x="${wall + 6}" y="${y + 6}" class="lensNum">${i / 10}</text>`;
    }
    s += `<line x1="${-wall}" x2="${-wall}" y1="${-LENS_R}" y2="${LENS_R}" stroke="${INK}" stroke-width="3.5"/>`;
    s += `<line x1="${wall}" x2="${wall}" y1="${-LENS_R}" y2="${LENS_R}" stroke="${INK}" stroke-width="3.5"/>`;
    s += `<line x1="${-LENS_R}" x2="${LENS_R}" y1="0.5" y2="0.5" stroke="${PURPLE}" stroke-width="1.2" stroke-dasharray="3 4" opacity=".8"/>`;
    lensContent.innerHTML = s;
  }

  function drawBuret() {
    const has = state.reading != null;
    buretLiq.style.display = has ? '' : 'none';
    if (has) {
      const lvl = yB(buretLevelY(state.reading));
      const bottom = yB(BURET.yTube);
      colLiq.setAttribute('y', lvl);
      colLiq.setAttribute('height', Math.max(0, bottom - lvl));
      const fill = rgbStr(state.titrant.rgb), op = Math.max(0.35, state.titrant.opacity);
      for (const n of [colLiq, stemLiq]) { n.setAttribute('fill', fill); n.setAttribute('fill-opacity', op); }
      menisc.setAttribute('d', `M${CX - RB + 1.5},${lvl - 2.5} Q${CX},${lvl + 2.5} ${CX + RB - 1.5},${lvl - 2.5}`);
    }
    drawLens();
  }

  function surfaceY() { return fy(heightForVolume(state.volume)); }

  function drawFlask() {
    if (state.volume <= 0.01) { flaskLiq.setAttribute('opacity', 0); return; }
    flaskLiq.setAttribute('d', liquidPath(heightForVolume(state.volume)));
    flaskLiq.setAttribute('fill', rgbStr(state.look.rgb));
    flaskLiq.setAttribute('opacity', Math.min(0.95, state.look.opacity + 0.15));
  }

  const api = {
    kind: '2d',
    setTitrant(look) { state.titrant = look; drawBuret(); stream.setAttribute('fill', rgbStr(look.rgb)); },
    setLabels({ titrant, sample, indicator, titrantColor, indicatorColor }) {
      [bTitrant.t1.textContent, bTitrant.t2.textContent] = titrant;
      [bSample.t1.textContent, bSample.t2.textContent] = sample;
      bTitrant.liq.setAttribute('fill', rgbStr(titrantColor || [0.9, 0.95, 1]));
      bInd.g.style.display = indicator ? '' : 'none';
      if (indicator) {
        [bInd.t1.textContent, bInd.t2.textContent] = [indicator, ''];
        bInd.liq.setAttribute('fill', rgbStr(indicatorColor || [0.75, 0.2, 0.2]));
      }
    },
    setBuret(reading) { state.reading = reading; drawBuret(); },
    setValve(mode) { state.valve = mode; },
    setFlask(volume, look) { state.volume = volume; state.look = look; drawFlask(); },
    setStream(on) { state.stream = on; },
    setSwirl(on) { state.swirl = on; },
    emitDrop(onLand) {
      const c = el('ellipse', { cx: CX, cy: TIP_Y + 3, rx: 3, ry: 4, fill: rgbStr(state.titrant.rgb), 'fill-opacity': Math.max(0.5, state.titrant.opacity), stroke: INK, 'stroke-width': 0.8 }, dropLayer);
      drops.push({ c, y: TIP_Y + 3, v: 0, onLand });
    },
    focus(target) {
      focusTarget = target;
      if (target === 'buret' && state.reading != null) {
        const ly = Math.min(Math.max(yB(buretLevelY(state.reading)), 150), 380);
        vbTarget = { x: CX - 90, y: ly - 160, w: 440, h: 320 };
      } else if (target === 'flask') vbTarget = { x: CX - 170, y: 400, w: 340, h: 250 };
      else {
        // On narrow screens (phones) frame the buret and flask so they fill the height.
        const r = container.clientWidth / Math.max(1, container.clientHeight);
        vbTarget = r < 1.2 ? { x: 210, y: -40, w: 600, h: 800 } : { ...VB0 };
      }
    },
    frame(dt) {
      // valve handle
      const targetAngle = VALVE_ANGLE[state.valve];
      state.valveAngle += (targetAngle - state.valveAngle) * Math.min(1, dt * 14);
      handle.setAttribute('transform', `translate(${CX},${valveY}) rotate(${state.valveAngle})`);
      // drops
      const sy = surfaceY();
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.v += 900 * dt; d.y += d.v * dt;
        if (d.y >= sy) { d.c.remove(); drops.splice(i, 1); d.onLand(); }
        else d.c.setAttribute('cy', d.y);
      }
      // stream
      stream.setAttribute('height', state.stream ? Math.max(0, sy - TIP_Y) : 0);
      // swirl: small circular rocking about the flask base
      state.swirlT += dt;
      const amp = state.swirl ? 4 : 0;
      const ang = amp * Math.sin(state.swirlT * 11);
      flaskInner.setAttribute('transform', `rotate(${ang.toFixed(2)} ${CX} ${FLASK_BASE})`);
      // camera (viewBox) easing
      const k = Math.min(1, dt * 6);
      if ((focusTarget === 'buret' && state.reading != null) || focusTarget === 'all') api.focus(focusTarget);
      for (const key of ['x', 'y', 'w', 'h']) vb[key] += (vbTarget[key] - vb[key]) * k;
      svg.setAttribute('viewBox', `${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${vb.h.toFixed(1)}`);
    },
    flushDrops() { for (const d of drops.splice(0)) { d.c.remove(); d.onLand(); } },
    dispose() { svg.remove(); },
  };
  return api;
}
