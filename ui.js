/* ui.js : interface de Pétri (boucle, outils, caméra, panneaux, sauvegardes, raccourcis). */
(() => {
  'use strict';
  const { Sim, W, H, SPECIES, GENES, PARAMS, wrap } = PetriSim;
  const P = window.Petri;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SEASON_COL = { 'printemps': '#5f9a2c', 'été': '#d99a1e', 'automne': '#b5541c', 'hiver': '#4a7fc0' };

  /* ---------- réglages d'interface mémorisés ---------- */
  const PREF_KEY = 'petri.prefs.v2';
  const prefs = Object.assign({
    trails: false, zones: true, visionAll: false, quality: 'normal', autosave: true,
    speed: 0, speedVal: 1, brush: 30, tool: 'look', tab: 'sim', sp: 0, gene: 'speed', win: 'short',
    saveName: 'ma-colonie', params: {}, open: {},
  }, (() => { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch (e) { return {}; } })());
  let prefTimer = 0;
  function savePrefs() {
    clearTimeout(prefTimer);
    prefTimer = setTimeout(() => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* quota : sans gravité */ } }, 300);
  }

  /* ---------- notifications ---------- */
  function toast(msg, kind = 'info', ms = 3800) {
    const box = $('toasts'), el = document.createElement('div');
    el.className = 'toast ' + kind; el.textContent = msg;
    box.appendChild(el);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), reduced ? 0 : 320); }, ms);
  }

  /* ---------- monde ---------- */
  const sim = new Sim();
  for (const p of PARAMS) if (p.key in prefs.params) sim.params[p.key] = prefs.params[p.key];
  for (let i = 0; i < 120; i++) sim.tick();   // petit échauffement

  const cv = $('world');
  const view = new P.Renderer(cv, sim);
  Object.assign(view.opts, { trails: prefs.trails, zones: prefs.zones, visionAll: prefs.visionAll, quality: prefs.quality });

  let paused = false, speedVal = prefs.speedVal === 'max' ? 'max' : clamp(+prefs.speedVal || 1, 0.25, 50), tool = 'look', brush = prefs.brush;
  let selected = null, follow = false, zTarget = 0, dirty = true, simError = false;
  const SPEEDS = [1, 3, 8, 20, 'max'], SPEED_LABELS = ['×1', '×3', '×8', '×20', 'Max'];

  /* ---------- réglages du moteur (générés depuis PARAMS) ---------- */
  function fmtParam(p, v) {
    switch (p.unit) {
      case 'perSec': { const x = v * 60; return (x < 10 ? x.toFixed(1) : Math.round(x)) + ' / s'; }
      case 'pct': return Math.round(v * 100) + ' %';
      case 'int': return String(Math.round(v));
      case 'x': return '×' + (+(+v).toFixed(2));
      default: return String(+(+v).toFixed(3));
    }
  }
  const paramEls = {};
  function buildParams() {
    const box = $('params'); box.textContent = '';
    for (const p of PARAMS) {
      const lab = document.createElement('label');
      const input = document.createElement('input');
      if (p.type === 'bool') {
        lab.className = 'chk'; input.type = 'checkbox';
        lab.append(input, document.createTextNode(' ' + p.label));
        input.addEventListener('change', () => { sim.params[p.key] = input.checked; prefs.params[p.key] = input.checked; savePrefs(); });
        paramEls[p.key] = { input, p };
      } else {
        lab.className = 'sl';
        const name = document.createElement('span'), out = document.createElement('output');
        name.textContent = p.label;
        input.type = 'range'; input.min = p.min; input.max = p.max; input.step = p.step;
        lab.append(name, out, input);
        input.addEventListener('input', () => {
          const v = +input.value; sim.params[p.key] = v; prefs.params[p.key] = v; out.textContent = fmtParam(p, v); savePrefs();
        });
        paramEls[p.key] = { input, out, p };
      }
      box.appendChild(lab);
    }
    syncParams();
  }
  function syncParams() {
    for (const key in paramEls) {
      const e = paramEls[key], v = sim.params[key];
      if (e.p.type === 'bool') e.input.checked = !!v;
      else { e.input.value = v; e.out.textContent = fmtParam(e.p, +v); }
    }
  }

  /* ---------- transport ---------- */
  function setPaused(v) {
    paused = v; dirty = true;
    $('bPause').setAttribute('aria-pressed', v); $('bPause').textContent = v ? 'Reprendre' : 'Pause';
    $('bStep').disabled = !v; $('hPause').hidden = !v;
  }
  const SL_MIN = 0.25, SL_MAX = 50;
  const valToSl = v => Math.round(Math.log(clamp(v, SL_MIN, SL_MAX) / SL_MIN) / Math.log(SL_MAX / SL_MIN) * 100);
  const slToVal = s => { const v = SL_MIN * Math.pow(SL_MAX / SL_MIN, s / 100); return v > 1 ? Math.round(v * 2) / 2 : Math.round(v * 20) / 20; };
  const fmtSpeed = v => v === 'max' ? 'Max' : '×' + (+v.toFixed(2));
  function setSpeed(v) {
    speedVal = v; prefs.speedVal = v; savePrefs();
    document.querySelectorAll('#speeds button').forEach((b, k) => b.setAttribute('aria-pressed', SPEEDS[k] === v));
    $('speedSl').value = v === 'max' ? 100 : valToSl(v);
    $('speedSl').disabled = v === 'max';
    $('speedOut').textContent = fmtSpeed(v);
  }
  SPEED_LABELS.forEach((l, i) => {
    const b = document.createElement('button');
    b.textContent = l; b.title = 'Vitesse ' + l + ' (touche ' + (i + 1) + ')';
    b.addEventListener('click', () => setSpeed(SPEEDS[i]));
    $('speeds').appendChild(b);
  });
  $('speedSl').addEventListener('input', e => setSpeed(slToVal(+e.target.value)));
  function nudgeSpeed(f) { setSpeed(speedVal === 'max' ? 50 : clamp(slToVal(valToSl(speedVal * f)), SL_MIN, SL_MAX)); }
  $('bPause').addEventListener('click', () => setPaused(!paused));
  $('bStep').addEventListener('click', stepOnce);
  function stepOnce() { if (paused) { try { sim.tick(); } catch (e) { simFail(e); } dirty = true; hudNow(); } }
  function simFail(e) {
    if (simError) return;
    simError = true; setPaused(true);
    toast('Le moteur a rencontré une erreur (' + e.message + '). Lance un nouveau monde ou recharge une sauvegarde.', 'err', 8000);
  }

  /* ---------- outils ---------- */
  const HINTS = {
    look: 'Clique une créature pour l\'observer. Glisse dans le vide pour déplacer la vue, molette pour zoomer.',
    food: 'Clique ou glisse pour semer de la nourriture.',
    wall: 'Glisse pour poser des murs ronds. Les créatures doivent apprendre à les contourner.',
    zone: 'Clique pour tracer une zone fertile : la nourriture y pousse plus vite.',
    erase: 'Glisse pour effacer murs, nourriture, carcasses et zones.',
    h: 'Clique pour déposer un herbivore.', p: 'Clique pour déposer un prédateur.', s: 'Clique pour déposer un charognard.',
  };
  const SPAWN = { h: 0, p: 1, s: 2 };
  function setTool(t) {
    tool = t; prefs.tool = t; savePrefs();
    document.querySelectorAll('#tools .tool').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
    $('hint').textContent = HINTS[t];
    cv.classList.toggle('look', t === 'look');
    dirty = true;
  }
  document.querySelectorAll('#tools .tool').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
  function setBrush(v) {
    brush = clamp(Math.round(v), 6, 120); prefs.brush = brush; savePrefs();
    $('brush').value = brush; $('brushOut').textContent = brush;
  }
  $('brush').addEventListener('input', e => setBrush(+e.target.value));
  const cursorR = () => tool === 'wall' ? Math.max(6, brush * .45) : tool === 'zone' ? brush * 1.6 : SPAWN[tool] !== undefined ? 8 : brush;

  /* ---------- caméra et souris ---------- */
  const pointers = new Map();
  let gesture = null, lastPaint = null;
  const local = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const touchFollowOff = () => { if (follow) { follow = false; updateFollowBtn(); } zTarget = 0; };

  function paintAt(p, first) {
    const wp = view.toWorld(p.x, p.y);
    let gap = 0;
    if (tool === 'food') gap = brush * .6;
    else if (tool === 'wall') gap = Math.max(6, brush * .45) * 1.1;
    else if (tool === 'zone') gap = brush * 2.4;
    else if (tool === 'erase') gap = brush * .4;
    else gap = Math.max(26, brush * .8);
    if (!first && lastPaint && Math.hypot(wrap(wp.x - lastPaint.x, W), wrap(wp.y - lastPaint.y, H)) < gap) return;
    lastPaint = wp;
    const R = (v, L) => ((v % L) + L) % L;
    if (tool === 'food') {
      const n = Math.max(2, Math.round(brush / 5));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.2832, r = brush * Math.sqrt(Math.random());
        sim.addFood(R(wp.x + Math.cos(a) * r, W), R(wp.y + Math.sin(a) * r, H));
      }
    } else if (tool === 'wall') sim.addObstacle(wp.x, wp.y, Math.max(6, brush * .45));
    else if (tool === 'zone') sim.addZone(wp.x, wp.y, brush * 1.6);
    else if (tool === 'erase') sim.erase(wp.x, wp.y, brush);
    else if (SPAWN[tool] !== undefined) sim.spawn(SPAWN[tool], wp.x, wp.y, P.Brains.weightsFor());   // cerveau choisi dans le menu « Cerveau » (sinon celui d'origine)
    dirty = true;
  }

  cv.addEventListener('pointerdown', e => {
    cv.focus({ preventScroll: true });
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
    const p = local(e);
    pointers.set(e.pointerId, { x: p.x, y: p.y });
    e.preventDefault();
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      gesture = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
      return;
    }
    if (e.button === 1 || e.button === 2) gesture = { type: 'pan', sx: p.x, sy: p.y, moved: true };
    else if (tool === 'look') gesture = { type: 'look', sx: p.x, sy: p.y, moved: false };
    else { gesture = { type: 'paint' }; lastPaint = null; paintAt(p, true); }
  });
  cv.addEventListener('pointermove', e => {
    const p = local(e);
    view.cursor = (tool === 'look' || e.pointerType === 'touch') ? null : { sx: p.x, sy: p.y, r: cursorR() };
    dirty = true;
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = p.x - prev.x, dy = p.y - prev.y;
    prev.x = p.x; prev.y = p.y;
    if (!gesture) return;
    if (gesture.type === 'pinch' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      touchFollowOff();
      view.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / gesture.d);
      view.panBy(dx / 2, dy / 2);
      gesture.d = d;
    } else if (gesture.type === 'look' || gesture.type === 'pan') {
      if (!gesture.moved && Math.hypot(p.x - gesture.sx, p.y - gesture.sy) > 5) { gesture.moved = true; cv.classList.add('panning'); }
      if (gesture.moved) { touchFollowOff(); view.panBy(dx, dy); }
    } else if (gesture.type === 'paint') paintAt(p, false);
  });
  const endPointer = e => {
    pointers.delete(e.pointerId);
    if (gesture && gesture.type === 'look' && !gesture.moved && e.type === 'pointerup') {
      const wp = view.toWorld(gesture.sx, gesture.sy);
      const c = sim.pick(wp.x, wp.y, clamp(24 / view.cam.z, 12, 60));
      select(c, !!c);
    }
    if (!pointers.size) { gesture = null; cv.classList.remove('panning'); }
    else if (gesture && gesture.type === 'pinch') gesture = null;
    dirty = true;
  };
  cv.addEventListener('pointerup', endPointer);
  cv.addEventListener('pointercancel', endPointer);
  cv.addEventListener('pointerleave', () => { view.cursor = null; dirty = true; });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const r = cv.getBoundingClientRect(), px = e.deltaMode === 1 ? 16 : 1;
    zTarget = 0;
    view.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * px * .0015));
    dirty = true;
  }, { passive: false });

  $('bZoomIn').addEventListener('click', () => { zTarget = 0; view.zoomAt(view.cw / 2, view.ch / 2, 1.3); dirty = true; });
  $('bZoomOut').addEventListener('click', () => { zTarget = 0; view.zoomAt(view.cw / 2, view.ch / 2, 1 / 1.3); dirty = true; });
  $('bRecenter').addEventListener('click', recenter);
  function recenter() { follow = false; zTarget = 0; updateFollowBtn(); view.resetView(); view.needClear = true; dirty = true; }
  $('bFollow').addEventListener('click', toggleFollow);
  function toggleFollow() {
    if (!selected || selected.dead) { toast('Sélectionne d\'abord une créature vivante pour la suivre.', 'warn'); return; }
    follow = !follow; updateFollowBtn();
    if (follow && view.rel < 2.5) zTarget = 2.5;
    dirty = true;
  }
  function updateFollowBtn() {
    $('bFollow').setAttribute('aria-pressed', follow);
    $('bCreFollow').setAttribute('aria-pressed', follow);
    $('bCreFollow').textContent = follow ? 'Ne plus suivre' : 'Suivre';
  }
  function followStep() {
    if (!follow) return;
    const c = selected;
    if (!c || c.dead) {
      follow = false; updateFollowBtn();
      if (c) toast('La créature suivie est morte. Choisis un descendant ou le champion dans l\'onglet Créature.', 'info', 5000);
      return;
    }
    const cam = view.cam, k = reduced ? 1 : .2;
    cam.x += wrap(c.x - cam.x, W) * k; cam.y += wrap(c.y - cam.y, H) * k; view.norm();
    if (zTarget) {
      const diff = zTarget - view.rel;
      if (Math.abs(diff) < .01 || reduced) { view.setRel(zTarget); zTarget = 0; } else view.setRel(view.rel + diff * .12);
    }
    dirty = true;
  }
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => toast('Le navigateur refuse le plein écran.', 'warn'));
  }
  if (!document.documentElement.requestFullscreen) $('bFull').hidden = true;
  $('bFull').addEventListener('click', toggleFull);
  document.addEventListener('fullscreenchange', () => { view.resize(); dirty = true; });

  new ResizeObserver(() => { view.resize(); dirty = true; }).observe($('viewport'));

  /* ---------- sélection et fiche de créature ---------- */
  const GENE_COL = { speed: '#1b2a3a', vision: '#2f6fb8', size: '#c06a12', repro: '#4f8a1c' };
  const geneRows = [];
  (function buildGeneRows() {
    const box = $('cGenes');
    for (const gn of GENES) {
      const row = document.createElement('div'); row.className = 'gene';
      row.innerHTML = '<span>' + esc(gn.label) + '</span><div class="bar"><i></i></div><b></b>';
      box.appendChild(row);
      geneRows.push({ gn, bar: row.querySelector('i'), val: row.querySelector('b') });
    }
  })();
  const txt = (el, v) => { v = String(v); if (el.textContent !== v) el.textContent = v; };
  let ancSig = '';

  function select(c, goTab) {
    selected = c || null; view.selected = selected; ancSig = '';
    if (!selected) { follow = false; zTarget = 0; updateFollowBtn(); }
    $('brain').classList.remove('old');
    paintCre(true);
    if (selected && goTab) showTab('cre');
    dirty = true;
  }
  function paintCre(force) {
    const c = selected;
    $('creEmpty').hidden = !!c; $('creBody').hidden = !c;
    if (!c) return;
    const sp = SPECIES[c.sp];
    $('cDot').className = 'dot' + (c.sp === 1 ? ' pred' : c.sp === 2 ? ' scav' : '');
    const MEAL = ['plante', 'proie', 'carcasse'], MEAL_LBL = ['Plantes mangées', 'Proies mangées', 'Carcasses mangées'];
    $('cDot').style.setProperty('--c', P.colorOf(c.sp, c.g.hue));
    txt($('cName'), c.name); txt($('cSp'), sp.name);
    const dead = !!c.dead;
    $('cDead').hidden = !dead;
    $('brain').classList.toggle('old', dead);
    if (dead) {
      txt($('cDeadText'), 'Morte après ' + P.fmtTime(c.age) + '. Bilan : génération ' + c.gen + ', ' + c.kids + ' descendant' + (c.kids > 1 ? 's' : '') +
        ', ' + c.eaten + ' ' + MEAL[c.sp] + (c.eaten > 1 ? 's' : '') + ' mangée' + (c.eaten > 1 ? 's' : '') + '.');
    }
    $('bCreFollow').disabled = $('bClone').disabled = $('bKill').disabled = dead;
    const pct = clamp(c.energy / 300, 0, 1) * 100;
    $('eBar').style.width = pct.toFixed(0) + '%';
    txt($('eVal'), Math.round(c.energy));
    txt($('dGen'), c.gen); txt($('dAge'), P.fmtTime(c.age)); txt($('dKids'), c.kids); txt($('dEaten'), c.eaten); txt($('dEatenLbl'), MEAL_LBL[c.sp]);
    for (const r of geneRows) {
      const v = c.g[r.gn.key];
      r.bar.style.width = (clamp((v - r.gn.lo) / (r.gn.hi - r.gn.lo), 0, 1) * 100).toFixed(0) + '%';
      txt(r.val, v.toFixed(r.gn.digits));
    }
    paintAncestors(force);
  }
  function paintAncestors(force) {
    const c = selected;
    const list = sim.ancestors(c, 10);
    const sig = list.map(a => a.id + (a.alive ? 'v' : 'm')).join(',');
    if (!force && sig === ancSig) return;
    ancSig = sig;
    const ol = $('cAnc');
    if (!list.length) { ol.innerHTML = '<li><small>Fondatrice : aucun ancêtre connu.</small></li>'; return; }
    ol.innerHTML = list.map(a => '<li>' + (a.alive
      ? '<button class="link" data-id="' + a.id + '">' + esc(a.name) + '</button>'
      : '<span class="gone">' + esc(a.name) + '</span>') +
      '<small>génération ' + a.gen + ', ' + a.kids + ' descendant' + (a.kids > 1 ? 's' : '') +
      (a.alive ? '' : ', morte à ' + P.fmtTime(a.died || 0)) + '</small></li>').join('');
  }
  $('cAnc').addEventListener('click', e => {
    const b = e.target.closest('button[data-id]'); if (!b) return;
    const c = sim.byId(+b.dataset.id);
    if (c) select(c); else toast('Cet ancêtre est mort entre-temps.', 'warn');
  });
  $('bCreFollow').addEventListener('click', toggleFollow);
  $('bClone').addEventListener('click', () => {
    if (!selected || selected.dead) return;
    const n = sim.clone(selected, selected.x + 12, selected.y + 12);
    if (n) { select(n); toast('Clone créé : même cerveau, même lignée.'); }
  });
  $('bKill').addEventListener('click', () => {
    if (!selected || selected.dead) return;
    sim.kill(selected); follow = false; updateFollowBtn(); paintCre(true); dirty = true;
  });
  $('bToLab').addEventListener('click', () => {
    if (!selected) return;
    if (P.LabStore.draftFromCreature(selected)) { P.LabStore.showView('lab'); P.LabStore.showTab('design'); toast('Cerveau de ' + selected.name + ' copié dans l\'atelier.'); }
  });
  $('bDesc').addEventListener('click', () => {
    const c = selected; if (!c) return;
    const kid = sim.cs.find(x => x.pid === c.id) || sim.champion(c.sp, c.lin) || sim.champion(c.sp);
    if (kid) { select(kid); toast('Descendant sélectionné : ' + kid.name + '.'); }
    else toast('Plus aucun descendant vivant. Essaie le champion d\'une autre espèce.', 'warn');
  });
  function doChampion() {
    const c = sim.champion(prefs.sp);
    if (c) { select(c, true); toast('Champion : ' + c.name + ', ' + c.kids + ' descendants.'); }
    else toast('Aucune créature vivante dans cette espèce : choisis-en une autre dans l\'onglet Données.', 'warn');
  }
  $('bChampion').addEventListener('click', doChampion);
  $('bChampion2').addEventListener('click', doChampion);
  $('bChampion3').addEventListener('click', doChampion);

  /* ---------- onglets ---------- */
  let tab = prefs.tab;
  function showTab(name) {
    if (!document.getElementById('p-' + name)) name = 'sim';
    tab = name; prefs.tab = name; savePrefs();
    document.querySelectorAll('.tabs button').forEach(b => {
      const on = b.dataset.tab === name;
      b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1;
      $('p-' + b.dataset.tab).hidden = !on;
    });
    if (name === 'data') drawData(true);
    if (name === 'cre') paintCre(true);
    if (name === 'save') { refreshSaves(); paintAutoInfo(); }
  }
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('p-sim').parentElement.previousElementSibling.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const names = [...document.querySelectorAll('.tabs button')].map(b => b.dataset.tab);
    const i = (names.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1) + names.length) % names.length;
    showTab(names[i]); $('t-' + names[i]).focus();
  });
  // sections repliables mémorisées
  document.querySelectorAll('details.group').forEach(d => {
    const k = d.dataset.k;
    if (k in prefs.open) d.open = !!prefs.open[k];
    d.addEventListener('toggle', () => { prefs.open[k] = d.open; savePrefs(); if (d.open) drawData(true); });
  });

  /* ---------- données : graphiques ---------- */
  const popChart = new P.Chart($('cPop'), { empty: 'Les courbes apparaissent après quelques secondes.' });
  const genChart = new P.Chart($('cGen'));
  const histChart = new P.Histogram($('cHist'));
  const GENE_LINES = GENES.filter(g => g.key !== 'hue');

  function buildSpBtns() {
    const box = $('spBtns');
    SPECIES.forEach(s => {
      const b = document.createElement('button');
      b.dataset.sp = s.id;
      b.innerHTML = '<i class="dot' + (s.id === 1 ? ' pred' : s.id === 2 ? ' scav' : '') + '" style="--c:' + s.color + '"></i>' + esc(s.plural);
      b.addEventListener('click', () => { prefs.sp = s.id; savePrefs(); markSp(); drawData(true); });
      box.appendChild(b);
    });
    markSp();
  }
  function markSp() { document.querySelectorAll('#spBtns button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.sp === prefs.sp)); }
  function buildGeneSel() {
    $('genSel').innerHTML = GENES.map(g => '<option value="' + g.key + '">' + esc(g.label) + '</option>').join('');
    $('genSel').value = prefs.gene;
    $('genSel').addEventListener('change', () => { prefs.gene = $('genSel').value; savePrefs(); drawData(true); });
  }
  document.querySelectorAll('#popWin button').forEach(b => {
    b.addEventListener('click', () => { prefs.win = b.dataset.win; savePrefs(); markWin(); drawData(true); });
  });
  function markWin() { document.querySelectorAll('#popWin button').forEach(b => b.setAttribute('aria-pressed', b.dataset.win === prefs.win)); }

  // légendes (construites une fois, valeurs mises à jour)
  const popKeyEls = [], genKeyEls = [];
  (function buildKeys() {
    const pk = $('popKey');
    SPECIES.forEach(s => {
      const sp = document.createElement('span');
      sp.innerHTML = '<i class="dot' + (s.id === 1 ? ' pred' : s.id === 2 ? ' scav' : '') + '" style="--c:' + s.color + '"></i>' + esc(s.plural) + ' <b></b>';
      pk.appendChild(sp); popKeyEls.push(sp.querySelector('b'));
    });
    const f = document.createElement('span');
    f.innerHTML = '<i class="dot sq" style="--c:var(--food)"></i>Nourriture <b></b>'; pk.appendChild(f); popKeyEls.push(f.querySelector('b'));
    const gk = $('genKey');
    GENE_LINES.forEach(g => {
      const sp = document.createElement('span');
      sp.innerHTML = '<i class="dot sq" style="--c:' + GENE_COL[g.key] + '"></i>' + esc(g.label) + ' <b></b>';
      gk.appendChild(sp); genKeyEls.push(sp.querySelector('b'));
    });
  })();

  function drawData() {
    if (tab !== 'data') return;
    const hist = prefs.win === 'long' ? sim.histLong : sim.hist, n = hist.length;
    // populations
    const xs = new Array(n), bands = new Array(n), food = new Array(n);
    const sv = [new Array(n), new Array(n), new Array(n)];
    let yMax = 10, fMax = 1, sMin = 9, sMax = 0;
    for (let i = 0; i < n; i++) {
      const e = hist[i]; xs[i] = e.t; bands[i] = e.season; food[i] = e.food;
      for (let s = 0; s < 3; s++) { const v = e.sp[s].n; sv[s][i] = v; if (v > yMax) yMax = v; }
      if (e.food > fMax) fMax = e.food;
      if (e.season < sMin) sMin = e.season; if (e.season > sMax) sMax = e.season;
    }
    yMax *= 1.1;
    const fs = food.map(v => v / fMax * yMax);
    popChart.set({
      xs, yMax, bands: sMax - sMin > .02 ? bands : null,
      series: [
        { name: 'Nourriture', color: 'rgba(168,118,24,.75)', vals: fs, raw: food, width: 1.5, dash: [4, 3] },
        ...SPECIES.map(s => ({ name: s.plural, color: s.color, vals: sv[s.id] })),
      ],
      note: i => sMax - sMin > .02 ? 'pousse ×' + bands[i].toFixed(1) : '',
    });
    const last = sim.hist[sim.hist.length - 1];
    SPECIES.forEach((s, i) => txt(popKeyEls[i], last ? last.sp[i].n : 0));
    txt(popKeyEls[3], sim.food.length);

    // gènes de l'espèce suivie (hist court)
    const sp = prefs.sp, gh = sim.hist, gx = gh.map(e => e.t);
    const series = GENE_LINES.map(g => ({
      name: g.label, color: GENE_COL[g.key], width: 2,
      vals: gh.map(e => e.sp[sp].n ? clamp((e.sp[sp][g.key] - g.lo) / (g.hi - g.lo), 0, 1) : NaN),
      raw: gh.map(e => e.sp[sp][g.key]), fmt: v => v.toFixed(g.digits),
    }));
    genChart.set({ xs: gx, yMax: 1, yLabels: ['min', 'max'], series, bands: null });
    const lg = gh[gh.length - 1];
    GENE_LINES.forEach((g, i) => txt(genKeyEls[i], lg && lg.sp[sp].n ? lg.sp[sp][g.key].toFixed(g.digits) : '-'));

    // histogramme
    const gn = GENES.find(g => g.key === prefs.gene) || GENES[0];
    const vals = sim.geneValues(sp, gn.key), nb = 20, counts = new Array(nb).fill(0);
    let sum = 0;
    for (const v of vals) { counts[clamp(Math.floor((v - gn.lo) / (gn.hi - gn.lo) * nb), 0, nb - 1)]++; sum += v; }
    histChart.set({ counts, lo: gn.lo, hi: gn.hi, mean: vals.length ? sum / vals.length : gn.lo, n: vals.length, color: SPECIES[sp].color, digits: gn.digits, label: gn.label + ', ' + SPECIES[sp].plural.toLowerCase() });
  }

  // lignées
  let linSig = '';
  function paintLineages() {
    if (tab !== 'data') return;
    const list = sim.lineages(6);
    const sig = list.map(l => l.lin + ':' + l.alive + ':' + l.total).join('|');
    if (sig === linSig) return;
    linSig = sig;
    const max = Math.max(1, ...list.map(l => l.alive));
    $('lineList').innerHTML = list.map(l => {
      const col = P.colorOf(l.sp, l.hue || 0);
      return '<li><button data-sp="' + l.sp + '" data-lin="' + l.lin + '" style="--w:' + (l.alive / max * 100).toFixed(0) + '%;--c:' + col + '" title="Sélectionner le champion de cette lignée">' +
        '<span>' + esc(l.name) + '</span><span class="num">' + l.alive + ' / ' + l.total + '</span></button></li>';
    }).join('');
    $('lineNote').textContent = list.length ? 'Vivants sur total. Clique une lignée pour sélectionner son champion.' : 'Aucune lignée pour l\'instant.';
  }
  $('lineList').addEventListener('click', e => {
    const b = e.target.closest('button[data-lin]'); if (!b) return;
    const c = sim.champion(+b.dataset.sp, +b.dataset.lin);
    if (c) select(c, true); else toast('Cette lignée n\'a plus de représentant vivant.', 'warn');
  });

  // journal
  let evSig = '';
  function paintEvents() {
    if (tab !== 'data') return;
    const ev = sim.events, last = ev[ev.length - 1];
    const sig = ev.length + (last ? ':' + last.t + last.text : '');
    if (sig === evSig) return;
    evSig = sig;
    $('evNote').hidden = ev.length > 0;
    $('evList').innerHTML = ev.slice().reverse().map(e =>
      '<li class="' + esc(e.kind) + '"><time>' + P.fmtTime(e.t) + '</time><span>' + esc(e.text) + '</span></li>').join('');
  }

  /* ---------- fichiers, sauvegardes ---------- */
  function download(name, text, mime) {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  $('bCSV').addEventListener('click', () => {
    download('petri-' + sim.seed + '.csv', '﻿' + sim.exportCSV(), 'text/csv;charset=utf-8');
    toast('Courbes exportées en CSV.');
  });
  function downloadWorld() {
    try { download('petri-' + sim.seed + '-' + Math.floor(sim.t / 60) + 's.json', JSON.stringify(sim.serialize()), 'application/json'); toast('Monde téléchargé.'); }
    catch (e) { toast('Impossible de préparer le fichier (' + e.message + ').', 'err'); }
  }
  $('bDownload').addEventListener('click', downloadWorld);

  // Remet l'interface d'aplomb après un nouveau monde ou un chargement
  function afterWorld() {
    select(null); follow = false; zTarget = 0; updateFollowBtn();
    view.resetView(); view.needClear = true;
    syncParams(); updateSeed(); linSig = ''; evSig = '';
    simError = false; dirty = true;
    drawData(); paintLineages(); paintEvents();
  }
  function applyWorld(obj, label) {
    try { sim.load(obj); }
    catch (e) { toast('Ce monde ne peut pas être chargé (' + e.message + '). Choisis un fichier exporté par Pétri.', 'err', 6000); return false; }
    afterWorld(); toast(label || 'Monde chargé.');
    return true;
  }
  $('fileIn').addEventListener('change', e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    f.text().then(t => applyWorld(JSON.parse(t), 'Monde importé : ' + f.name + '.'))
      .catch(() => toast('Ce fichier n\'est pas un .json lisible. Choisis un monde téléchargé depuis Pétri.', 'err', 6000));
  });

  // serveur
  let serverOk = false;
  async function api(path, opt) {
    const r = await fetch('/api/saves' + path, opt);
    let data = null; try { data = await r.json(); } catch (e) { /* corps vide */ }
    if (!r.ok) throw new Error((data && data.error) || ('Le serveur a répondu ' + r.status + '.'));
    return data;
  }
  function setServer(ok) {
    serverOk = ok; $('saveServer').hidden = !ok; $('saveOffline').hidden = ok;
  }
  let savesCache = [];
  async function refreshSaves() {
    if (location.protocol === 'file:') { setServer(false); return; }
    try { savesCache = await api(''); setServer(true); renderSaves(); }
    catch (e) { setServer(false); }
  }
  function renderSaves() {
    $('saveEmpty').hidden = savesCache.length > 0;
    $('saveList').innerHTML = savesCache.map(s =>
      '<li><b>' + esc(s.name) + '</b><div class="row tight"><button data-act="load" data-n="' + esc(s.name) + '">Charger</button>' +
      '<button class="danger" data-act="del" data-n="' + esc(s.name) + '">Supprimer</button></div>' +
      '<small>' + new Date(s.mtime * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) +
      ', ' + Math.max(1, Math.round(s.size / 1024)) + ' Ko</small></li>').join('');
  }
  const validName = n => n.length >= 1 && n.length <= 60 && /^[\p{L}\p{N} _-]+$/u.test(n);
  async function saveToServer(name) {
    name = name.trim();
    if (!validName(name)) { toast('Nom invalide : 1 à 60 caractères, lettres, chiffres, espaces, - et _.', 'warn'); return; }
    if (savesCache.some(s => s.name === name) && !confirm('Une sauvegarde « ' + name + ' » existe déjà. La remplacer ?')) return;
    try {
      await api('/' + encodeURIComponent(name), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sim.serialize()) });
      prefs.saveName = name; savePrefs(); toast('Monde sauvegardé sous « ' + name + ' ».'); refreshSaves();
    } catch (e) { toast('Sauvegarde impossible : ' + e.message + ' Télécharge le monde en .json en attendant.', 'err', 6000); }
  }
  $('bSave').addEventListener('click', () => saveToServer($('saveName').value));
  $('saveName').addEventListener('keydown', e => { if (e.key === 'Enter') saveToServer($('saveName').value); });
  $('saveList').addEventListener('click', async e => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const name = b.dataset.n;
    if (b.dataset.act === 'load') {
      try { applyWorld(await api('/' + encodeURIComponent(name)), 'Monde « ' + name + ' » chargé.'); $('saveName').value = name; }
      catch (err) { toast('Chargement impossible : ' + err.message, 'err', 6000); }
    } else {
      if (!b.classList.contains('armed')) {
        b.classList.add('armed'); b.textContent = 'Confirmer ?';
        setTimeout(() => { b.classList.remove('armed'); b.textContent = 'Supprimer'; }, 3500);
        return;
      }
      try { await api('/' + encodeURIComponent(name), { method: 'DELETE' }); toast('Sauvegarde « ' + name + ' » supprimée.'); refreshSaves(); }
      catch (err) { toast('Suppression impossible : ' + err.message, 'err'); }
    }
  });
  function quickSave() {
    if (serverOk) saveToServer(prefs.saveName || 'rapide'); else downloadWorld();
  }

  // sauvegarde automatique dans le navigateur
  let autoFailed = false, lastAutoT = -1;
  function autosave(force) {
    if (!force && (!prefs.autosave || sim.t === lastAutoT)) return;
    try {
      localStorage.setItem('petri.auto', JSON.stringify(sim.serialize()));
      localStorage.setItem('petri.auto.meta', JSON.stringify({ at: Date.now(), seed: sim.seed, t: sim.t, n: sim.cs.length }));
      lastAutoT = sim.t; autoFailed = false; paintAutoInfo();
    } catch (e) {
      if (!autoFailed) { autoFailed = true; toast('La sauvegarde automatique a échoué (espace du navigateur plein). Télécharge le monde en .json pour ne rien perdre.', 'warn', 7000); }
    }
  }
  function autoMeta() { try { return JSON.parse(localStorage.getItem('petri.auto.meta')); } catch (e) { return null; } }
  function ago(ms) {
    const m = Math.round(ms / 60000);
    if (m < 1) return 'à l\'instant';
    if (m < 60) return 'il y a ' + m + ' min';
    if (m < 1440) return 'il y a ' + Math.round(m / 60) + ' h';
    return 'il y a ' + Math.round(m / 1440) + ' j';
  }
  function paintAutoInfo() {
    const meta = autoMeta();
    $('autoInfo').textContent = meta ? 'Dernière copie : graine ' + meta.seed + ', ' + P.fmtTime(meta.t) + ' simulées, ' + meta.n + ' créatures, ' + ago(Date.now() - meta.at) + '.' : 'Aucune copie pour l\'instant.';
    $('bRestoreAuto').disabled = !meta;
  }
  function restoreAuto() {
    try { return applyWorld(JSON.parse(localStorage.getItem('petri.auto')), 'Dernière session reprise.'); }
    catch (e) { toast('La copie du navigateur est illisible. Charge plutôt une sauvegarde ou un fichier .json.', 'err', 6000); return false; }
  }
  $('bRestoreAuto').addEventListener('click', restoreAuto);
  $('bResume').addEventListener('click', () => { restoreAuto(); $('resume').hidden = true; });
  $('bResumeNo').addEventListener('click', () => { $('resume').hidden = true; });
  setInterval(() => autosave(false), 60000);
  window.addEventListener('pagehide', () => autosave(false));

  /* ---------- graine et nouveau monde ---------- */
  function updateSeed() { txt($('seedShow'), sim.seed); txt($('seedTag'), sim.seed); }
  function parseSeed(s) {
    s = s.trim(); if (!s) return undefined;
    if (/^\d+$/.test(s) && s.length < 10) return +s;
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h;
  }
  function newWorld(seed) {
    autosave(true);   // l'ancien monde reste récupérable
    const keep = Object.assign({}, sim.params);
    sim.reset(seed);
    Object.assign(sim.params, keep);
    afterWorld();
    toast('Nouveau monde, graine ' + sim.seed + '. L\'ancien reste dans la sauvegarde automatique.');
  }
  $('bNew').addEventListener('click', () => newWorld(parseSeed($('seedIn').value)));
  $('seedIn').addEventListener('keydown', e => { if (e.key === 'Enter') newWorld(parseSeed($('seedIn').value)); });
  $('bReplay').addEventListener('click', () => newWorld(sim.seed));
  $('bCopySeed').addEventListener('click', () => {
    const s = String(sim.seed);
    const ok = () => toast('Graine ' + s + ' copiée.');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(s).then(ok, () => toast('Copie refusée : sélectionne la graine et copie-la à la main.', 'warn'));
    else toast('Copie indisponible : sélectionne la graine et copie-la à la main.', 'warn');
  });

  /* ---------- options d'affichage ---------- */
  function bindOpt(id, key, apply) {
    const el = $(id);
    if (el.type === 'checkbox') el.checked = !!prefs[key]; else el.value = prefs[key];
    el.addEventListener('change', () => {
      prefs[key] = el.type === 'checkbox' ? el.checked : el.value; savePrefs(); apply(prefs[key]); view.needClear = true; dirty = true;
    });
  }
  bindOpt('optTrails', 'trails', v => { view.opts.trails = v; });
  bindOpt('optZones', 'zones', v => { view.opts.zones = v; });
  bindOpt('optVision', 'visionAll', v => { view.opts.visionAll = v; });
  bindOpt('optQuality', 'quality', v => { view.opts.quality = v; view.resize(); });
  bindOpt('optAuto', 'autosave', () => {});

  /* ---------- aide ---------- */
  const dlg = $('helpDlg');
  function openHelp() { if (dlg.showModal && !dlg.open) dlg.showModal(); }
  $('bHelp').addEventListener('click', openHelp);
  $('bHelpClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

  /* ---------- raccourcis clavier ---------- */
  window.addEventListener('keydown', e => {
    if (P.LabStore && P.LabStore.view === 'lab') return;   // l'atelier a ses propres raccourcis (lab-store.js)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); quickSave(); return; }
    if (((e.ctrlKey || e.metaKey) && !e.altKey) || (e.altKey && !e.ctrlKey)) return;   // AltGr (Ctrl+Alt) reste permis
    if (dlg.open) return;
    const t = e.target, tag = t.tagName;
    const typing = tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'file'].includes(t.type));
    if (typing) return;
    const key = e.key.toLowerCase();
    const dm = /^(Digit|Numpad)([1-5])$/.exec(e.code);
    if (dm) { setSpeed(SPEEDS[+dm[2] - 1]); e.preventDefault(); return; }
    switch (key) {
      case ' ':
        if (tag === 'BUTTON' || (tag === 'INPUT' && t.type === 'checkbox') || tag === 'SUMMARY') return;
        e.preventDefault(); setPaused(!paused); break;
      case 'n': stepOnce(); break;
      case ',': nudgeSpeed(1 / 1.5); break;
      case '.': nudgeSpeed(1.5); break;
      case 'f': toggleFollow(); break;
      case 'c': doChampion(); break;
      case 'r': recenter(); break;
      case 'o': setTool('look'); break;
      case 'a': setTool('food'); break;
      case 'm': setTool('wall'); break;
      case 'z': setTool('zone'); break;
      case 'g': setTool('erase'); break;
      case '[': setBrush(brush - 4); break;
      case ']': setBrush(brush + 4); break;
      case '+': case '=': zTarget = 0; view.zoomAt(view.cw / 2, view.ch / 2, 1.3); dirty = true; break;
      case '-': zTarget = 0; view.zoomAt(view.cw / 2, view.ch / 2, 1 / 1.3); dirty = true; break;
      case 'h': case '?': openHelp(); break;
      case 'escape': if (selected) select(null); break;
      default: return;
    }
  });
  // un clic souris ne laisse pas le focus sur un bouton (Espace reste « pause »)
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('button');
    if (b && e.detail > 0 && !b.closest('dialog')) b.blur();
  });

  /* ---------- HUD et boucle ---------- */
  let hudSig = '';
  function hudNow() {
    const n = [0, 0, 0], cs = sim.cs;
    for (let i = 0; i < cs.length; i++) n[cs[i].sp]++;
    txt($('hT'), P.fmtTime(sim.t)); txt($('hH'), n[0]); txt($('hP'), n[1]); txt($('hS'), n[2]);
    txt($('hF'), sim.food.length); txt($('hG'), sim.maxGen);
    const se = sim.season();
    $('hSeasonBox').hidden = se.name == null;
    if (se.name != null) {
      txt($('hSeason'), se.name + ', pousse ×' + se.factor.toFixed(1));
      $('hSeasonDot').style.setProperty('--c', SEASON_COL[se.name] || '#8aa6a0');
    }
  }
  let lastT = performance.now(), acc = 0, frame = 0, stepsAcc = 0, framesAcc = 0, rateT = lastT;

  function runSim(dt) {
    const sp = speedVal, t0 = performance.now();
    let n = 0;
    try {
      if (sp === 'max') {
        do { sim.tick(); sim.tick(); n += 2; } while (performance.now() - t0 < 12);
      } else {
        acc = Math.min(acc + dt * .06 * sp, 60);
        const want = Math.floor(acc); acc -= want;
        for (let i = 0; i < want; i++) {
          sim.tick(); n++;
          if ((i & 1) && performance.now() - t0 > 14) { acc = 0; break; }
        }
      }
    } catch (e) { simFail(e); }
    stepsAcc += n;
  }

  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(100, now - lastT); lastT = now;
    if (P.LabStore && P.LabStore.view === 'lab') return;   // la culture attend pendant qu'on travaille dans l'atelier
    framesAcc++;
    if (!paused) runSim(dt);
    followStep();
    if (!paused || dirty) { view.draw(paused); dirty = false; }
    frame++;
    if (frame % 6 === 0) {
      hudNow();
      if (tab === 'cre' && selected) paintCre(false);
    }
    if (tab === 'cre' && selected && (frame % 2 === 0) && (!paused || dirty || frame % 12 === 0)) P.drawBrain($('brain'), selected);
    if (frame % 20 === 0) drawData();
    if (frame % 30 === 0) { paintLineages(); paintEvents(); }
    if (now - rateT >= 500) {
      const s = (now - rateT) / 1000;
      txt($('rate'), Math.round(stepsAcc / s) + ' pas/s, ' + Math.round(framesAcc / s) + ' images/s');
      stepsAcc = 0; framesAcc = 0; rateT = now;
    }
  }

  /* ---------- démarrage ---------- */
  P.Brains.bind({
    select: $('spawnBrain'), toast, getSelected: () => selected, getSim: () => sim,
    useForDrop: sp => { setTool(['h', 'p', 's'][sp] || 'h'); toast('Cerveau prêt : clique dans le monde pour déposer des créatures.'); },
  });
  P.LabStore.on('view', ({ view: v }) => {
    $('viewNote').textContent = v === 'lab' ? 'La culture est en pause pendant que tu travailles dans l\'atelier.' : '';
    if (v === 'sim') { lastT = performance.now(); acc = 0; requestAnimationFrame(() => { view.resize(); dirty = true; }); }
  });
  if (P.LabStore.view === 'lab') $('viewNote').textContent = 'La culture est en pause pendant que tu travailles dans l\'atelier.';
  buildParams(); buildSpBtns(); buildGeneSel(); markWin();
  setSpeed(speedVal); setBrush(brush); setTool(PETRI_TOOL_OK(prefs.tool) ? prefs.tool : 'look');
  function PETRI_TOOL_OK(t) { return t in HINTS; }
  updateSeed(); updateFollowBtn(); paintAutoInfo();
  showTab(tab);
  view.resize();
  const meta = autoMeta();
  if (meta && meta.t > 600) {
    $('resumeText').textContent = 'Dernière session : graine ' + meta.seed + ', ' + P.fmtTime(meta.t) + ' simulées, ' + ago(Date.now() - meta.at) + '.';
    $('resume').hidden = false;
  }
  if (location.protocol !== 'file:') refreshSaves(); else setServer(false);
  $('saveName').value = prefs.saveName;
  requestAnimationFrame(loop);
})();
