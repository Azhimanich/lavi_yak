import '@fontsource/outfit/latin-700.css';
import '@fontsource/outfit/latin-800.css';
import '@fontsource/plus-jakarta-sans/latin-400.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import './style.css';
import { LEVELS } from './levels.js';
import { SYSTEMS, fmtN } from './chem/titration.js';
import { mountTitration } from './lab/titration/controller.js';
import { load, save, entries, remove } from './lab/store.js';
import { esc, modal, toast } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { buzz } from './ui/fx.js';
import { labIcon, playOnView } from './ui/labIcons.js';

// Each practicum carries the colour of its own chemistry: phenolphthalein, permanganate, EDTA/EBT.
const MODULES = [
  {
    id: 'asam-basa', icon: 'erlenmeyer', ink: '#E8579B', tint: '#FCE6F0', group: 'volumetri', mins: 20,
    title: 'Titrasi Asam-Basa', short: 'Asam-Basa', sub: 'Alkalimetri / asidimetri',
    chips: ['HCl', 'CH₃COOH', 'NaOH', 'NH₃', '4 indikator'], line: 'HCl, CH₃COOH, NaOH, NH₃',
  },
  {
    id: 'redoks', icon: 'volflask', ink: '#8E2A86', tint: '#F4E4F2', group: 'volumetri', mins: 25,
    title: 'Permanganometri', short: 'Permanganometri', sub: 'Titrasi redoks',
    chips: ['Fe²⁺', 'KMnO₄', 'autoindikator'], line: 'Fe²⁺ dengan KMnO₄',
  },
  {
    id: 'kompleksometri', icon: 'beaker', ink: '#2E6FB5', tint: '#E2EDF9', group: 'volumetri', mins: 25,
    title: 'Kompleksometri', short: 'Kompleksometri', sub: 'Kesadahan air total',
    chips: ['EDTA', 'EBT', 'pH 10'], line: 'Kesadahan air, EDTA–EBT',
  },
];
const SOON = [
  { title: 'Spektrofotometri UV\u2011Vis', icon: 'uv', text: 'Kurva kalibrasi, Lambert-Beer', group: 'instrumen' },
  { title: 'Gravimetri', icon: 'gravimetri', text: 'Pengendapan, bobot tetap', group: 'lain' },
  { title: 'Analisis Kualitatif', icon: 'kualitatif', text: 'Uji kation & anion', group: 'lain' },
];
const FILTERS = [['semua', 'Semua'], ['volumetri', 'Volumetri'], ['instrumen', 'Instrumen']];
const TABS = [
  { id: '', label: 'Praktikum', short: 'Praktikum', icon: 'erlenmeyer' },
  { id: 'riwayat', label: 'Riwayat & Data', short: 'Riwayat', icon: 'chart' },
  { id: 'teori', label: 'Teori', short: 'Teori', icon: 'book' },
];

const app = document.getElementById('app');
let current = null;
let level = load('level', 'smk');
let viewMode = load('viewMode', '2d');
let filter = 'semua';
let navPrev = null; // index of the bottom-nav tab shown before, for the sliding bubble

const target = lv => (lv === 'smk' ? 2 : 3);
const repWord = lv => (lv === 'smk' ? 'Duplo' : 'Triplo');
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const sd = a => (a.length < 2 ? NaN : Math.sqrt(a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1)));
const modById = id => MODULES.find(m => m.id === id);

/* ---------------- PWA install ---------------- */
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
async function install() {
  if (installEvt) {
    installEvt.prompt();
    await installEvt.userChoice.catch(() => null);
    installEvt = null;
    return;
  }
  modal({
    title: 'Instal LaVi',
    body: `<p>LaVi bisa dipasang seperti aplikasi dan tetap jalan tanpa internet.</p>
      <ul><li><b>Chrome / Edge di laptop:</b> klik ikon instal di ujung kanan kolom alamat.</li>
      <li><b>Android:</b> menu ⋮ → <i>Tambahkan ke layar utama</i> atau <i>Instal aplikasi</i>.</li>
      <li><b>iPhone / iPad (Safari):</b> tombol Bagikan → <i>Tambah ke Layar Utama</i>.</li></ul>`,
  });
}

