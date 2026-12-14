// Minimal canvas line chart for titration curves.
function niceStep(range, target = 6) {
  const raw = range / target, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
  return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
}

export class Chart {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
  }

  /**
   * opts: { xMax, yMin, yMax, xLabel, yLabel, yDec,
   *         series: [{ points: [[x,y]], color, width, dash }], vlines: [{ x, color, label }] }
   */
  draw(o) {
    const c = this.c, ctx = this.ctx, dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, hgt = c.clientHeight;
    if (!w || !hgt) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hgt * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(hgt * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    const P = { l: 40, r: 10, t: 10, b: 30 };
    const pw = w - P.l - P.r, ph = hgt - P.t - P.b;
    const X = x => P.l + (x / o.xMax) * pw;
    const Y = y => P.t + ph - ((y - o.yMin) / (o.yMax - o.yMin)) * ph;

    ctx.font = '500 11px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#8a8296';
    ctx.strokeStyle = '#f0eae0';
    ctx.lineWidth = 1;
    const xs = niceStep(o.xMax), ys = niceStep(o.yMax - o.yMin, 5);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let x = 0; x <= o.xMax + 1e-9; x += xs) {
      ctx.beginPath(); ctx.moveTo(X(x), P.t); ctx.lineTo(X(x), P.t + ph); ctx.stroke();
      ctx.fillText(String(+x.toFixed(2)).replace('.', ','), X(x), P.t + ph + 4);
    }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (let y = Math.ceil(o.yMin / ys) * ys; y <= o.yMax + 1e-9; y += ys) {
      ctx.beginPath(); ctx.moveTo(P.l, Y(y)); ctx.lineTo(P.l + pw, Y(y)); ctx.stroke();
      ctx.fillText(String(+y.toFixed(2)).replace('.', ','), P.l - 5, Y(y));
    }
    ctx.strokeStyle = '#d9d0c2';
    ctx.beginPath(); ctx.moveTo(P.l, P.t + ph + 0.5); ctx.lineTo(P.l + pw, P.t + ph + 0.5); ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(o.xLabel, P.l + pw / 2, hgt);
    ctx.save(); ctx.translate(11, P.t + ph / 2); ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'middle'; ctx.fillText(o.yLabel, 0, 0); ctx.restore();

    ctx.save();
    ctx.beginPath(); ctx.rect(P.l, P.t, pw, ph); ctx.clip();
    for (const s of o.series || []) {
      if (!s.points.length) continue;
      const trace = () => { ctx.beginPath(); s.points.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)))); };
      if (s.fill && s.points.length > 1) {
        // soft gradient area under the curve
        trace();
        ctx.lineTo(X(s.points[s.points.length - 1][0]), P.t + ph);
        ctx.lineTo(X(s.points[0][0]), P.t + ph);
        ctx.closePath();
        const g = ctx.createLinearGradient(0, P.t, 0, P.t + ph);
        g.addColorStop(0, s.fill); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.fill();
      }
      ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 2; ctx.setLineDash(s.dash || []);
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      trace();
      ctx.stroke();
      if (s.dot) {
        const [x, y] = s.points[s.points.length - 1];
        ctx.fillStyle = s.color; ctx.globalAlpha = 0.18;
        ctx.beginPath(); ctx.arc(X(x), Y(y), 9, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(X(x), Y(y), 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(X(x), Y(y), 1.8, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.setLineDash([]);
    for (const v of o.vlines || []) {
      ctx.strokeStyle = v.color; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(X(v.x), P.t); ctx.lineTo(X(v.x), P.t + ph); ctx.stroke();
      ctx.setLineDash([]);
      if (v.label) { ctx.fillStyle = v.color; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(v.label, X(v.x) + 3, P.t + 3); }
    }
    ctx.restore();
  }
}
