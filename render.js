/* render.js : rendu du monde (caméra torique, créatures, décor) et dessin du cerveau. */
(() => {
  const P = window.Petri = window.Petri || {};
  const { W, H, SPECIES, wrap } = PetriSim;
  const TAU = Math.PI * 2;

  // Couleur d'une créature, mise en cache par espèce et teinte
  const colCache = [];
  function colorOf(sp, hue) {
    const h = Math.round(hue);
    const k = sp * 128 + Math.max(0, Math.min(127, h + 64));
    // teintes de colorant (fuchsine, malachite, méthylène) : foncées pour ressortir sur la gélose
    return colCache[k] || (colCache[k] = `hsl(${SPECIES[sp].baseHue + h},${sp === 2 ? 58 : 78}%,${sp === 0 ? 30 : 41}%)`);
  }
  P.colorOf = colorOf;

  // Silhouettes en coordonnées unitaires, nez vers +x (échelle = gène de taille)
  const SHAPES = [
    // herbivore : goutte arrondie
    g => { g.moveTo(1.5, 0); g.quadraticCurveTo(.2, 1.1, -1, .55); g.lineTo(-.55, 0); g.lineTo(-1, -.55); g.quadraticCurveTo(.2, -1.1, 1.5, 0); },
    // prédateur : pointe de flèche
    g => { g.moveTo(2.1, 0); g.lineTo(-.2, .95); g.lineTo(-1.3, .6); g.lineTo(-.7, 0); g.lineTo(-1.3, -.6); g.lineTo(-.2, -.95); },
    // charognard : ailes déployées, queue courte
    g => { g.moveTo(1.2, 0); g.quadraticCurveTo(.5, .5, -.2, 1.55); g.quadraticCurveTo(-.5, .6, -1.2, .4); g.lineTo(-.8, 0);
           g.lineTo(-1.2, -.4); g.quadraticCurveTo(-.5, -.6, -.2, -1.55); g.quadraticCurveTo(.5, -.5, 1.2, 0); },
  ];

  // Gélose teintée par la saison : pâle et froide, ambrée, dorée et chaude
  const BG_COLD = [221, 217, 193], BG_BASE = [234, 208, 148], BG_WARM = [231, 186, 104];
  const INK = '#1b2a3a';

  class Renderer {
    constructor(cv, sim) {
      this.cv = cv; this.g = cv.getContext('2d'); this.sim = sim;
      this.cam = { x: W / 2, y: H / 2, z: 1 };
      this.rel = 1; this.fit = 1; this.cw = 0; this.ch = 0; this.d = 1;
      this.opts = { trails: false, zones: true, visionAll: false, quality: 'normal' };
      this.selected = null; this.cursor = null; this.needClear = true;
      this.prev = { x: 0, y: 0, z: 0, w: 0, h: 0 };
      this.bgKey = ''; this.bgRGB = 'rgb(234,208,148)'; this.bgFade = 'rgba(234,208,148,.22)';
    }

    // Adapte le canvas à son conteneur (zoom relatif conservé)
    resize() {
      const p = this.cv.parentElement, cw = p.clientWidth, ch = p.clientHeight;
      if (!cw || !ch) return;
      const q = this.opts.quality;
      const d = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'low' ? 1 : 1.5);
      this.cw = cw; this.ch = ch; this.d = d;
      this.cv.width = Math.round(cw * d); this.cv.height = Math.round(ch * d);
      this.fit = Math.min(cw / W, ch / H) * 0.95;
      this.cam.z = this.rel * this.fit;
      this.needClear = true;
    }
    setRel(r) { this.rel = Math.max(0.5, Math.min(16, r)); this.cam.z = this.rel * this.fit; }
    resetView() { this.cam.x = W / 2; this.cam.y = H / 2; this.setRel(1); }
    norm() { const c = this.cam; c.x = ((c.x % W) + W) % W; c.y = ((c.y % H) + H) % H; }
    // Écran (px CSS dans le canvas) vers monde, ramené dans [0,W) x [0,H)
    toWorld(sx, sy) {
      const c = this.cam;
      let x = c.x + (sx - this.cw / 2) / c.z, y = c.y + (sy - this.ch / 2) / c.z;
      x = ((x % W) + W) % W; y = ((y % H) + H) % H;
      return { x, y };
    }
    // Zoom autour d'un point de l'écran
    zoomAt(sx, sy, f) {
      const c = this.cam;
      const wx = c.x + (sx - this.cw / 2) / c.z, wy = c.y + (sy - this.ch / 2) / c.z;
      this.setRel(this.rel * f);
      c.x = wx - (sx - this.cw / 2) / c.z; c.y = wy - (sy - this.ch / 2) / c.z;
      this.norm();
    }
    panBy(dx, dy) { this.cam.x -= dx / this.cam.z; this.cam.y -= dy / this.cam.z; this.norm(); }

    updateBg(season) {
      let c = BG_BASE;
      if (season && season.name != null) {
        const t = Math.max(0, Math.min(1, season.factor / 1.6));
        const a = t < .5 ? BG_COLD : BG_BASE, b = t < .5 ? BG_BASE : BG_WARM, u = t < .5 ? t * 2 : (t - .5) * 2;
        c = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
      }
      const r = Math.round(c[0]), gg = Math.round(c[1]), b = Math.round(c[2]), key = r + ',' + gg + ',' + b;
      if (key !== this.bgKey) {
        this.bgKey = key; this.bgRGB = `rgb(${key})`; this.bgFade = `rgba(${key},.2)`;
      }
    }

    draw(paused) {
      const { g, sim, cam, cw, ch, d, opts } = this;
      if (!cw) return;
      const z = cam.z, k = z * d, hi = opts.quality === 'high', low = opts.quality === 'low';
      this.updateBg(sim.season());

      // fond : fondu pour les traînées, sinon effacement complet
      const p = this.prev;
      const still = p.x === cam.x && p.y === cam.y && p.z === z && p.w === cw && p.h === ch;
      p.x = cam.x; p.y = cam.y; p.z = z; p.w = cw; p.h = ch;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      if (opts.trails && !paused && still && !this.needClear) g.fillStyle = this.bgFade;
      else { g.fillStyle = this.bgRGB; this.needClear = false; }
      g.fillRect(0, 0, this.cv.width, this.cv.height);

      const halfW = cw / (2 * z), halfH = ch / (2 * z);
      const i0 = Math.floor((cam.x - halfW) / W), i1 = Math.floor((cam.x + halfW) / W);
      const j0 = Math.floor((cam.y - halfH) / H), j1 = Math.floor((cam.y + halfH) / H);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.drawCopy(i * W, j * H, halfW, halfH, k, z, hi, low, paused);

      this.drawSelection(k, z);

      // pinceau sous la souris
      const cur = this.cursor;
      if (cur) {
        g.setTransform(d, 0, 0, d, 0, 0);
        g.globalCompositeOperation = 'source-over';
        g.strokeStyle = 'rgba(27,42,58,.7)'; g.lineWidth = 1.2; g.setLineDash([4, 4]);
        g.beginPath(); g.arc(cur.sx, cur.sy, Math.max(3, cur.r * z), 0, TAU); g.stroke(); g.setLineDash([]);
      }
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    }

    // Dessine une copie du monde décalée de (ox, oy) : le monde est un tore
    drawCopy(ox, oy, halfW, halfH, k, z, hi, low, paused) {
      const { g, sim, cam, cw, ch, d, opts } = this;
      g.setTransform(k, 0, 0, k, (ox - cam.x) * k + cw * d / 2, (oy - cam.y) * k + ch * d / 2);
      const m = 30;
      const x0 = cam.x - halfW - ox - m, x1 = cam.x + halfW - ox + m, y0 = cam.y - halfH - oy - m, y1 = cam.y + halfH - oy + m;
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;

      // zones fertiles : gélose plus riche, cerclée au crayon
      if (opts.zones) {
        const a = opts.trails ? .02 : .07;
        g.fillStyle = `rgba(176,112,18,${a})`;
        g.strokeStyle = 'rgba(122,78,12,.35)'; g.lineWidth = 1 / z;
        for (const zn of sim.zones) {
          if (zn.x + zn.r < x0 || zn.x - zn.r > x1 || zn.y + zn.r < y0 || zn.y - zn.r > y1) continue;
          g.beginPath(); g.arc(zn.x, zn.y, zn.r, 0, TAU); g.fill();
          g.beginPath(); g.arc(zn.x, zn.y, zn.r * .6, 0, TAU); g.fill();
          g.setLineDash([5 / z, 5 / z]);
          g.beginPath(); g.arc(zn.x, zn.y, zn.r, 0, TAU); g.stroke();
          g.setLineDash([]);
        }
      }
      // murs : lamelles de verre posées sur la gélose
      for (const o of sim.obs) {
        if (o.x + o.r < x0 || o.x - o.r > x1 || o.y + o.r < y0 || o.y - o.r > y1) continue;
        g.beginPath(); g.arc(o.x, o.y, o.r, 0, TAU);
        g.fillStyle = 'rgba(196,212,214,.88)'; g.fill();
        g.lineWidth = 1.6; g.strokeStyle = '#5c6e78'; g.stroke();
      }
      // carcasses : taches sombres, taille selon l'énergie restante
      for (const c of sim.meat) {
        if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue;
        const r = Math.max(2, Math.min(7, 1.8 + Math.sqrt(Math.max(0, c.e)) * .32));
        g.beginPath(); g.arc(c.x, c.y, r, 0, TAU);
        g.fillStyle = 'rgba(92,40,22,.85)'; g.fill();
        g.lineWidth = 1; g.strokeStyle = 'rgba(60,24,12,.9)'; g.stroke();
      }
      // plantes : petites colonies blanches cerclées
      const fr = Math.max(2.2, 1.6 / z);
      if (hi) {
        g.fillStyle = 'rgba(255,248,224,.35)'; g.beginPath();
        for (const f of sim.food) {
          if (f.x < x0 || f.x > x1 || f.y < y0 || f.y > y1) continue;
          g.moveTo(f.x + 6, f.y); g.arc(f.x, f.y, 6, 0, TAU);
        }
        g.fill();
      }
      g.fillStyle = '#fffaea'; g.beginPath();
      for (const f of sim.food) {
        if (f.x < x0 || f.x > x1 || f.y < y0 || f.y > y1) continue;
        g.moveTo(f.x + fr, f.y); g.arc(f.x, f.y, fr, 0, TAU);
      }
      g.fill();
      if (!low) { g.strokeStyle = 'rgba(140,96,20,.55)'; g.lineWidth = .8 / Math.max(1, z * .6); g.stroke(); }

      // vision de toutes les créatures (option)
      const cs = sim.cs;
      if (opts.visionAll) {
        g.globalCompositeOperation = 'source-over'; g.lineWidth = 1 / z;
        for (let s = 0; s < 3; s++) {
          g.strokeStyle = s === 0 ? 'rgba(15,127,98,.18)' : s === 1 ? 'rgba(200,23,93,.18)' : 'rgba(47,85,176,.18)';
          g.beginPath();
          for (const c of cs) {
            if (c.sp !== s || c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue;
            if (c.g.fov < 359.5) { const half = c.g.fov * Math.PI / 360; g.moveTo(c.x, c.y); g.arc(c.x, c.y, c.g.vision, c.a - half, c.a + half); g.closePath(); }
            else { g.moveTo(c.x + c.g.vision, c.y); g.arc(c.x, c.y, c.g.vision, 0, TAU); }
          }
          g.stroke();
        }
      }

      // créatures : matrice posée directement, sans save/restore ; « multiply » = colorant sur gélose
      if (!low) g.globalCompositeOperation = 'multiply';
      const baseX = (ox - cam.x) * k + cw * d / 2, baseY = (oy - cam.y) * k + ch * d / 2;
      const minS = 2.4 / z;
      for (let n = 0; n < cs.length; n++) {
        const c = cs[n];
        if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue;
        const s = Math.max(c.g.size, minS), cos = Math.cos(c.a) * k * s, sin = Math.sin(c.a) * k * s;
        g.setTransform(cos, sin, -sin, cos, baseX + c.x * k, baseY + c.y * k);
        const col = colorOf(c.sp, c.g.hue);
        const br = Math.min(1, .5 + c.energy / 220);
        if (hi) {
          g.globalAlpha = .09 * br; g.fillStyle = col;
          g.beginPath(); g.arc(0, 0, 2.8, 0, TAU); g.fill();
        }
        g.globalAlpha = br; g.fillStyle = col;
        g.beginPath(); SHAPES[c.sp](g); g.closePath(); g.fill();
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';

      // copies voisines : voile sombre pour garder l'identité de la boîte
      g.setTransform(k, 0, 0, k, baseX, baseY);
      if (ox !== 0 || oy !== 0) { g.fillStyle = 'rgba(214,221,219,.62)'; g.fillRect(0, 0, W, H); }
      g.strokeStyle = 'rgba(27,42,58,.45)'; g.lineWidth = 1.5 / z; g.strokeRect(0, 0, W, H);
    }

    // Créature sélectionnée : vision, cible, danger, anneau (à la copie la plus proche de la caméra)
    drawSelection(k, z) {
      const c = this.selected;
      if (!c || c.dead) return;
      const { g, cam, cw, ch, d } = this;
      g.setTransform(k, 0, 0, k, -cam.x * k + cw * d / 2, -cam.y * k + ch * d / 2);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      const sx = cam.x + wrap(c.x - cam.x, W), sy = cam.y + wrap(c.y - cam.y, H);
      g.lineWidth = 1.3 / z;
      g.setLineDash([6 / z, 7 / z]); g.strokeStyle = 'rgba(27,42,58,.55)';
      g.beginPath();
      if (c.g.fov < 359.5) {   // champ de vision réduit : un cône devant la créature
        const half = c.g.fov * Math.PI / 360;
        g.moveTo(sx, sy); g.arc(sx, sy, c.g.vision, c.a - half, c.a + half); g.closePath();
      } else g.arc(sx, sy, c.g.vision, 0, TAU);
      g.stroke(); g.setLineDash([]);
      if (c.hasT) {
        const tx = sx + wrap(c.tx - c.x, W), ty = sy + wrap(c.ty - c.y, H);
        g.strokeStyle = 'rgba(27,42,58,.85)';
        g.beginPath(); g.moveTo(sx, sy); g.lineTo(tx, ty); g.stroke();
        g.fillStyle = INK; g.beginPath(); g.arc(tx, ty, 3 / z + 1, 0, TAU); g.fill();
      }
      if (c.hasThr) {
        const tx = sx + wrap(c.thx - c.x, W), ty = sy + wrap(c.thy - c.y, H);
        g.strokeStyle = 'rgba(200,23,93,.9)';
        g.beginPath(); g.moveTo(sx, sy); g.lineTo(tx, ty); g.stroke();
        g.fillStyle = '#c8175d'; g.beginPath(); g.arc(tx, ty, 3 / z + 1, 0, TAU); g.fill();
      }
      g.lineWidth = 2 / z; g.strokeStyle = INK;
      g.beginPath(); g.arc(sx, sy, Math.max(c.g.size * 2.2 + 3, 8 / z), 0, TAU); g.stroke();
    }
  }
  P.Renderer = Renderer;

  /* ---------- cerveau en direct ---------- */
  /* Dessine n'importe quel réseau (forme libre). net = forme compilée (PetriSim.compile), w = poids,
     layers = valeurs des neurones (facultatif : tableau de Float32Array, une par couche).
     opts : { font, labels (true), radius (5.5), minW (0.02 : liens plus faibles cachés), selected: [{layer, idx}],
              link: { a: {layer, idx}, b: {layer, idx} } (lien mis en valeur) }.
     Renvoie la mise en page { xs: [x de chaque couche], ys: [[y des neurones de chaque couche]], r } pour les clics. */
  P.drawNet = function (cv, net, w_, layers, opts) {
    const s = P.prep(cv); if (!s || !net) return null;
    const o = Object.assign({ font: '12px Bahnschrift,"Segoe UI",sans-serif', labels: true, radius: 5.5, minW: 0.02, selected: [], link: null }, opts || {});
    const { g, w, h } = s, sizes = net.sizes, nC = sizes.length, sh = net.shape;
    const inL = sh.inputs.map(k => PetriSim.SENSORS.find(x => x.key === k).label), outL = sh.outputs.map(k => PetriSim.OUTPUTS.find(x => x.key === k).label);
    g.font = o.font;
    let inW = 0, outW = 0;
    if (o.labels) { for (const l of inL) inW = Math.max(inW, g.measureText(l).width); for (const l of outL) outW = Math.max(outW, g.measureText(l).width); }
    const T = 12, x0 = 10 + (o.labels ? inW + 14 : 0), x1 = w - 10 - (o.labels ? outW + 14 : 0);
    const xs = sizes.map((_, L) => nC === 1 ? x0 : x0 + (x1 - x0) * L / (nC - 1));
    const ys = sizes.map(n => { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = n === 1 ? h / 2 : T + (h - 2 * T) * i / (n - 1); return a; });
    const act = (L, i) => layers && layers[L] ? layers[L][i] : 0;
    const link = (x1, y1, x2, y2, wt, a) => {
      const al = Math.min(.85, .05 + Math.abs(wt) * .1 + Math.abs(wt * a) * .5);
      g.strokeStyle = wt > 0 ? `rgba(15,127,98,${al})` : `rgba(200,23,93,${al})`;
      g.lineWidth = Math.min(3.5, .4 + Math.abs(wt) * .9);
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    };
    for (let L = 0; L < net.nL; L++) {
      const nI = sizes[L], nO = sizes[L + 1], off = net.wOff[L];
      for (let j = 0; j < nO; j++) for (let i = 0; i < nI; i++) {
        const wt = w_[off + j * nI + i];
        if (Math.abs(wt) >= o.minW) link(xs[L], ys[L][i], xs[L + 1], ys[L + 1][j], wt, act(L, i));
      }
    }
    if (o.link) {
      const a = o.link.a, b = o.link.b, p = { x: xs[a.layer], y: ys[a.layer][a.idx] }, q = { x: xs[b.layer], y: ys[b.layer][b.idx] };
      if (p.y !== undefined && q.y !== undefined) {
        const wt = b.layer === a.layer + 1 ? w_[net.wOff[a.layer] + b.idx * sizes[a.layer] + a.idx] : 0;
        g.lineCap = 'round'; g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
        g.strokeStyle = Math.abs(wt) < 0.02 ? '#1b2a3a' : wt > 0 ? '#0f7f62' : '#c8175d'; g.lineWidth = 3; g.setLineDash(Math.abs(wt) < 0.02 ? [3, 3] : []);
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); g.setLineDash([]); g.lineCap = 'butt';
      }
    }
    const r = o.radius;
    g.textBaseline = 'middle';
    for (let L = 0; L < nC; L++) for (let i = 0; i < sizes[L]; i++) {
      const x = xs[L], y = ys[L][i], v = Math.max(-1, Math.min(1, act(L, i)));
      const chosen = o.selected.some(m => m.layer === L && m.idx === i);
      g.beginPath(); g.arc(x, y, r, 0, TAU);
      g.fillStyle = '#f7f8f6'; g.fill();
      g.fillStyle = v >= 0 ? `rgba(15,127,98,${.06 + v * .94})` : `rgba(200,23,93,${.06 - v * .94})`;
      g.fill(); g.strokeStyle = '#1b2a3a'; g.lineWidth = chosen ? 2.2 : 1; g.stroke();
      if (!o.labels) continue;
      if (L === 0) { g.textAlign = 'right'; g.fillStyle = chosen || Math.abs(v) > .4 ? '#1b2a3a' : '#7d8b93'; g.fillText(inL[i], x - r - 6, y); }
      else if (L === nC - 1) { g.textAlign = 'left'; g.fillStyle = chosen || Math.abs(v) > .4 ? '#1b2a3a' : '#7d8b93'; g.fillText(outL[i], x + r + 6, y); }
    }
    return { xs, ys, r, w, h };
  };
  P.drawBrain = function (cv, c) {
    if (!c) return;
    P.drawNet(cv, c.net || PetriSim.compile(PetriSim.LEGACY_SHAPE), c.w, c.layers || [c.inp, c.hid, c.out]);
  };
})();