/* ---------------- data ---------------- */
/** Saved sessions, newest first: { key, sysId, lv, data }. */
function sessions() {
  return entries('titrasi:')
    .map(([key, data]) => { const [, lv, sysId] = key.split(':'); return { key, lv, sysId, data }; })
    .filter(s => SYSTEMS[s.sysId] && LEVELS[s.lv] && s.data)
    .sort((a, b) => (b.data.updated || 0) - (a.data.updated || 0));
}

/** Where the user stands in one practicum at the current level. */
function status(sysId) {
  const d = load(`titrasi:${level}:${sysId}`, null);
  const n = (d?.trials || []).length;
  const started = !!d && (n > 0 || (d.step ?? 0) > 0);
  if (n >= target(level)) return { kind: 'done', label: `${repWord(level)} selesai`, n, d };
  if (started) return { kind: 'run', label: 'Sedang berjalan', n, d };
  return { kind: 'new', label: 'Belum dimulai', n, d };
}

function lastActive() {
  const s = sessions().find(x => x.lv === level && ((x.data.step ?? 0) > 0 || (x.data.trials || []).length));
  if (!s) return null;
  const st = s.data.steps || 7;
  const step = Math.min(st, (s.data.step ?? 0) + 1);
  return { ...s, step, steps: st, mod: modById(s.sysId) };
}

/* ---------------- pieces ---------------- */
function heroArt(last) {
  const v = last?.data?.trials?.length ? fmtN(last.data.trials[last.data.trials.length - 1].dV) : '24,85';
  return `<svg class="hero-svg" viewBox="0 0 440 250" aria-hidden="true">
    <rect x="0" y="206" width="440" height="44" fill="#ECE4D6"/>
    <rect x="0" y="203" width="440" height="3.5" rx="1.5" fill="#241B35"/>
    <rect x="150" y="194" width="120" height="9" rx="2" fill="#241B35"/>
    <rect x="164" y="10" width="7" height="186" rx="2" fill="#241B35"/>
    <rect x="164" y="62" width="58" height="7" rx="2" fill="#241B35"/>
    <rect x="164" y="160" width="58" height="7" rx="2" fill="#241B35"/>
    <rect x="218" y="4" width="15" height="146" rx="5" fill="#fff" stroke="#241B35" stroke-width="3.5"/>
    <rect x="221.5" y="46" width="8" height="101" rx="2" fill="#EFE7FA"/>
    ${[18, 30, 42, 54, 66, 78, 90, 102, 114, 126, 138].map(y => `<path d="M221 ${y}h5" stroke="#241B35" stroke-width="1.6"/>`).join('')}
    <rect x="213" y="146" width="25" height="7" rx="3" fill="#7A3CC8"/>
    <path d="M225.5 153v10" stroke="#241B35" stroke-width="3"/>
    <path d="M216 172h19l20 27H196z" fill="#fff" stroke="#241B35" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="M206.5 186h38l9.6 12.4H197z" fill="#E8579B"/>
    <rect x="324" y="140" width="38" height="62" rx="8" fill="#fff" stroke="#241B35" stroke-width="3.5"/>
    <rect x="333" y="128" width="20" height="13" rx="2" fill="#241B35"/>
    <rect x="330" y="160" width="26" height="22" rx="3" fill="#EFE7FA"/>
    <text x="343" y="175" text-anchor="middle" class="ha-lbl">NaOH</text>
    <rect x="372" y="164" width="22" height="38" rx="5" fill="#8A4B12" stroke="#241B35" stroke-width="3"/>
    <rect x="378" y="152" width="10" height="13" rx="2" fill="#241B35"/>
    <text x="383" y="187" text-anchor="middle" class="ha-pp">PP</text>
    <g transform="translate(40 84)"><rect width="96" height="56" rx="10" fill="#241B35"/>
      <text x="13" y="20" class="ha-cap">TITRAN KELUAR</text><text x="13" y="43" class="ha-num">${esc(v)}</text></g>
  </svg>`;
}

