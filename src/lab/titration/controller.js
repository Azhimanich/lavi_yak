// Titration experiment: state, simulation loop and side panel.
// The bench itself is drawn by a view (2D SVG or 3D Three.js) with this interface:
//   setTitrant(look) setLabels({...}) setBuret(reading|null) setValve(mode) setFlask(volume, look)
//   setStream(on) setSwirl(on) emitDrop(onLand) focus('all'|'buret'|'flask') frame(dt) flushDrops() dispose()
import { SYSTEMS, INDICATORS, equivalenceVolume, indicatorEndpoint, theoreticalCurve, liquidLook } from '../../chem/titration.js';
import { LEVELS } from '../../levels.js';
import { Chart } from '../../ui/chart.js';
import { h, $, $$, fmt, parseNum, esc, toast, modal } from '../../ui/dom.js';
import { createView2D } from './view2d.js';
import { icon } from '../../ui/icons.js';
import { load, save, download } from '../store.js';
import { createDial } from '../../ui/dial.js';
import { buzz, busy, celebrate, tour } from '../../ui/fx.js';

const TITLES = {
  'asam-basa': ['Titrasi Asam-Basa', 'Asam-Basa'],
  redoks: ['Permanganometri', 'Permanganometri'],
  kompleksometri: ['Kompleksometri', 'Kompleksometri'],
};
const DROP_ML = 0.05;
const FLOWS = {
  closed: { label: 'Tutup' },
  drop: { label: 'Tetes', interval: 0.8 },
  slow: { label: 'Pelan', interval: 0.2 },
  fast: { label: 'Deras', rate: 0.9 }, // mL/s, continuous stream
};
const READ_TOL = 0.02; // mL: acceptable buret reading error
const round2 = v => Math.round(v * 100) / 100;
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const sd = a => (a.length < 2 ? NaN : Math.sqrt(a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1)));

