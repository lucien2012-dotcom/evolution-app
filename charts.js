/* charts.js : graphiques légers sur canvas (courbes avec survol, histogramme). */
(() => {
  const P = window.Petri = window.Petri || {};
  const FONT = '12px Bahnschrift,"Segoe UI",sans-serif';

  // Temps simulé lisible (60 pas = 1 seconde)
  P.fmtTime = t => {
    const s = Math.round(t / 60);
    if (s < 120) return s + ' s';
    const m = Math.floor(s / 60), r = s % 60;
    return m + ' min ' + (r < 10 ? '0' : '') + r;
  };

  // Prépare un canvas à la taille CSS et à la densité de pixels ; null si caché
  P.prep = cv => {
    const r = cv.getBoundingClientRect();
    const w = Math.round(r.width), h = Math.round(r.height);
    if (!w || !h) return null;
    const d = Math.min(window.devicePixelRatio || 1, 2);
    if (cv._w !== w || cv._h !== h || cv._d !== d) {
      cv.width = Math.round(w * d); cv.height = Math.round(h * d);
      cv._w = w; cv._h = h; cv._d = d;
    }
    const g = cv.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    return { g, w, h };
  };

  // Couleurs des bandes de saison : du froid (bleu) au chaud (jaune)
  const BAND = [];
  for (let b = 0; b < 6; b++) {
    const t = b / 5;
    BAND.push(`rgba(${Math.round(47 + 170 * t)},${Math.round(95 + 50 * t)},${Math.round(190 - 160 * t)},${(.07 + .05 * t).toFixed(3)})`);
  }

  // Infobulle dessinée dans le canvas
  function tooltip(g, w, h, x, y, head, rows) {
    g.font = FONT;
    let tw = g.measureText(head).width;
    for (const r of rows) tw = Math.max(tw, g.measureText(r.text).width + 14);
    const bw = tw + 18, bh = 20 + rows.length * 15;
    let bx = x + 12;
    if (bx + bw > w - 4) bx = x - 12 - bw;
    if (bx < 4) bx = 4;
    const by = Math.max(4, Math.min(h - bh - 4, y - bh / 2));
    g.fillStyle = 'rgba(27,42,58,.96)'; g.strokeStyle = '#1b2a3a'; g.lineWidth = 1;
    g.beginPath(); g.rect(bx + .5, by + .5, bw, bh); g.fill(); g.stroke();
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillStyle = '#b7c3c9'; g.fillText(head, bx + 8, by + 10);
    rows.forEach((r, i) => {
      const yy = by + 26 + i * 15;
      g.fillStyle = r.color; g.fillRect(bx + 8, yy - 4, 8, 8);
      g.fillStyle = '#f4f6f5'; g.fillText(r.text, bx + 22, yy);
    });
  }

  /* ---------- courbes ----------
     modèle : { xs:[t], series:[{name,color,vals,raw?,fmt?,dash?}], bands?:[facteur], yMax, yLabels?:[bas,haut], note?(i) } */
  class Chart {
    constructor(cv, o = {}) {
      this.cv = cv; this.o = o; this.m = null; this.hover = -1; this.hx = 0; this.hy = 0;
      cv.addEventListener('pointermove', e => {
        if (!this.m) return;
        const r = cv.getBoundingClientRect();
        this.hx = e.clientX - r.left; this.hy = e.clientY - r.top;
        this.hover = this.indexAt(this.hx, r.width);
        this.draw();
      });
      cv.addEventListener('pointerleave', () => { this.hover = -1; this.draw(); });
    }
    indexAt(x, w) {
      const n = this.m.xs.length;
      if (n < 2) return -1;
      const L = 36, R = 8;
      if (x < L - 6 || x > w - R + 6) return -1;
      return Math.max(0, Math.min(n - 1, Math.round((x - L) / (w - L - R) * (n - 1))));
    }
    set(m) { this.m = m; this.draw(); }
    draw() {
      const s = P.prep(this.cv); if (!s) return;
      const { g, w, h } = s, m = this.m;
      const L = 36, R = 8, T = 8, B = 18, pw = w - L - R, ph = h - T - B;
      g.font = FONT;
      if (!m || m.xs.length < 2) {
        g.fillStyle = '#5b6b76'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(this.o.empty || 'En attente de données…', w / 2, h / 2);
        return;
      }
      const n = m.xs.length, yMax = m.yMax || 1;
      const X = i => L + i / (n - 1) * pw, Y = v => T + ph - v / yMax * ph;

      // bandes de saison (regroupées par tranche de facteur)
      if (m.bands) {
        let start = 0, cur = -1;
        for (let i = 0; i <= n; i++) {
          const b = i < n ? Math.max(0, Math.min(5, Math.floor(m.bands[i] / 1.6 * 6))) : -2;
          if (b !== cur) {
            if (cur >= 0) { g.fillStyle = BAND[cur]; g.fillRect(X(start), T, Math.max(1, X(i - 1) - X(start) + pw / (n - 1)), ph); }
            start = i; cur = b;
          }
        }
      }
      // grille et axe vertical
      g.strokeStyle = '#d5dcda'; g.lineWidth = 1;
      g.beginPath();
      for (let i = 0; i <= 3; i++) { const y = Math.round(T + ph * i / 3) + .5; g.moveTo(L, y); g.lineTo(w - R, y); }
      g.stroke();
      g.fillStyle = '#5b6b76'; g.textAlign = 'right'; g.textBaseline = 'middle';
      const lab = m.yLabels || ['0', String(Math.round(yMax))];
      g.fillText(lab[1], L - 5, T + 4); g.fillText(lab[0], L - 5, T + ph - 2);
      // axe du temps
      g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillText(P.fmtTime(m.xs[0]), L, h - 4);
      g.textAlign = 'right'; g.fillText(P.fmtTime(m.xs[n - 1]), w - R, h - 4);

      // courbes (les valeurs NaN interrompent le trait)
      g.lineJoin = 'round'; g.lineCap = 'round';
      for (const sr of m.series) {
        g.beginPath(); let pen = false;
        for (let i = 0; i < n; i++) {
          const v = sr.vals[i];
          if (v !== v) { pen = false; continue; }
          if (pen) g.lineTo(X(i), Y(v)); else { g.moveTo(X(i), Y(v)); pen = true; }
        }
        g.strokeStyle = sr.color; g.lineWidth = sr.width || 2;
        g.setLineDash(sr.dash || []); g.stroke();
      }
      g.setLineDash([]);

      // survol : repère, points et valeurs
      const i = this.hover;
      if (i >= 0) {
        const x = Math.round(X(i)) + .5;
        g.strokeStyle = 'rgba(27,42,58,.4)'; g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke();
        const rows = [];
        for (const sr of m.series) {
          const v = sr.vals[i]; if (v !== v) continue;
          g.fillStyle = sr.color; g.beginPath(); g.arc(X(i), Y(v), 3, 0, 6.2832); g.fill();
          const raw = sr.raw ? sr.raw[i] : v;
          rows.push({ color: sr.color, text: sr.name + ' : ' + (sr.fmt ? sr.fmt(raw) : Math.round(raw)) });
        }
        if (m.note) { const t = m.note(i); if (t) rows.push({ color: '#b7c3c9', text: t }); }
        tooltip(g, w, h, x, this.hy, 'à ' + P.fmtTime(m.xs[i]), rows);
      }
    }
  }

  /* ---------- histogramme ----------
     modèle : { counts:[], lo, hi, mean, n, color, digits, label } */
  class Histogram {
    constructor(cv) {
      this.cv = cv; this.m = null; this.hover = -1; this.hx = 0; this.hy = 0;
      cv.addEventListener('pointermove', e => {
        if (!this.m) return;
        const r = cv.getBoundingClientRect();
        this.hx = e.clientX - r.left; this.hy = e.clientY - r.top;
        const L = 36, R = 8, nb = this.m.counts.length;
        const i = Math.floor((this.hx - L) / (r.width - L - R) * nb);
        this.hover = i >= 0 && i < nb ? i : -1;
        this.draw();
      });
      cv.addEventListener('pointerleave', () => { this.hover = -1; this.draw(); });
    }
    set(m) { this.m = m; this.draw(); }
    draw() {
      const s = P.prep(this.cv); if (!s) return;
      const { g, w, h } = s, m = this.m;
      const L = 36, R = 8, T = 8, B = 18, pw = w - L - R, ph = h - T - B;
      g.font = FONT;
      if (!m || !m.n) {
        g.fillStyle = '#5b6b76'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('Aucune créature vivante dans cette espèce.', w / 2, h / 2);
        return;
      }
      const nb = m.counts.length, bw = pw / nb;
      const max = Math.max(1, ...m.counts);
      g.strokeStyle = '#d5dcda'; g.beginPath(); g.moveTo(L, T + ph + .5); g.lineTo(w - R, T + ph + .5); g.stroke();
      g.fillStyle = '#5b6b76'; g.textAlign = 'right'; g.textBaseline = 'middle';
      g.fillText(String(max), L - 5, T + 4); g.fillText('0', L - 5, T + ph - 2);
      g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillText(m.lo.toFixed(m.digits), L, h - 4);
      g.textAlign = 'right'; g.fillText(m.hi.toFixed(m.digits), w - R, h - 4);
      for (let i = 0; i < nb; i++) {
        const bh = m.counts[i] / max * ph;
        g.globalAlpha = i === this.hover ? 1 : .75;
        g.fillStyle = m.color;
        g.fillRect(L + i * bw + 1, T + ph - bh, Math.max(1, bw - 2), bh);
      }
      g.globalAlpha = 1;
      // moyenne
      const mx = L + (m.mean - m.lo) / (m.hi - m.lo) * pw;
      g.strokeStyle = '#1b2a3a'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(mx, T); g.lineTo(mx, T + ph); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#1b2a3a'; g.textAlign = mx > w - 90 ? 'right' : 'left'; g.textBaseline = 'top';
      g.fillText('moyenne ' + m.mean.toFixed(m.digits), mx + (mx > w - 90 ? -4 : 4), T);
      if (this.hover >= 0) {
        const i = this.hover, a = m.lo + (m.hi - m.lo) * i / nb, b = m.lo + (m.hi - m.lo) * (i + 1) / nb;
        tooltip(g, w, h, L + (i + .5) * bw, this.hy, m.label,
          [{ color: m.color, text: a.toFixed(m.digits) + ' à ' + b.toFixed(m.digits) + ' : ' + m.counts[i] + (m.counts[i] > 1 ? ' créatures' : ' créature') }]);
      }
    }
  }

  P.Chart = Chart;
  P.Histogram = Histogram;
})();