function continueStrip(last) {
  if (!last) {
    return `<div class="cont"><span class="cont-ic">${icon('play', 22)}</span>
      <div><small>Mulai dari sini</small><b>Titrasi Asam-Basa · 7 langkah</b></div>
      <a class="btn btn-primary btn-sm" href="#/titrasi/asam-basa">Mulai</a></div>`;
  }
  return `<div class="cont"><span class="cont-ic">${icon('play', 22)}</span>
    <div><small>Lanjutkan terakhir</small><b>${esc(last.mod.title)} · langkah ${last.step} dari ${last.steps}</b></div>
    <a class="btn btn-primary btn-sm" href="#/titrasi/${last.sysId}">Lanjut</a></div>`;
}

function greeting() {
  const hr = new Date().getHours();
  const part = hr < 11 ? 'pagi' : hr < 15 ? 'siang' : hr < 19 ? 'sore' : 'malam';
  const n = load('name', '').trim().split(/\s+/)[0];
  return `Selamat ${part}${n ? ', ' + esc(n) : ''}`;
}

function continueBanner(last) {
  const href = `#/titrasi/${last?.sysId || 'asam-basa'}`;
  const step = last ? last.step : 1, steps = last ? last.steps : 7;
  const txt = last ? esc(last.mod.short) : 'Asam-Basa';
  return `<a class="cont-m" href="${href}">
    <svg class="cm-art" viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="96" cy="22" r="7" fill="#fff" opacity=".18"/><circle cx="18" cy="96" r="12" fill="#fff" opacity=".1"/>
      <path d="M48 18h24M52 18v28l-22 40a8 8 0 007 12h46a8 8 0 007-12L68 46V18" fill="#fff" fill-opacity=".14" stroke="#fff" stroke-opacity=".7" stroke-width="4" stroke-linejoin="round"/>
      <path d="M38 78h44l7 12.5a4 4 0 01-3.5 6H34.5a4 4 0 01-3.5-6z" fill="#E8579B"/>
      <circle class="b1" cx="54" cy="74" r="3" fill="#fff" opacity=".8"/><circle class="b2" cx="66" cy="70" r="2" fill="#fff" opacity=".8"/>
    </svg>
    <div class="cm-text"><small>${last ? 'Lanjutkan praktikum' : 'Mulai praktikum'}</small><b>${txt}</b>
      <span class="cm-prog"><i style="width:${((step - 1) / steps) * 100}%"></i></span><em>Langkah ${step} dari ${steps}</em></div>
    <span class="cm-go">${icon('arrow', 20)}</span></a>`;
}

function ringMini(n, tg) {
  const r = 15, c = 2 * Math.PI * r, f = Math.min(1, n / tg);
  return `<span class="ring-mini" title="${n} dari ${tg} ulangan"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="${r}" class="rm-t"/>
    <circle cx="20" cy="20" r="${r}" class="rm-v" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 20 20)"/></svg><b>${n}/${tg}</b></span>`;
}

function levelPicker() {
  return `<fieldset class="lvpick"><legend>Saya belajar sebagai</legend>
    ${Object.values(LEVELS).map(l => `<label class="lvopt ${l.id === level ? 'on' : ''}">
      <input type="radio" name="lv" value="${l.id}" ${l.id === level ? 'checked' : ''}>
      <b><span class="lv-long">${esc(l.name)}</span><span class="lv-short">${esc(l.name.replace(' Kimia', ''))}</span></b><span class="lv-desc">${esc(l.card)}</span></label>`).join('')}
  </fieldset>`;
}