export function mountTitration(root, { level, systemId, viewMode = '2d', onExit, onViewModeChange }) {
  const sys = SYSTEMS[systemId];
  const L = LEVELS[level];
  const storeKey = `titrasi:${level}:${systemId}`;

  root.innerHTML = layout(sys, L, TITLES[systemId] || [sys.title, sys.title]);
  const vp = $('.viewport', root);
  const charts = [new Chart($('#chart', root)), new Chart($('#chartMini', root))];
  let lastNext = null, hintKey = '', wasNear = false;
  const dial = createDial($('#valveDial', root), { onChange: m => { setFlow(m); dial.set(S.flow); } });

  /* ---------------- state ---------------- */
  const saved = load(storeKey, null);
  const S = {
    an: null, C: 0, tit: null, indId: null,
    buret: { filled: false, reading: 0, display: null, anim: null },
    sample: null, trials: [],
    flow: 'closed', dropTimer: 0, inflight: 0,
    meterOn: L.meterDefault, theoryOn: false,
    flash: 0, swirl: 0, holdSwirl: false,
    cache: null, hudT: 0, chartDirty: true,
  };
  let view = null, disposed = false;

  function newSession(anId, keep) {
    S.an = sys.analytes.find(a => a.id === anId) || sys.analytes[0];
    S.tit = sys.titrant(S.an);
    const [lo, hi] = S.an.range;
    S.C = keep?.C ?? Math.round((lo + Math.random() * (hi - lo)) * (lo < 0.01 ? 1e6 : 1e4)) / (lo < 0.01 ? 1e6 : 1e4);
    S.indId = keep?.indId ?? S.an.def;
    S.trials = keep?.trials ?? [];
    S.sample = null;
    S.buret = { filled: false, reading: 0, display: null, anim: null };
    S.flow = 'closed';
    S.inflight = 0;
    persist();
  }
  function persist() {
    const st = steps(), cur = st.findIndex(x => !x.done);
    save(storeKey, { anId: S.an.id, C: S.C, indId: S.indId, trials: S.trials, step: cur < 0 ? st.length : cur, steps: st.length, updated: Date.now() });
  }

  newSession(saved?.anId ?? sys.analytes[0].id, saved);

  /* ---------------- chemistry helpers ---------------- */
  const ctx = (Vb = S.sample?.Vb ?? 0) => ({ C: S.C, Va: S.an.Va, Cb: S.tit.conc, Vb });
  const indOn = () => (sys.needsIndicator ? (S.sample?.indicator ? S.indId : null) : null);

  function recompute() {
    const s = S.sample;
    if (!s) { S.cache = null; return; }
    const sig = sys.signalAt(S.an, ctx());
    const T = sys.colorAt(S.an, ctx(), sig, indOn());
    S.cache = { sig, T };
  }
  function localT() {
    // colour of the titrant-rich zone where a drop lands
    const Veq = equivalenceVolume(sys, S.an, S.C, S.tit.conc);
    const c = ctx(S.sample.Vb + Veq + 10);
    return sys.colorAt(S.an, c, sys.signalAt(S.an, c), indOn());
  }

  /* ---------------- view ---------------- */
  const handlers = {
    fill: () => fillBuret(),
    sample: () => pipetSample(),
    indicator: () => addIndicator(),
    valve: () => setFlow(S.flow === 'closed' ? 'drop' : 'closed'),
    swirl: () => { S.swirl = Math.max(S.swirl, 1.6); },
    focus: t => setFocus(t),
  };

  async function createView(mode) {
    if (view) { view.flushDrops(); view.dispose(); view = null; }
    vp.innerHTML = '';
    vp.classList.toggle('is3d', mode === '3d');
    if (mode === '3d') {
      vp.innerHTML = '<div class="loading">Memuat tampilan 3D…</div>';
      try {
        const { createView3D } = await import('./view3d.js');
        if (disposed) return;
        vp.innerHTML = '';
        view = createView3D(vp, handlers);
      } catch (e) {
        console.error(e);
        toast('Tampilan 3D tidak dapat dimuat di perangkat ini. Kembali ke 2D.', 'warn');
        return createView('2d');
      }
    } else {
      view = createView2D(vp, handlers);
    }
    $$('[data-mode]', root).forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    pushAll();
  }

  function pushAll() {
    if (!view) return;
    const titLook = { rgb: S.tit.T.map((c, i) => c * [0.9, 0.95, 1][i]), opacity: S.tit.opacity ?? 0.32 };
    view.setTitrant(titLook);
    const ind = sys.needsIndicator ? INDICATORS[S.indId] : null;
    view.setLabels({
      titrant: [`${S.tit.formula}`, `${fmt(S.tit.conc, 4)} M`],
      titrantColor: titLook.rgb,
      sample: ['Sampel', `${S.an.formula} · ? M`],
      indicator: ind ? (sys.indicatorLabel ? 'Buffer+EBT' : ind.name.match(/\((.+)\)/)?.[1] || ind.name) : null,
      indicatorColor: ind ? ind.acidT.map((c, i) => Math.min(c, ind.baseT[i]) * 0.9) : null,
    });
    view.setBuret(S.buret.filled ? (S.buret.display ?? S.buret.reading) : null);
    view.setValve(S.flow);
    updateFlask();
  }

  function updateFlask() {
    if (!view) return;
    if (!S.sample) { view.setFlask(0, liquidLook([1, 1, 1])); return; }
    const T = S.cache?.T ?? [1, 1, 1];
    const LT = S.sample.localT ?? T;
    const f = Math.min(1, S.flash);
    const mixed = T.map((c, i) => Math.pow(c, 1 - f) * Math.pow(LT[i], f));
    view.setFlask(S.sample.volume ?? S.an.Va + S.sample.Vb, liquidLook(mixed));
  }

  function setFocus(t) {
    view?.focus(t);
    $$('[data-cam]', root).forEach(b => b.classList.toggle('on', b.dataset.cam === t));
  }

  /* ---------------- actions ---------------- */
  const midTrial = () => S.sample && !S.sample.ended && S.sample.start != null;

  function fillBuret() {
    if (midTrial()) return toast('Buret tidak boleh diisi ulang di tengah titrasi. Selesaikan dan catat volume akhir dulu.', 'warn');
    if (S.flow !== 'closed') setFlow('closed');
    const target = L.randomStart ? round2(Math.random() * 0.6) : 0;
    const from = S.buret.filled ? S.buret.reading : 52;
    S.buret.filled = true;
    S.buret.reading = target;
    S.buret.anim = { from, to: target, t: 0, dur: 1.3 };
    toast(`Buret diisi ${S.tit.formula} ${fmt(S.tit.conc, 4)} M${L.randomStart ? ' — permukaan cairan sedikit di bawah angka 0' : ' sampai tanda 0,00 mL'}.`);
    if (S.sample && S.sample.start == null && L.autoRead) S.sample.start = S.sample.startTrue = target;
    refreshPanel();
  }

  function pipetSample() {
    if (S.sample && !S.sample.ended && S.sample.Vb > 0) {
      modal({
        title: 'Buang sampel ini?',
        body: '<p>Titrasi pada erlenmeyer ini belum dicatat. Jika diganti, data titrasi ini hilang.</p>',
        actions: [{ label: 'Batal' }, { label: 'Buang & pipet baru', primary: true, onClick: () => { S.sample = null; pipetSample(); } }],
      });
      return;
    }
    if (S.flow !== 'closed') setFlow('closed');
    S.sample = {
      Vb: 0, indicator: !sys.needsIndicator, start: null, startTrue: null, ended: false,
      curve: [], volume: 0, filling: { t: 0, dur: 1.1 }, localT: null,
    };
    S.flash = 0;
    if (S.buret.filled && L.autoRead) S.sample.start = S.sample.startTrue = S.buret.reading;
    recompute();
    S.sample.curve.push([0, S.cache.sig]);
    S.sample.localT = localT();
    S.chartDirty = true;
    toast(`${fmt(S.an.Va, 2)} mL sampel dipipet ke erlenmeyer bersih.`);
    refreshPanel();
  }

  function addIndicator() {
    if (!sys.needsIndicator) return toast('Permanganometri tidak memerlukan indikator: KMnO₄ adalah autoindikator.');
    if (!S.sample) return toast('Pipet sampel ke erlenmeyer terlebih dahulu.', 'warn');
    if (S.sample.indicator) return toast('Indikator sudah ditambahkan.');
    S.sample.indicator = true;
    recompute();
    S.sample.localT = localT();
    updateFlask();
    toast(`${sys.indicatorLabel || INDICATORS[S.indId].name} ditambahkan (3 tetes).`);
    refreshPanel();
  }

  function setFlow(mode) {
    if (mode !== 'closed') {
      if (!S.buret.filled) return toast('Buret masih kosong. Klik botol titran untuk mengisi buret.', 'warn');
      if (!S.sample) return toast('Belum ada sampel di erlenmeyer.', 'warn');
      if (S.sample.ended) return toast('Titrasi ini sudah dicatat. Pipet sampel baru untuk ulangan berikutnya.', 'warn');
      if (S.sample.filling) return toast('Tunggu, sampel sedang dipipet ke erlenmeyer.', 'info', 2000);
      if (S.sample.start == null) {
        if (L.autoRead) S.sample.start = S.sample.startTrue = S.buret.reading;
        else { toast('Catat dulu volume awal buret sebelum membuka keran.', 'warn'); return askReading('start'); }
      }
      if (sys.needsIndicator && !S.sample.indicator && !S.warnedNoInd) {
        S.warnedNoInd = true;
        toast('Indikator belum ditambahkan. Tanpa indikator, titik akhir tidak terlihat.', 'warn');
      }
    }
    S.flow = mode;
    S.dropTimer = mode === 'closed' ? 0 : FLOWS[mode].interval ?? 0;
    view?.setValve(mode);
    view?.setStream(mode === 'fast');
    dial.set(mode);
    buzz(mode === 'closed' ? 12 : 6);
    $$('.dk[data-flow]', root).forEach(b => {
      b.classList.toggle('on', b.dataset.flow === mode && mode !== 'closed');
      b.setAttribute('aria-pressed', String(b.dataset.flow === mode));
    });
    refreshPanel();
  }

  function canDispense(v) {
    if (S.buret.reading + v > 50 + 1e-9) {
      setFlow('closed');
      toast('Titran di buret hampir habis. Catat volume akhir, lalu isi ulang buret.', 'warn');
      return false;
    }
    return true;
  }

  function releaseDrop(vol = DROP_ML) {
    if (!canDispense(vol)) return;
    S.buret.reading += vol;
    S.inflight += vol;
    view.emitDrop(() => { S.inflight -= vol; addTitrant(vol, 0.45); if (S.flow === 'closed' || S.flow === 'drop') buzz(5); });
  }

  function halfDrop() {
    if (S.flow !== 'closed') setFlow('closed');
    if (!S.sample || S.sample.ended || S.sample.start == null || !S.buret.filled) return setFlow('drop');
    if (!canDispense(DROP_ML / 2)) return;
    S.buret.reading += DROP_ML / 2;
    addTitrant(DROP_ML / 2, 0.3);
    S.swirl = Math.max(S.swirl, 0.8);
    toast('½ tetes disentuhkan ke dinding labu dan dibilas akuades.', 'info', 2200);
  }

  function singleDrop() {
    if (S.flow !== 'closed') setFlow('closed');
    if (!S.sample || S.sample.ended || !S.buret.filled) return setFlow('drop'); // shows the right warning
    if (S.sample.start == null) {
      if (L.autoRead) S.sample.start = S.sample.startTrue = S.buret.reading;
      else return setFlow('drop');
    }
    releaseDrop();
  }

  function addTitrant(v, flashAdd) {
    const s = S.sample;
    if (!s) return;
    const first = s.Vb === 0;
    s.Vb += v;
    S.flash = Math.min(1, S.flash + flashAdd);
    recompute();
    const last = s.curve[s.curve.length - 1];
    if (!last || s.Vb - last[0] >= 0.045) s.curve.push([s.Vb, S.cache.sig]);
    S.chartDirty = true;
    if (first) refreshPanel();
  }

  /* ---------------- buret reading ---------------- */
  function askReading(kind) {
    const s = S.sample;
    if (!s) return toast('Belum ada sampel.', 'warn');
    if (!S.buret.filled) return toast('Buret masih kosong.', 'warn');
    if (kind === 'end') {
      if (s.start == null) return toast('Volume awal belum dicatat.', 'warn');
      if (s.Vb + S.inflight <= 0) return toast('Belum ada titran yang ditambahkan.', 'warn');
      if (S.flow !== 'closed') setFlow('closed');
      view?.flushDrops();
    }
    const trueR = round2(S.buret.reading);
    const commit = value => {
      const diff = Math.abs(value - S.buret.reading);
      if (!L.autoRead && diff > READ_TOL + 1e-9) {
        toast(`Pembacaan ${fmt(value)} mL kurang tepat. Skala sebenarnya ${fmt(trueR)} mL. Baca bagian bawah meniskus dengan mata sejajar.`, 'warn', 7000);
      }
      if (kind === 'start') { s.start = value; s.startTrue = S.buret.reading; }
      else recordTrial(value);
      refreshPanel();
    };
    if (L.autoRead) return commit(trueR);

    setFocus('buret');
    const body = h(`<div>
      <p>Perhatikan kotak <b>Baca skala</b> di samping buret. Baca <b>bagian bawah meniskus</b> dengan mata sejajar,
      sampai 2 angka di belakang koma (ketelitian ±0,01 mL).</p>
      ${systemId === 'redoks' ? '<p class="muted">Pada praktikum nyata, larutan KMnO₄ yang pekat dibaca pada bagian atas meniskus. Di simulasi ini, pembacaan memakai bagian bawah.</p>' : ''}
      <label class="field"><span>Volume ${kind === 'start' ? 'awal' : 'akhir'} buret (mL)</span>
      <input type="text" inputmode="decimal" placeholder="contoh: 0,35" autocomplete="off"></label></div>`);
    const input = $('input', body);
    const m = modal({
      title: kind === 'start' ? 'Catat volume awal buret' : 'Catat volume akhir buret',
      body,
      actions: [
        { label: 'Batal' },
        {
          label: 'Simpan', primary: true, onClick: () => {
            const v = parseNum(input.value);
            if (!Number.isFinite(v) || v < 0 || v > 50) { input.classList.add('bad'); input.focus(); return false; }
            commit(round2(v));
          },
        },
      ],
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') $('.btn-primary', m.el).click(); });
  }

  function recordTrial(end) {
    const s = S.sample;
    const dV = round2(end - s.start);
    const ratio = sys.ratio(S.an);
    const ep = indicatorEndpoint(sys, S.an, sys.needsIndicator ? S.indId : null, S.C, S.tit.conc);
    const trial = {
      no: S.trials.length + 1,
      start: s.start, end, dV,
      C: (ratio * S.tit.conc * dV) / S.an.Va,
      VbTrue: s.Vb, Vend: ep.V, Veq: ep.Veq, indErr: ep.errPct,
      indId: sys.needsIndicator ? S.indId : null, indicatorAdded: s.indicator,
      userC: null, userOk: null,
    };
    S.trials.push(trial);
    s.ended = true;
    persist();
    S.chartDirty = true;
    buzz([18, 50, 18]);
    celebrate($('.stage', root), `Ulangan ${trial.no} tercatat`);
    if (L.immediateFeedback) toast(trialFeedback(trial, true), feedbackType(trial), 9000);
    else toast(`Ulangan ${trial.no} dicatat: V titran = ${fmt(dV)} mL.`, 'ok');
  }

  function trialFeedback(t, withCalc) {
    const notes = [];
    if (withCalc) notes.push(`V titran = ${fmt(t.dV)} mL → C = ${fmt(t.C, 4)} M.`);
    if (sys.needsIndicator && !t.indicatorAdded) notes.push('Indikator lupa ditambahkan, jadi titik akhir tidak dapat diamati.');
    const over = t.VbTrue - t.Vend;
    if (over > 0.15) notes.push(`Titrasi <b>kelewatan</b> sekitar ${fmt(over)} mL: warna terlalu pekat. Mendekati titik akhir, tambahkan titran tetes demi tetes.`);
    else if (over < -0.1) notes.push(`Titrasi <b>dihentikan terlalu cepat</b> (kurang ±${fmt(-over)} mL). Pastikan warna bertahan ±30 detik setelah digoyang.`);
    else notes.push('Titik akhir <b>tepat</b>.');
    if (t.indId && Math.abs(t.indErr) > 1) notes.push(`Catatan: indikator ${INDICATORS[t.indId].name} kurang sesuai untuk titrasi ini (galat indikator ${fmt(t.indErr, 1)}%).`);
    return notes.join(' ');
  }
  const feedbackType = t => (Math.abs(t.VbTrue - t.Vend) <= 0.15 && (!t.indId || Math.abs(t.indErr) <= 1) ? 'ok' : 'warn');

  /* ---------------- panel ---------------- */
  function steps() {
    const s = S.sample;
    const n = S.trials.length;
    const target = level === 'smk' ? 2 : 3;
    const live = !!s && !s.ended;
    const ind = sys.needsIndicator ? (sys.indicatorLabel || 'indikator ' + INDICATORS[S.indId].name.replace(/ \(.+\)/, '')) : null;
    return [
      { done: S.buret.filled, text: `Isi buret dengan ${S.tit.formula} ${fmt(S.tit.conc, 4)} M`,
        desc: 'Klik botol titran atau tombol Isi buret. Buret terisi sampai dekat angka 0.', act: ['fill', 'Isi buret'] },
      { done: live, text: `Pipet ${fmt(S.an.Va, 2)} mL sampel ke erlenmeyer`,
        desc: 'Sampel diambil dengan pipet volume dari botol sampel.', act: ['sample', 'Pipet sampel'] },
      ind
        ? { done: live && s.indicator, text: `Tambahkan 3 tetes ${ind}`, desc: 'Indikator memberi tanda warna saat titik akhir tercapai.', act: ['indicator', 'Teteskan indikator'] }
        : { done: live, text: 'Tanpa indikator: KMnO₄ autoindikator', desc: 'Kelebihan 1 tetes KMnO₄ sudah memberi warna merah muda.' },
      { done: live && s.start != null,
        text: live && s.start != null ? `Catat volume awal buret: ${fmt(s.start)} mL` : 'Catat volume awal buret',
        desc: L.autoRead ? 'Dicatat otomatis saat titrasi dimulai.' : 'Baca bagian bawah meniskus lewat kotak Baca skala, 2 angka di belakang koma.',
        act: L.autoRead ? null : ['start', 'Baca buret'] },
      { done: live && s.Vb > 0, text: 'Titrasi sampai titik akhir',
        desc: 'Buka kran, goyang labu terus. Perlambat saat warna mulai sulit hilang. ' + sys.endpointHint(S.an, sys.needsIndicator ? S.indId : null),
        act: S.flow === 'closed' && !(s?.Vb > 0) ? ['flow:slow', 'Buka kran pelan'] : ['drop1', 'Teteskan 1 tetes'] },
      { done: !!s && s.ended, text: 'Catat volume akhir buret', desc: 'Tutup kran saat warna bertahan, lalu catat volume akhir.', act: ['end', 'Catat volume akhir'] },
      { done: n >= target, text: `Ulangi sampai ${level === 'smk' ? 'duplo' : 'triplo'} (${n}/${target})`,
        desc: 'Pipet sampel baru dan ulangi titrasi. Hasil ulangan harus saling dekat.', act: ['again', 'Pipet sampel baru'] },
    ];
  }

  const actAttr = act => (act[0].startsWith('flow:') ? `data-flow="${act[0].slice(5)}"` : `data-act="${act[0]}"`);
  const NEXT_DOCK = ['fill', 'sample', 'indicator', 'start', null, 'end', 'again'];

  function refreshPanel() {
    const st = steps();
    let cur = st.findIndex(x => !x.done);
    // once a trial is recorded, the next thing to do is a new sample (unless the series is complete)
    if (S.sample?.ended && cur >= 0 && cur < 5) cur = 6;
    const total = st.length, shown = cur < 0 ? total : cur + 1;
    $('#steps', root).innerHTML = st.map((x, i) => {
      const state = x.done && i !== cur ? 'done' : i === cur ? 'cur' : '';
      return `<li class="${state}"><span class="chk">${state === 'done' ? icon('check', 14) : i + 1}</span>
        <div class="txt"><b>${x.text}</b>${i === cur ? `<p>${x.desc}</p>` : ''}
        ${i === cur && x.act ? `<button class="btn btn-primary btn-sm" ${actAttr(x.act)}>${x.act[1]}</button>` : ''}</div></li>`;
    }).join('');

    // progress (top bar) and the phone step sheet
    $$('.prog-n', root).forEach(e => (e.textContent = `${shown}`));
    $$('.prog-bar i', root).forEach(e => (e.style.width = `${(Math.max(0, cur < 0 ? total : cur) / total) * 100}%`));
    const c = st[cur < 0 ? total - 1 : cur];
    $('#sheetN', root).textContent = `Langkah ${shown} dari ${total}`;
    $('#sheetT', root).innerHTML = cur < 0 ? 'Semua langkah selesai' : c.text;
    $('#sheetD', root).innerHTML = cur < 0 ? 'Buka tab Data untuk evaluasi hasil dan unduh CSV.' : c.desc;
    const sb = $('#sheetBtn', root);
    if (cur >= 0 && c.act) { sb.hidden = false; sb.outerHTML = `<button class="btn btn-primary btn-lg" id="sheetBtn" ${actAttr(c.act)}>${c.act[1]}</button>`; }
    else if (cur < 0) sb.outerHTML = '<button class="btn btn-primary btn-lg" id="sheetBtn" data-act="evaluate">Evaluasi hasil</button>';
    else sb.hidden = true;

    // dock: finished preparation, disabled tools and the recommended next tool
    const s = S.sample, live = !!s && !s.ended;
    const done = { fill: S.buret.filled, sample: live, indicator: live && s.indicator };
    $$('[data-dock]', root).forEach(b => {
      const k = b.dataset.dock;
      b.classList.toggle('done', !!done[k]);
      const off = (k === 'end' && !(live && s.Vb > 0)) || (k === 'again' && !s?.ended) || (k === 'start' && !(live && s.start == null && S.buret.filled));
      b.classList.toggle('off', off);
    });
    let next = cur < 0 ? null : NEXT_DOCK[cur];
    if (cur === 4) next = S.flow === 'closed' && !(s?.Vb > 0) ? 'valve' : 'drop1';
    $$('[data-dock]', root).forEach(b => b.classList.toggle('next', b.dataset.dock === next));
    if (next !== lastNext) {
      lastNext = next;
      const nb = next && $(`[data-dock="${next}"]`, root);
      const dock = $('.dock', root);
      if (nb && dock.scrollWidth > dock.clientWidth) dock.scrollTo({ left: nb.offsetLeft - dock.clientWidth / 2 + nb.offsetWidth / 2, behavior: 'smooth' });
    }

    // settings summary + lock
    const indName = sys.needsIndicator ? (sys.indicatorLabel || INDICATORS[S.indId].name.match(/\((.+)\)/)?.[1]) : 'tanpa indikator';
    $('#sumTxt', root).innerHTML = `<b>${S.an.formula}</b> + ${S.tit.formula} ${fmt(S.tit.conc, 4)} M · ${sys.needsIndicator ? 'Indikator ' : ''}<b>${indName}</b>`;
    const locked = live && (s.indicator && sys.needsIndicator);
    const indSel = $('#indSel', root);
    if (indSel) indSel.disabled = locked;
    $('#theory', root).innerHTML = `<p class="rx">${sys.reaction(S.an)}</p>${sys.theory(S.an)}
      <p><b>Rumus:</b> C<sub>sampel</sub> = ${sys.ratio(S.an) !== 1 ? sys.ratio(S.an) + ' × ' : ''}M<sub>titran</sub> × V<sub>titran</sub> / V<sub>sampel</sub></p>`;
    hintKey = '';
    updateHint();
    renderData();
    persist();
    S.chartDirty = true;
  }

  /** Card at the top-left of the bench: the end-point rule, or a warning when the end point is near. */
  function updateHint() {
    const s = S.sample;
    let near = false;
    if (L.immediateFeedback && s && !s.ended && s.Vb > 0 && (s.indicator || !sys.needsIndicator)) {
      const ep = indicatorEndpoint(sys, S.an, sys.needsIndicator ? S.indId : null, S.C, S.tit.conc);
      near = s.Vb >= ep.V - 1.2 && s.Vb <= ep.V + 0.3;
    }
    const key = near ? 'near' : 'rule';
    if (near && !wasNear) buzz([30, 60, 30]);
    wasNear = near;
    if (key === hintKey) return;
    hintKey = key;
    const el = $('#hint', root);
    el.classList.toggle('near', near);
    el.innerHTML = near
      ? `${icon('warn', 22)}<div><b class="h-full">Mendekati titik akhir</b><b class="h-short">Dekati titik akhir: pakai 1 tetes</b>
         <span class="h-full">Ganti ke "1 tetes" dan goyang labu. ${esc(sys.endpointHint(S.an, sys.needsIndicator ? S.indId : null).replace(/^Titik akhir: ?/, 'Titik akhir: '))}</span></div>`
      : `<div><span>${sys.endpointHint(S.an, sys.needsIndicator ? S.indId : null)}</span></div>`;
  }

  function renderData() {
    const T = S.trials;
    const tbl = $('#data', root);
    if (!T.length) { tbl.innerHTML = '<p class="muted">Belum ada data. Selesaikan satu titrasi lalu catat volume akhir.</p>'; return; }
    const showC = L.calc !== 'input';
    let html = `<div class="table-wrap"><table><thead><tr><th>#</th><th>V awal</th><th>V akhir</th><th>V titran</th><th>C sampel (M)</th></tr></thead><tbody>`;
    for (const [i, t] of T.entries()) {
      let cCell;
      if (showC) cCell = fmt(t.C, 4);
      else {
        const mark = t.userOk == null ? '' : t.userOk ? '<span class="ok">✓</span>' : '<span class="bad">✗</span>';
        cCell = `<span class="cin"><input data-cin="${i}" inputmode="decimal" placeholder="hitung…" value="${t.userC != null ? fmt(t.userC, 4) : ''}">${mark}</span>`;
      }
      html += `<tr><td>${t.no}</td><td>${fmt(t.start)}</td><td>${fmt(t.end)}</td><td><b>${fmt(t.dV)}</b></td><td>${cCell}</td></tr>`;
    }
    html += '</tbody></table></div>';
    if (L.calc === 'input') html += '<button class="btn btn-sm" data-act="checkC">Periksa perhitungan</button>';

    const Cs = L.calc === 'input' ? T.filter(t => t.userOk).map(t => t.userC) : T.map(t => t.C);
    if (Cs.length) {
      const m = mean(Cs), s = sd(Cs);
      html += `<div class="stats"><div><span>Rata-rata C</span><b>${fmt(m, 4)} M</b></div>`;
      html += `<div><span>Setara</span><b>${sys.report(S.an, m)}</b></div>`;
      if (Cs.length >= 2 && level !== 'smk') {
        html += `<div><span>SD</span><b>${fmt(s, 5)} M</b></div><div><span>%RSD</span><b>${fmt((s / m) * 100, 2)}%</b></div>`;
      }
      if (level === 'analis' && T.length >= 2) {
        const dVs = T.map(t => t.dV), range = Math.max(...dVs) - Math.min(...dVs);
        html += `<div><span>Rentang V titran</span><b class="${range <= 0.1 + 1e-9 ? 'ok' : 'bad'}">${fmt(range)} mL ${range <= 0.1 + 1e-9 ? '(≤ 0,10 ✓)' : '(> 0,10: ulangi)'}</b></div>`;
      }
      html += '</div>';
    }
    html += `<div class="row-btns"><button class="btn btn-primary" data-act="evaluate">Evaluasi hasil</button>
      <button class="btn" data-act="csv">Unduh CSV</button></div>`;
    tbl.innerHTML = html;
  }

  function checkCalc() {
    let any = false;
    for (const inp of $$('[data-cin]', root)) {
      const t = S.trials[+inp.dataset.cin];
      const v = parseNum(inp.value);
      if (!Number.isFinite(v)) continue;
      any = true;
      const expect = (sys.ratio(S.an) * S.tit.conc * t.dV) / S.an.Va;
      t.userC = v;
      t.userOk = Math.abs(v - expect) / expect <= 0.005;
    }
    if (!any) return toast('Isi dulu kolom C sampel dengan hasil perhitungan Anda.', 'warn');
    persist();
    renderData();
    const bad = S.trials.filter(t => t.userOk === false).length;
    toast(bad ? `${bad} perhitungan belum tepat. Ingat: C = ${sys.ratio(S.an) !== 1 ? sys.ratio(S.an) + ' × ' : ''}M titran × V titran / V sampel.` : 'Semua perhitungan benar ✓', bad ? 'warn' : 'ok', 7000);
  }

  function evaluate() {
    const T = S.trials;
    if (!T.length) return;
    const Cs = T.map(t => t.C);
    const m = mean(Cs), s = sd(Cs);
    const errPct = ((m - S.C) / S.C) * 100;
    const rows = T.map(t => `<tr><td>${t.no}</td><td>${fmt(t.dV)}</td><td>${fmt(t.Vend)}</td><td>${fmt(t.C, 4)}</td>
      <td class="${Math.abs((t.C - S.C) / S.C) <= 0.01 ? 'ok' : 'bad'}">${fmt(((t.C - S.C) / S.C) * 100, 2)}%</td></tr>`).join('');
    const grade = Math.abs(errPct) <= 0.5 ? ['Sangat baik', 'ok'] : Math.abs(errPct) <= 1.5 ? ['Baik', 'ok'] : Math.abs(errPct) <= 3 ? ['Cukup', 'warn'] : ['Perlu diulang', 'bad'];
    modal({
      title: 'Evaluasi hasil praktikum',
      body: `<div class="eval">
        <div class="stats">
          <div><span>Konsentrasi sebenarnya</span><b>${fmt(S.C, S.C < 0.01 ? 5 : 4)} M</b></div>
          <div><span>Hasil Anda (rata-rata)</span><b>${fmt(m, S.C < 0.01 ? 5 : 4)} M</b></div>
          <div><span>Akurasi (galat relatif)</span><b class="${grade[1]}">${fmt(errPct, 2)}% (${grade[0]})</b></div>
          ${T.length >= 2 ? `<div><span>Presisi (%RSD)</span><b>${fmt((s / m) * 100, 2)}%</b></div>` : ''}
          <div><span>Setara</span><b>${sys.report(S.an, m)}</b></div>
        </div>
        <div class="table-wrap"><table><thead><tr><th>#</th><th>V titran</th><th>V titik akhir ideal</th><th>C (M)</th><th>Galat</th></tr></thead><tbody>${rows}</tbody></table></div>
        <h4>Catatan per ulangan</h4><ul>${T.map(t => `<li><b>#${t.no}</b>: ${trialFeedback(t, false)}</li>`).join('')}</ul>
      </div>`,
    });
  }

  function showHelp() {
    modal({
      title: 'Bantuan',
      body: `<table class="keys"><tbody>
        <tr><td><kbd>Spasi</kbd></td><td>Tambah 1 tetes titran</td></tr>
        <tr><td><kbd>0</kbd> <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></td><td>Kran: tutup, tetes, pelan, deras (atau geser busur KRAN)</td></tr>
        <tr><td>tahan <kbd>G</kbd></td><td>Goyang erlenmeyer</td></tr>
        <tr><td><kbd>B</kbd> / <kbd>V</kbd></td><td>Perbesar buret / tampilan umum</td></tr>
      </tbody></table>
      <p>Alat di meja bisa diklik langsung: botol titran untuk mengisi buret, botol sampel untuk memipet, botol indikator,
      keran buret, dan erlenmeyer untuk menggoyang. Di tampilan 3D, seret untuk memutar dan gulir untuk zoom.</p>
      <p class="muted">Data tersimpan di browser perangkat ini dan bisa diunduh sebagai CSV.</p>`,
      actions: [{ label: 'Tutup' }, { label: 'Ulangi tur singkat', primary: true, onClick: () => setTimeout(startTour, 50) }],
    });
  }

  function startTour() {
    const phone = matchMedia('(max-width: 1023px)').matches;
    tour([
      { el: $('.stage', root), title: 'Meja praktikum', text: 'Alat di meja bisa diketuk langsung: botol titran mengisi buret, botol sampel untuk memipet, erlenmeyer untuk digoyang. Di mode 3D, seret untuk memutar.' },
      { el: $('.readout', root), title: 'Pembacaan digital', text: 'Volume titran yang keluar dan pH meter berubah di setiap tetes.' },
      { el: $('.dock .dg', root), title: 'Alat persiapan', text: 'Isi buret, pipet sampel, lalu teteskan indikator. Alat yang perlu dipakai berikutnya selalu disorot ungu.' },
      { el: $('#valveDial', root), title: 'Kran buret', text: 'Geser atau ketuk busur ini: Tutup, Tetes, Pelan, Deras. Mendekati titik akhir, pakai tombol 1 tetes.' },
      { el: phone ? $('.sheet', root) : $('.panel', root), title: 'Langkah kerja', text: phone ? 'Langkah aktif dan tombolnya ada di sini. Ketuk "Semua langkah" untuk data, kurva, dan teori.' : 'Ikuti langkah aktif. Data, kurva, dan teori ada di tab sebelahnya.' },
    ], { onDone: () => save('tour:lab', true) });
  }

  function exportCSV() {
    if (!S.trials.length) return toast('Belum ada data untuk diunduh.', 'warn');
    const head = ['ulangan', 'v_awal_mL', 'v_akhir_mL', 'v_titran_mL', 'C_sampel_M', 'C_input_M', 'indikator'];
    const lines = [
      `# ${sys.title} — ${S.an.name} (${S.an.formula}); titran ${S.tit.formula} ${S.tit.conc} M; V sampel ${S.an.Va} mL; tingkat ${L.name}`,
      head.join(';'),
      ...S.trials.map(t => [t.no, t.start, t.end, t.dV, t.C.toFixed(5), t.userC ?? '', t.indId ? INDICATORS[t.indId].name : '-'].join(';').replace(/\./g, ',')),
    ];
    download(`titrasi-${systemId}-${S.an.id}-${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\n'));
  }

  function resetSession(anId = S.an.id) {
    const go = () => { setFlow('closed'); view?.flushDrops(); newSession(anId); S.cache = null; pushAll(); refreshPanel(); };
    if (!S.trials.length) return go();
    modal({
      title: 'Mulai sesi baru?',
      body: '<p>Data ulangan sesi ini akan dihapus dan sampel baru dengan konsentrasi berbeda disiapkan. Unduh CSV dulu jika perlu.</p>',
      actions: [{ label: 'Batal', onClick: () => { $('#anSel', root).value = S.an.id; } }, { label: 'Mulai baru', primary: true, onClick: go }],
    });
  }

  function showTab(id) {
    $('[data-tab]', root).forEach(b => b.classList.toggle('on', b.dataset.tab === id));
    $('[data-pane]', root).forEach(p => (p.hidden = p.dataset.pane !== id));
    S.chartDirty = true;
  }

  function showMore() {
    const m = modal({
      title: 'Menu praktikum',
      body: `<div class="menu-list">
        <p class="menu-cap">Fokus kamera</p>
        <button data-m="cam:all">${icon('scene')} Seluruh meja</button>
        <button data-m="cam:buret">${icon('buret')} Fokus buret</button>
        <button data-m="cam:flask">${icon('flask')} Fokus labu</button>
        <p class="menu-cap">Sesi</p>
        <button data-m="csv">${icon('download')} Unduh data (CSV)</button>
        <button data-m="reset">${icon('reset')} Mulai sesi baru</button>
        <button data-m="help">${icon('help')} Bantuan</button>
        <button data-m="tour">${icon('play')} Tur singkat</button></div>`,
      actions: [],
    });
    m.el.addEventListener('click', e => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      m.close();
      const [k, v] = b.dataset.m.split(':');
      ({ cam: () => setFocus(v), csv: exportCSV, reset: () => resetSession(), help: showHelp, tour: startTour })[k]();
    });
  }

  /* ---------------- panel wiring ---------------- */
  function buildSettings() {
    const box = $('#settings', root);
    box.innerHTML = `
      <label class="field"><span>Sampel</span><select id="anSel">${sys.analytes.map(a => `<option value="${a.id}">${a.name} (${a.formula})</option>`).join('')}</select></label>
      ${sys.needsIndicator && !sys.indicatorLabel ? `<label class="field"><span>Indikator</span><select id="indSel">${S.an.indicators.map(i => `<option value="${i}">${INDICATORS[i].name} (pH ${fmt(INDICATORS[i].range[0], 1)}–${fmt(INDICATORS[i].range[1], 1)})</option>`).join('')}</select></label>` : ''}
`;
    $('#chartOpts', root).innerHTML = `<label class="switch"><input type="checkbox" id="meterTgl" ${S.meterOn ? 'checked' : ''}><span>${sys.signal.meter} &amp; grafik</span></label>
      ${L.theoryCurve ? `<label class="switch"><input type="checkbox" id="theoryTgl" ${S.theoryOn ? 'checked' : ''}><span>Tampilkan kurva teoritis</span></label>` : ''}`;
    $('#anSel', box).value = S.an.id;
    $('#anSel', box).onchange = e => resetSession(e.target.value);
    const indSel = $('#indSel', box);
    if (indSel) {
      indSel.value = S.indId;
      indSel.onchange = e => { S.indId = e.target.value; persist(); recompute(); if (S.sample) S.sample.localT = localT(); pushAll(); refreshPanel(); };
    }
    $('#meterTgl', root).onchange = e => { S.meterOn = e.target.checked; root.classList.toggle('meter-off', !S.meterOn); S.chartDirty = true; };
    const th = $('#theoryTgl', root);
    if (th) th.onchange = e => { S.theoryOn = e.target.checked; S.chartDirty = true; };
    root.classList.toggle('meter-off', !S.meterOn);
  }

  root.addEventListener('click', e => {
    // phone: tapping the dimmed backdrop closes the full step sheet
    if (e.target.classList?.contains('lab-main') && root.firstElementChild.classList.contains('sheet-open')) {
      root.firstElementChild.classList.remove('sheet-open');
      return;
    }
    const b = e.target.closest('[data-act],[data-flow],[data-cam],[data-mode],[data-back],[data-tab],[data-sheet],[data-sum]');
    if (!b) return;
    if (b.dataset.tab) return showTab(b.dataset.tab);
    if (b.dataset.sheet != null) return root.firstElementChild.classList.toggle('sheet-open');
    if (b.dataset.sum != null) return $('#settings', root).classList.toggle('open');
    if (b.dataset.back != null) return onExit();
    if (b.dataset.flow) return setFlow(b.dataset.flow);
    if (b.dataset.cam) return setFocus(b.dataset.cam);
    if (b.dataset.mode) { onViewModeChange?.(b.dataset.mode); return createView(b.dataset.mode); }
    if (['fill', 'sample', 'again'].includes(b.dataset.act)) busy(b, 1200);
    ({
      fill: fillBuret, sample: pipetSample, indicator: addIndicator,
      start: () => askReading('start'), end: () => askReading('end'),
      drop1: singleDrop, half: halfDrop, swirl: handlers.swirl, again: pipetSample, more: showMore,
      checkC: checkCalc, evaluate, csv: exportCSV, reset: () => resetSession(), help: showHelp, tour: startTour,
    })[b.dataset.act]?.();
  });

  function onKey(e) {
    if (e.target.closest('input,select,textarea') || document.querySelector('.modal-backdrop')) return;
    const k = e.key.toLowerCase();
    if (e.type === 'keyup') { if (k === 'g') S.holdSwirl = false; return; }
    if (e.repeat && k !== 'g') return;
    if (k === ' ') { e.preventDefault(); singleDrop(); }
    else if (k === '0') setFlow('closed');
    else if (k === '1') setFlow('drop');
    else if (k === '2') setFlow('slow');
    else if (k === '3') setFlow('fast');
    else if (k === 'g') S.holdSwirl = true;
    else if (k === 'b') setFocus('buret');
    else if (k === 'v') setFocus('all');
  }
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKey);

  /* ---------------- loop ---------------- */
  let last = performance.now(), raf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!view) return;
    step(dt);
    view.frame(dt);
  }

  function step(dt) {
    // buret fill animation
    const a = S.buret.anim;
    if (a) {
      a.t += dt / a.dur;
      const k = a.t >= 1 ? 1 : 1 - (1 - a.t) ** 3;
      S.buret.display = a.from + (a.to - a.from) * k;
      if (a.t >= 1) { S.buret.anim = null; S.buret.display = null; }
    }
    if (S.buret.filled) view.setBuret(S.buret.display ?? S.buret.reading);

    // sample pipetting animation
    const s = S.sample;
    if (s?.filling) {
      s.filling.t += dt / s.filling.dur;
      s.volume = S.an.Va * Math.min(1, s.filling.t);
      if (s.filling.t >= 1) { s.filling = null; s.volume = null; }
    }

    // flow
    if (S.flow === 'fast') {
      const dv = FLOWS.fast.rate * dt;
      if (canDispense(dv)) { S.buret.reading += dv; addTitrant(dv, 0); S.flash = Math.max(S.flash, 0.85); }
    } else if (S.flow !== 'closed') {
      S.dropTimer += dt;
      const iv = FLOWS[S.flow].interval;
      while (S.dropTimer >= iv && S.flow !== 'closed') { S.dropTimer -= iv; releaseDrop(); }
    }

    // mixing: local colour fades, slower near the end point and faster while swirling
    const swirling = S.holdSwirl || S.swirl > 0;
    if (S.swirl > 0) S.swirl = Math.max(0, S.swirl - dt);
    view.setSwirl(swirling);
    if (S.flash > 0.001 && s) {
      const ep = indicatorEndpoint(sys, S.an, sys.needsIndicator ? S.indId : null, S.C, S.tit.conc);
      const prox = Math.min(1, Math.abs(s.Vb - ep.V) / 1.5);
      const k = (swirling ? 4.5 : 0.7) * (0.12 + 0.88 * prox);
      S.flash *= Math.exp(-k * dt);
    } else S.flash = 0;
    updateFlask();

    // HUD (10 Hz)
    S.hudT += dt;
    if (S.hudT > 0.1) {
      S.hudT = 0;
      const vol = s ? s.Vb + S.inflight : 0;
      $('#hudVol', root).innerHTML = L.showVolume ? `${fmt(vol)}<small>mL</small>` : '<span class="hud-note">baca buret</span>';
      $('#hudVol', root).parentElement.classList.toggle('idle', !(s && s.Vb + S.inflight > 0));
      $('#hudSig', root).parentElement.classList.toggle('wait', !s);
      const sig = sys.signal;
      $('#hudSig', root).innerHTML = s && S.cache ? `${fmt(S.cache.sig, sig.dec)}${sig.unit ? `<small>${sig.unit}</small>` : ''}` : '—';
      updateHint();
      if (S.chartDirty) { S.chartDirty = false; drawChart(); }
    }
  }

  function drawChart() {
    if (!S.meterOn) return;
    const s = S.sample;
    const Vb = s?.Vb ?? 0;
    const sig = sys.signal;
    let xMax = Math.min(50, Math.max(10, Math.ceil((Vb + 5) / 5) * 5));
    const series = [];
    const vlines = [];
    if (S.theoryOn) {
      const ep = indicatorEndpoint(sys, S.an, sys.needsIndicator ? S.indId : null, S.C, S.tit.conc);
      xMax = Math.min(50, Math.max(xMax, Math.ceil((ep.Veq * 1.5) / 5) * 5));
      series.push({ points: theoreticalCurve(sys, S.an, S.C, S.tit.conc, xMax), color: '#c9bfd9', width: 2, dash: [5, 4] });
      vlines.push({ x: ep.Veq, color: '#241b35', label: 'TE' });
      if (sys.needsIndicator && Math.abs(ep.V - ep.Veq) > 0.05) vlines.push({ x: ep.V, color: '#e8579b', label: 'TA' });
    }
    if (s) series.push({ points: s.curve, color: '#7a3cc8', width: 2.6, dot: true, fill: 'rgba(122,60,200,0.22)' });
    for (const chart of charts) chart.draw({ xMax, yMin: sig.min, yMax: sig.max, xLabel: `Volume ${S.tit.formula} (mL)`, yLabel: sig.label + (sig.unit ? ` (${sig.unit})` : ''), series, vlines });
  }

  /* ---------------- start ---------------- */
  buildSettings();
  createView(viewMode);
  refreshPanel();
  const tourT = load('tour:lab', false) ? 0 : setTimeout(() => { if (!disposed) startTour(); }, 900);
  raf = requestAnimationFrame(frame);
  const ro = new ResizeObserver(() => { S.chartDirty = true; });
  ro.observe($('#chart', root));
  ro.observe($('#chartMini', root));

  return {
    dispose() {
      disposed = true;
      clearTimeout(tourT);
      document.querySelector('.tour')?.remove();
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('keyup', onKey);
      view?.dispose();
      root.innerHTML = '';
    },
  };
}

function dockBtn(attr, key, ic, label, title) {
  return `<button class="dk" ${attr} data-dock="${key}" title="${esc(title)}"><em>Berikutnya</em><span class="dk-ic">${icon(ic, 22)}</span><span class="dk-ok">${icon('check', 22)}</span><span class="dk-l">${esc(label)}</span></button>`;
}

function layout(sys, L, [title, short]) {
  const ind = sys.needsIndicator;
  const total = 7;
  const seg = (items, attr, on) => items.map(([k, l]) => `<button class="${k === on ? 'on' : ''}" ${attr}="${k}">${l}</button>`).join('');
  return `
  <div class="exp">
    <header class="lab-top">
      <button class="back" data-back title="Kembali ke daftar praktikum">${icon('back', 18)}<span>Praktikum</span></button>
      <span class="vsep"></span>
      <h1 class="lab-title"><span class="t-long">${esc(title)}</span><span class="t-short">${esc(short)}</span></h1>
      <span class="lvtag">${esc(L.name)}</span>
      <div class="prog"><span>Langkah <b class="prog-n">1</b> dari ${total}</span><span class="prog-bar"><i></i></span></div>
      <span class="prog-chip"><b class="prog-n">1</b>/${total}</span>
      <div class="lab-end">
        <div class="seg seg-mode" role="group" aria-label="Mode tampilan">${seg([['2d', '2D'], ['3d', '3D']], 'data-mode', '')}</div>
        <div class="seg seg-cam" role="group" aria-label="Fokus">${seg([['all', 'Meja'], ['buret', 'Fokus buret'], ['flask', 'Fokus labu']], 'data-cam', 'all')}</div>
        <button class="ibtn d-only" data-act="reset" title="Mulai sesi baru">${icon('reset')}</button>
        <button class="ibtn d-only" data-act="help" title="Bantuan & pintasan">${icon('help')}</button>
        <button class="ibtn m-only" data-act="more" title="Menu">${icon('more')}</button>
      </div>
      <span class="prog-line prog-bar"><i></i></span>
    </header>
    <div class="lab-body">
      <div class="lab-main">
        <section class="stage">
          <div class="viewport"></div>
          <div class="hint" id="hint"></div>
          <div class="readout">
            <div><span>Titran keluar</span><b id="hudVol">—</b></div>
            <div class="meter"><span>${esc(sys.signal.meter.replace(/ \(.+\)/, ''))}</span><b id="hudSig">—</b></div>
          </div>
        </section>
        <nav class="dock" aria-label="Alat praktikum">
          <div class="dg"><p>Persiapan</p><div>
            ${dockBtn('data-act="fill"', 'fill', 'fill', 'Isi buret', 'Isi buret dengan titran')}
            ${dockBtn('data-act="sample"', 'sample', 'pipette', 'Pipet', 'Pipet sampel ke erlenmeyer')}
            ${ind ? dockBtn('data-act="indicator"', 'indicator', 'indicator', 'Indikator', 'Tambahkan indikator') : ''}
          </div></div>
          <div class="dg"><p>Titrasi</p><div>
            <div class="dk dial" id="valveDial" data-dock="valve" title="Kran buret: geser atau ketuk (0–3)"></div>
            ${dockBtn('data-act="drop1"', 'drop1', 'one', '1 tetes', 'Tambah 1 tetes (Spasi)')}
            ${L.halfDrop ? dockBtn('data-act="half"', 'half', 'half', '½ tetes', 'Tambah ½ tetes (dibilas ke dinding labu)') : ''}
            ${dockBtn('data-act="swirl"', 'swirl', 'swirl', 'Goyang', 'Goyang erlenmeyer (tahan G)')}
          </div></div>
          <div class="dg"><p>Akhir</p><div>
            ${L.autoRead ? '' : dockBtn('data-act="start"', 'start', 'read', 'V awal', 'Baca dan catat volume awal buret')}
            ${dockBtn('data-act="end"', 'end', 'flag', 'Catat V', 'Catat volume akhir buret')}
            ${dockBtn('data-act="again"', 'again', 'reset', 'Ulangi', 'Pipet sampel baru untuk ulangan berikutnya')}
          </div></div>
        </nav>
        <section class="sheet">
          <button class="sheet-grip" data-sheet aria-label="Tampilkan semua langkah"></button>
          <div class="sheet-head"><span id="sheetN">Langkah 1 dari ${total}</span><button data-sheet>Semua langkah ${icon('up', 14)}</button></div>
          <h2 id="sheetT"></h2><p id="sheetD"></p>
          <button class="btn btn-primary btn-lg" id="sheetBtn"></button>
        </section>
      </div>
      <aside class="panel">
        <nav class="ptabs" role="tablist">${[['steps', 'Langkah'], ['data', 'Data'], ['curve', 'Kurva'], ['theory', 'Teori']].map(([k, l], i) => `<button role="tab" class="${i ? '' : 'on'}" data-tab="${k}">${l}</button>`).join('')}<button class="pclose m-only" data-sheet aria-label="Tutup">${icon('next', 18)}</button></nav>
        <div class="pane" data-pane="steps">
          <div class="sumbox"><span id="sumTxt"></span><button data-sum>Ubah</button></div>
          <div class="settings" id="settings"></div>
          <ol id="steps" class="steps"></ol>
          <div class="mini meter-card"><div class="mini-head"><b>Kurva titrasi</b><span>${esc(sys.signal.label)} vs mL</span></div><canvas id="chartMini"></canvas></div>
        </div>
        <div class="pane" data-pane="data" hidden><div id="data"></div></div>
        <div class="pane" data-pane="curve" hidden><div class="meter-card"><canvas id="chart"></canvas></div><div id="chartOpts" class="chart-opts"></div></div>
        <div class="pane theory" data-pane="theory" hidden><div id="theory"></div></div>
      </aside>
    </div>
  </div>`;
}