function moduleCard(m) {
  const st = status(m.id);
  const btn = st.kind === 'run' ? ['Lanjutkan', 'btn-primary'] : st.kind === 'done' ? ['Buka praktikum', 'btn-primary'] : ['Buka praktikum', 'btn-outline'];
  return `<a class="mcard" href="#/titrasi/${m.id}" data-group="${m.group}" style="--mc:${m.ink};--tint:${m.tint}">
    <div class="mc-top"><span class="mc-ic">${labIcon(m.id)}</span><span class="pill pill-${st.kind}">${esc(st.label)}</span></div>
    <div class="mc-text"><h3>${esc(m.title)}</h3><p class="mc-sub">${esc(m.sub)}</p><p class="mc-line">${esc(m.line)}</p></div>
    <div class="mc-chips">${m.chips.map(c => `<span>${esc(c)}</span>`).join('')}</div>
    <div class="mc-foot"><span>± ${m.mins} menit</span><span class="btn ${btn[1]}">${btn[0]}</span></div>
    <span class="mc-go">${st.kind === 'done' ? `<span class="pill pill-done">${icon('check', 14)} Selesai</span>` : st.kind === 'run' ? ringMini(st.n, target(level)) : icon('next', 20)}</span>
  </a>`;
}

function soonCard(s) {
  return `<div class="scard" data-group="${s.group}"><span class="sc-ic">${labIcon(s.icon)}</span>
    <div><b>${esc(s.title)}</b><span>${esc(s.text)}</span></div><span class="pill pill-new">Segera</span></div>`;
}

/* ---------------- tabs ---------------- */
function homeTab() {
  const last = lastActive();
  return `
  <section class="hero">
    <div class="hero-copy">
      <p class="hello">${greeting()}</p>
      <p class="eyebrow">Praktikum volumetri · bisa offline</p>
      <h1>Titrasi yang terasa seperti di <em>lab sungguhan</em>.</h1>
      <p class="lead">Buret, indikator, dan perhitungan kesetimbangan yang akurat. Untuk siswa SMK, mahasiswa, dan analis kimia, di laptop maupun HP.</p>
      ${levelPicker()}
    </div>
    <div class="hero-card">${continueStrip(last)}${heroArt(last)}</div>
    ${continueBanner(last)}
  </section>
  <section class="sec">
    <div class="sec-head"><h2>Pilih praktikum</h2>
      <div class="filters" role="tablist">${FILTERS.map(([id, l]) => `<button class="fchip ${filter === id ? 'on' : ''}" data-filter="${id}">${l}</button>`).join('')}</div>
    </div>
    <div class="mgrid">${MODULES.map(moduleCard).join('')}</div>
    <p class="soon-label">Segera hadir</p>
    <div class="sgrid">${SOON.map(soonCard).join('')}</div>
    <div class="soon-m">${SOON.map(s => esc(s.title.replace('Spektrofotometri ', '').replace('Analisis ', ''))).join(' · ')}</div>
  </section>
  <ul class="assure">
    <li>${icon('lock', 18)} Data tersimpan di perangkat ini, tidak dikirim ke server</li>
    <li>${icon('offline', 18)} Bisa dipakai tanpa internet</li>
    <li>${icon('download', 18)} Ekspor CSV dari setiap praktikum</li>
  </ul>`;
}

function historyTab() {
  const list = sessions().filter(s => (s.data.trials || []).length);
  const head = `<div class="page-head"><p class="eyebrow">Riwayat & data</p><h1>Hasil yang sudah dicatat</h1>
    <p class="lead">Tersimpan di browser perangkat ini. Unduh CSV dari dalam praktikum untuk laporan.</p></div>`;
  if (!list.length) {
    return `${head}<div class="empty">${icon('chart', 40)}<h3>Belum ada data</h3>
      <p>Selesaikan satu titrasi dan catat volume akhirnya. Hasilnya muncul di sini.</p>
      <a class="btn btn-primary" href="#/titrasi/asam-basa">Mulai praktikum ${icon('arrow', 18)}</a></div>`;
  }
  return `${head}<div class="hgrid">${list.map(s => {
    const sys = SYSTEMS[s.sysId], mod = modById(s.sysId);
    const an = sys.analytes.find(a => a.id === s.data.anId) || sys.analytes[0];
    const T = s.data.trials, Cs = T.map(t => t.C), m = mean(Cs), d = sd(Cs);
    const rsd = T.length > 1 ? fmtN((d / m) * 100, 2) + '%' : '—';
    return `<article class="hcard" style="--mc:${mod.ink};--tint:${mod.tint}">
      <header><span class="mc-ic sm">${labIcon(mod.id)}</span><div><b>${esc(mod.title)}</b><small>${esc(an.name)} · ${esc(LEVELS[s.lv].name)}</small></div></header>
      <table><thead><tr><th>#</th><th>V titran (mL)</th><th>C (M)</th></tr></thead>
      <tbody>${T.map(t => `<tr><td>${t.no}</td><td>${fmtN(t.dV)}</td><td>${fmtN(t.C, 4)}</td></tr>`).join('')}</tbody></table>
      <div class="hc-foot">
        <div class="duplo"><small>Rata-rata</small><b>${fmtN(m, 4)} M</b></div>
        <div class="duplo"><small>RSD</small><b class="ok">${rsd}</b></div>
        <a class="btn btn-outline btn-sm" href="#/titrasi/${s.sysId}" data-setlevel="${s.lv}">Buka</a>
      </div>
    </article>`;
  }).join('')}</div>`;
}

function theoryTab() {
  const steps = [
    ['fill', 'Isi buret', 'Klik botol titran atau tombol Isi buret. Buret terisi sampai dekat angka 0.'],
    ['pipette', 'Pipet sampel', 'Sampel dipipet ke erlenmeyer bersih, 25 mL atau 50 mL sesuai praktikum.'],
    ['indicator', 'Tambahkan indikator', 'Pilih indikator yang trayeknya memuat pH titik ekivalen.'],
    ['drop', 'Titrasi', 'Buka kran. Mendekati titik akhir, tambahkan tetes demi tetes sambil menggoyang labu.'],
    ['flag', 'Catat titik akhir', 'Saat warna berubah permanen, catat volume akhir. Ulangi sampai duplo atau triplo.'],
  ];
  return `<div class="page-head"><p class="eyebrow">Teori</p><h1>Dasar setiap praktikum</h1>
    <p class="lead">Reaksi, prinsip, dan rumus yang dipakai simulasi. Bisa dibaca tanpa internet.</p></div>
    <div class="tgrid">${MODULES.map(m => {
      const sys = SYSTEMS[m.id], an = sys.analytes[0];
      return `<article class="tcard" style="--mc:${m.ink};--tint:${m.tint}">
        <header><span class="mc-ic sm">${labIcon(m.id)}</span><h3>${esc(m.title)}</h3></header>
        <p class="rx">${sys.reaction(an)}</p><div class="theory">${sys.theory(an)}</div>
        <a class="btn btn-outline btn-sm" href="#/titrasi/${m.id}">Buka praktikum</a></article>`;
    }).join('')}</div>
    <section class="sec"><div class="sec-head"><h2>Langkah kerja umum</h2></div>
      <ol class="howto">${steps.map(([ic, t, d], i) => `<li><span class="how-n">${i + 1}</span><span class="how-ic">${icon(ic, 22)}</span><b>${t}</b><p>${d}</p></li>`).join('')}</ol></section>
    <section class="sec"><div class="sec-head"><h2>Pintasan keyboard</h2></div>
      <table class="keys"><tbody>
        <tr><td><kbd>Spasi</kbd></td><td>Tambah 1 tetes</td></tr>
        <tr><td><kbd>0</kbd> <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></td><td>Kran: tutup, tetes, pelan, deras</td></tr>
        <tr><td>tahan <kbd>G</kbd></td><td>Goyang erlenmeyer</td></tr>
        <tr><td><kbd>B</kbd> / <kbd>V</kbd></td><td>Fokus buret / seluruh meja</td></tr>
      </tbody></table></section>`;
}

function profileTab() {
  const n = sessions().length;
  const name = load('name', '');
  return `<div class="page-head"><p class="eyebrow">Profil</p><h1>Pengaturan di perangkat ini</h1>
    <p class="lead">Tidak ada akun dan tidak ada server. Semua pilihan di bawah hanya disimpan di browser ini.</p></div>
    <div class="pgrid">
      <article class="panel-card"><h3>Nama</h3><p class="muted">Dipakai untuk inisial di pojok kanan atas.</p>
        <label class="field"><input id="nameIn" type="text" maxlength="40" placeholder="Nama Anda" value="${esc(name)}"></label></article>
      <article class="panel-card">${levelPicker()}</article>
      <article class="panel-card"><h3>Tampilan meja bawaan</h3><p class="muted">Bisa diganti kapan saja dari dalam praktikum.</p>
        <div class="seg">${[['2d', '2D · ringan'], ['3d', '3D · bisa diputar']].map(([id, l]) => `<button class="${viewMode === id ? 'on' : ''}" data-view="${id}">${l}</button>`).join('')}</div></article>
      <article class="panel-card"><h3>Getar</h3><p class="muted">Getaran halus saat tetesan jatuh dan saat titik akhir dekat (HP Android).</p>
        <div class="seg">${[[true, 'Aktif'], [false, 'Mati']].map(([v, l]) => `<button class="${load('haptics', true) === v ? 'on' : ''}" data-haptics="${v}">${l}</button>`).join('')}</div></article>
      <article class="panel-card"><h3>Data praktikum</h3><p class="muted">${n} sesi tersimpan di perangkat ini.</p>
        <button class="btn btn-outline" data-wipe ${n ? '' : 'disabled'}>Hapus semua data</button></article>
      <article class="panel-card"><h3>Aplikasi</h3><p class="muted">${standalone() ? 'LaVi sudah terpasang di perangkat ini.' : 'Pasang LaVi agar bisa dibuka dari layar utama dan dipakai tanpa internet.'}</p>
        ${standalone() ? '' : `<button class="btn btn-outline" data-install>${icon('install', 18)} Instal aplikasi</button>`}</article>
    </div>`;
}

/* ---------------- shell ---------------- */
function avatar() {
  const n = load('name', '').trim();
  return `<a class="avatar" href="#/profil" title="Profil" aria-label="Profil">${n ? esc(n[0].toUpperCase()) : icon('user', 18)}</a>`;
}

const NAV = [...TABS, { id: 'profil', short: 'Profil', icon: 'user' }];
const navX = i => `${12.5 + i * 25}%`;
function bottomNav(tab) {
  const i = Math.max(0, NAV.findIndex(t => t.id === tab));
  const from = navPrev ?? i;
  return `<nav class="bottombar" aria-label="Navigasi" style="--x:${navX(from)}" data-to="${navX(i)}">
    <span class="bb-bubble">${icon(NAV[i].icon, 24)}</span>
    ${NAV.map((t, k) => `<a href="#/${t.id}" class="${k === i ? 'on' : ''}"><span>${icon(t.icon, 22)}</span>${t.short}</a>`).join('')}
  </nav>`;
}

function renderHome(tab) {
  const body = { riwayat: historyTab, teori: theoryTab, profil: profileTab }[tab]?.() ?? homeTab();
  app.innerHTML = `
  <div class="home">
    <header class="appbar"><div class="appbar-in">
      <a class="brand" href="#/"><img src="./icons/icon.svg" alt=""><span><b>LaVi</b><small>Lab Kimia Analisis Virtual</small></span></a>
      <nav class="toptabs">${TABS.map(t => `<a href="#/${t.id}" class="${t.id === tab ? 'on' : ''}">${icon(t.icon, 18)}${t.label}</a>`).join('')}</nav>
      <div class="appbar-end">${standalone() ? '' : `<button class="btn btn-outline btn-sm install" data-install>${icon('install', 18)} Instal aplikasi</button>`}${avatar()}</div>
    </div></header>
    <main class="content">${body}</main>
    <footer class="buildinfo">LaVi · versi <b>${esc(__APP_COMMIT__)}</b> · dibangun ${esc(new Date(__APP_BUILT__).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }))}</footer>
    ${bottomNav(tab)}
  </div>`;

  // slide the nav bubble from the previous tab to this one
  const nav = app.querySelector('.bottombar');
  requestAnimationFrame(() => requestAnimationFrame(() => nav.style.setProperty('--x', nav.dataset.to)));
  navPrev = Math.max(0, NAV.findIndex(t => t.id === tab));
  app.querySelectorAll('.bottombar a').forEach(a => a.addEventListener('click', () => buzz(6)));
  app.querySelectorAll('[data-haptics]').forEach(b => (b.onclick = () => { save('haptics', b.dataset.haptics === 'true'); buzz(20); renderHome(tab); }));
  app.querySelectorAll('input[name="lv"]').forEach(r => (r.onchange = () => { level = r.value; save('level', level); renderHome(tab); }));
  app.querySelectorAll('[data-view]').forEach(b => (b.onclick = () => { viewMode = b.dataset.view; save('viewMode', viewMode); renderHome(tab); }));
  app.querySelectorAll('[data-setlevel]').forEach(a => a.addEventListener('click', () => { level = a.dataset.setlevel; save('level', level); }));
  app.querySelectorAll('[data-install]').forEach(b => (b.onclick = install));
  app.querySelectorAll('[data-filter]').forEach(b => (b.onclick = () => { filter = b.dataset.filter; applyFilter(); }));
  applyFilter();
  playOnView(app);
  const nameIn = app.querySelector('#nameIn');
  if (nameIn) nameIn.onchange = () => { save('name', nameIn.value.trim()); app.querySelector('.avatar').outerHTML = avatar(); };
  const wipe = app.querySelector('[data-wipe]');
  if (wipe) wipe.onclick = () => modal({
    title: 'Hapus semua data praktikum?',
    body: '<p>Semua ulangan dan hasil titrasi di perangkat ini akan dihapus. Unduh CSV dulu jika masih diperlukan.</p>',
    actions: [{ label: 'Batal' }, { label: 'Hapus', primary: true, onClick: () => { sessions().forEach(s => remove(s.key)); toast('Data praktikum dihapus.', 'ok'); renderHome(tab); } }],
  });
}

function applyFilter() {
  app.querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('on', b.dataset.filter === filter));
  app.querySelectorAll('.mcard,.scard').forEach(c => (c.hidden = filter !== 'semua' && c.dataset.group !== filter));
  const any = [...app.querySelectorAll('.scard')].some(c => !c.hidden);
  const lbl = app.querySelector('.soon-label');
  if (lbl) lbl.hidden = !any;
}

function route() {
  current?.dispose();
  current = null;
  window.scrollTo(0, 0);
  const [, kind, id] = location.hash.replace(/^#\/?/, '#/').split('/');
  if (kind === 'titrasi' && SYSTEMS[id]) {
    document.body.classList.add('in-lab');
    current = mountTitration(app, {
      level, systemId: id, viewMode,
      onExit: () => (location.hash = '#/'),
      onViewModeChange: m => { viewMode = m; save('viewMode', m); },
    });
  } else {
    document.body.classList.remove('in-lab');
    const tab = kind === 'bantuan' ? 'teori' : ['riwayat', 'teori', 'profil'].includes(kind) ? kind : '';
    renderHome(tab);
  }
}

window.addEventListener('hashchange', route);
route();

// Launch splash (index.html): keep it briefly so it reads as an app start, then fade it out.
const splash = document.getElementById('splash');
if (splash) {
  setTimeout(() => { splash.classList.add('out'); setTimeout(() => splash.remove(), 450); }, Math.max(0, 1100 - performance.now()));
}
