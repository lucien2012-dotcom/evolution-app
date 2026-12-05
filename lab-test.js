/* lab-test.js : onglets « Tester », « Comparer », « Entraîner » et « Scénarios » de l'atelier des cerveaux.
   Ne parle aux autres parties de l'atelier qu'à travers Petri.LabStore ; la logique de test vient de lab-core.js (PetriLab).
   Chargé après lab.js et avant ui.js. Écrit dans #lw-test, #lw-bench, #lw-train et #lw-scn. */
(() => {
  'use strict';
  const P = window.Petri, LS = P && P.LabStore, S = window.PetriSim, L = window.PetriLab;
  if (!LS || !L || !S || !P.Renderer || !P.prep || !P.drawNet) { console.error('lab-test.js : modules manquants (sim, lab-core, render, lab-store).'); return; }
  const { W, H, SENSORS, OUTPUTS } = S;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const fmt = (v, d = 1) => Number.isFinite(v) ? v.toFixed(d).replace('.', ',') : '–';
  const fmtN = v => fmt(v, Math.abs(v - Math.round(v)) < 0.005 ? 0 : 1);
  const toast = (m, k, ms) => LS.toast(m, k, ms);
  const SPN = ['herbivore', 'prédateur', 'charognard'];
  const SPCOL = ['var(--herb)', 'var(--pred)', 'var(--scav)'];
  const SPCLS = ['', 'pred', 'scav'];
  const dotSp = sp => `<i class="dot ${SPCLS[sp] || ''}" style="--c:${SPCOL[sp] || 'var(--dim)'}"></i>`;
  const BCOL = ['#1b2a3a', '#0f7f62', '#c8175d', '#b98a2c'];
  const TCOL = ['#c8175d', '#0f7f62', '#2f55b0', '#b98a2c', '#7a3fb0', '#1b2a3a'];
  const FONT = '12px Bahnschrift,"Segoe UI",sans-serif';
  const INK = '#1b2a3a', DIM = '#5b6b76', RULE = '#b8c2c0';
  const reducedMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const labOpen = () => LS.view === 'lab' && !document.hidden;
  const tabOn = t => labOpen() && LS.tab === t;
  const sensorLabel = k => { const s = SENSORS.find(x => x.key === k); return s ? s.label : k; };
  const outputLabel = k => { const s = OUTPUTS.find(x => x.key === k); return s ? s.label : k; };
  const MEMN = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const rule = k => (L.SCORES.find(s => s.key === k) || { label: k }).label;
  const debounce = (fn, ms) => { let t = 0; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const mmss = ms => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const nameOfNeuron = (net, l, i) => l === 0 ? sensorLabel(net.shape.inputs[i]) : l === net.sizes.length - 1 ? outputLabel(net.shape.outputs[i]) : 'Caché ' + l + ', n° ' + (i + 1);

  /* double clic de confirmation : renvoie true au second clic (dans les 3 s) */
  function confirmed(btn) {
    if (btn.classList.contains('armed')) { clearTimeout(btn._t); btn.classList.remove('armed'); btn.textContent = btn._o; return true; }
    btn._o = btn.textContent; btn.classList.add('armed'); btn.textContent = 'Confirmer ?';
    btn._t = setTimeout(() => { btn.classList.remove('armed'); btn.textContent = btn._o; }, 3000);
    return false;
  }

  /* ---------- sélecteurs partagés : cerveaux et scénarios ---------- */
  const DRAFT = 'draft';
  const brainSels = [], scnSels = [];
  const draftLabel = () => 'Le cerveau en cours : ' + (LS.draft.name || 'sans nom');
  const brainOpts = none => (none ? '<option value="">(aucun)</option>' : '') + `<option value="${DRAFT}">${esc(draftLabel())}</option>` +
    LS.list().map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('');
  function regBrainSel(el, none, def) {
    brainSels.push({ el, none });
    el.innerHTML = brainOpts(none); el.value = def === undefined ? DRAFT : def;
    if (el.selectedIndex < 0) el.value = none ? '' : DRAFT;
  }
  function refillBrains() {
    for (const b of brainSels) {
      const v = b.el.value; b.el.innerHTML = brainOpts(b.none); b.el.value = v;
      if (b.el.selectedIndex < 0) b.el.value = b.none ? '' : DRAFT;
    }
  }
  const brainSpec = v => { if (v === DRAFT) return S.sanitizeSpec(LS.draft.brain); const r = v ? LS.get(v) : null; return r ? LS.specOf(r) : null; };
  const brainName = v => v === DRAFT ? (LS.draft.name || 'Brouillon') : (LS.get(v) ? LS.get(v).name : 'Cerveau');
  const brainRecId = v => v === DRAFT ? (LS.draft.id && LS.get(LS.draft.id) ? LS.draft.id : '') : (LS.get(v) ? v : '');
  LS.on('lib', refillBrains);
  LS.on('draft', () => {
    for (const b of brainSels) { const o = b.el.querySelector(`option[value="${DRAFT}"]`); if (o && o.textContent !== draftLabel()) o.textContent = draftLabel(); }
  });

  function scnOpts() {
    const all = LS.listScenarios(), mk = a => a.map(s => `<option value="${esc(s.id)}">${esc(s.name)} (${SPN[s.sp]})</option>`).join('');
    const mine = all.filter(s => !s.builtin);
    return `<optgroup label="Tout faits">${mk(all.filter(s => s.builtin))}</optgroup>` + (mine.length ? `<optgroup label="Les miens">${mk(mine)}</optgroup>` : '');
  }
  function regScnSel(el, def) {
    scnSels.push(el); el.innerHTML = scnOpts();
    el.value = def || 'meadow'; if (el.selectedIndex < 0) el.selectedIndex = 0;
  }
  LS.on('scenarios', () => {
    for (const el of scnSels) { const v = el.value; el.innerHTML = scnOpts(); el.value = v; if (el.selectedIndex < 0) el.selectedIndex = 0; el.dispatchEvent(new Event('lt-refilled')); }
  });
  const scnLine = s => s ? `${dotSp(s.sp)} Pour un ${SPN[s.sp]}. ${esc(s.desc || 'Pas de description.')} Durée ${P.fmtTime(s.duration)}, score : ${esc(rule(s.score))}.` : '';

  /* ---------- petits dessins ---------- */
  // nuage de points : une colonne par série, un point par valeur, trait de la moyenne
  function dotChart(cv, cols, opts) {
    const s = P.prep(cv); if (!s) return;
    const { g, w, h } = s, o = Object.assign({ left: 38, right: 8, top: 10, bottom: 24 }, opts || {});
    let lo = Infinity, hi = -Infinity;
    for (const c of cols) for (const v of c.vals) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!Number.isFinite(lo)) { g.font = FONT; g.fillStyle = DIM; g.textAlign = 'center'; g.fillText('Rien à tracer pour l\'instant', w / 2, h / 2); return; }
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    const x0 = o.left, x1 = w - o.right, y0 = h - o.bottom, y1 = o.top, Y = v => y0 + (y1 - y0) * (v - lo) / (hi - lo);
    g.font = FONT; g.strokeStyle = RULE; g.lineWidth = 1; g.fillStyle = DIM; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let k = 0; k <= 3; k++) { const v = lo + (hi - lo) * k / 3, y = Y(v); g.globalAlpha = .45; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.globalAlpha = 1; g.fillText(fmtN(v), x0 - 5, y); }
    const cw = (x1 - x0) / cols.length;
    cols.forEach((c, i) => {
      const cx = x0 + cw * (i + .5), spread = Math.min(cw * .36, 34);
      g.fillStyle = c.color; g.globalAlpha = .6;
      c.vals.forEach((v, j) => { const jit = (((j * 2654435761) >>> 0) % 1000) / 1000 - .5; g.beginPath(); g.arc(cx + jit * spread * 2, Y(v), 3, 0, 6.2832); g.fill(); });
      g.globalAlpha = 1;
      if (c.vals.length) {
        const m = c.vals.reduce((a, v) => a + v, 0) / c.vals.length;
        g.strokeStyle = c.color; g.lineWidth = 2.4; g.beginPath(); g.moveTo(cx - spread - 6, Y(m)); g.lineTo(cx + spread + 6, Y(m)); g.stroke();
      }
      g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'top';
      let t = c.label; while (t.length > 3 && g.measureText(t).width > cw - 6) t = t.slice(0, -2) + '…';
      g.fillText(t, cx, y0 + 6);
    });
  }
  // petits champs numériques : valeur lue avec bornes
  const numOf = (el, def, a, b) => { const v = parseFloat(String(el.value).replace(',', '.')); return Number.isFinite(v) ? clamp(v, a, b) : def; };
  const slHtml = (id, label, min, max, step, val, hint) =>
    `<label class="sl" for="${id}">${label}<output id="${id}O"></output><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"></label>` + (hint ? `<p class="note lt-hint">${hint}</p>` : '');
  function bindSl(id, f, onChange) {
    const el = $(id), out = $(id + 'O');
    const upd = () => { out.textContent = f(+el.value); };
    el.addEventListener('input', () => { upd(); if (onChange) onChange(+el.value); });
    upd(); el._upd = upd;
    return el;
  }

  /* =====================================================================
     TESTER : arène en direct + débogueur
     ===================================================================== */
  const Test = (() => {
    const root = $('lw-test');
    const SPEEDS = [[0.25, '×0,25'], [0.5, '×0,5'], [1, '×1'], [3, '×3'], [8, '×8'], [20, '×20'], [0, 'max']];
    // tableau de bord sur un seul écran : arène + traceur à gauche, mesures au milieu, débogueur à droite
    root.innerHTML = `
    <div class="lt-dash">
      <div class="lt-ctrl lt-dctrl">
        <label class="lt-f">Scénario<select id="ltScn"></select></label>
        <label class="lt-f">Cerveau<select id="ltBrain"></select></label>
        <label class="lt-f">Graine
          <span class="lt-seedrow"><select id="ltSeedMode" aria-label="Choix de la graine"><option value="new">Nouvelle à chaque essai</option><option value="fix">Toujours la même</option></select>
          <input type="number" id="ltSeed" value="1" min="0" step="1" aria-label="Graine de départ"></span></label>
        <label class="chk lt-chk"><input type="checkbox" id="ltAuto" checked> Relancer quand je modifie le cerveau</label>
        <p class="lt-scnnote" id="ltScnNote"></p>
      </div>

        <div class="lt-arena">
          <div class="lt-frame" id="ltFrame">
            <canvas id="ltCv" tabindex="0" aria-label="Arène de test en direct. Molette pour zoomer, glisser pour déplacer la vue, clic sur une créature pour l'inspecter. Espace : pause, N : un pas."></canvas>
            <p class="lt-banner" id="ltBanner" hidden></p>
            <div class="lt-cam" role="group" aria-label="Caméra de l'arène">
              <button id="ltZin" title="Zoom avant" aria-label="Zoom avant"><svg viewBox="0 0 20 20"><path d="M10 4v12M4 10h12"/></svg></button>
              <button id="ltZout" title="Zoom arrière" aria-label="Zoom arrière"><svg viewBox="0 0 20 20"><path d="M4 10h12"/></svg></button>
              <button id="ltFit" title="Voir toute l'arène" aria-label="Voir toute l'arène"><svg viewBox="0 0 20 20"><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4"/></svg></button>
            </div>
          </div>
          <div class="lt-transport" role="toolbar" aria-label="Contrôle de l'essai">
            <button id="ltPlay" class="lt-play" aria-pressed="false">Pause</button>
            <button id="ltStep" disabled>Un pas</button>
            <div class="seg" id="ltSpeeds" role="group" aria-label="Vitesse"></div>
            <button id="ltRestart">Relancer l'essai</button>
            <label class="chk lt-chk"><input type="checkbox" id="ltFollow" checked> Suivre la créature</label>
            <label class="chk lt-chk"><input type="checkbox" id="ltRelaunch" checked> Enchaîner les essais</label>
          </div>
        </div>

        <section class="lt-pane lt-ptrace" aria-label="Traceur">
          <div class="lt-phead"><h3>Traceur</h3><div class="lt-legend" id="ltLegend"></div>
            <button id="ltTrClear" class="lt-small" title="Jusqu'à 6 courbes, 300 derniers pas">Vider</button></div>
          <canvas class="chart lt-trace" id="ltTrace" aria-label="Valeurs des neurones suivis sur les 300 derniers pas"></canvas>
        </section>

        <aside class="lt-pane lt-meas" aria-label="Mesures de l'essai">
          <h3>Cet essai</h3>
          <dl class="facts lt-dl">
            <dt>Essai n°</dt><dd id="ltN">0</dd>
            <dt>Temps</dt><dd id="ltT">0 s</dd>
            <dt>Repas</dt><dd id="ltMeals">0</dd>
            <dt>Énergie</dt><dd class="lt-energy"><span class="bar"><i id="ltEBar"></i></span><output id="ltEVal">0</output></dd>
            <dt>Distance</dt><dd id="ltDist">0</dd>
            <dt id="ltScoreLbl">Score</dt><dd id="ltScore">0</dd>
          </dl>
          <div class="lt-phead"><h3>Les essais d'avant</h3><button id="ltHistClear" class="lt-small">Vider</button></div>
          <canvas class="chart short lt-histcv" id="ltHistCv" aria-label="Score de chaque essai"></canvas>
          <p class="note" id="ltHistSum">Aucun essai terminé.</p>
          <ol class="lt-hist" id="ltHistList"></ol>
          <h3>Points d'arrêt</h3>
          <p class="note lt-tight">Pause quand la créature inspectée&nbsp;:</p>
          <div class="lt-bps">
            <label class="chk"><input type="checkbox" id="bpEat"> mange</label>
            <label class="chk"><input type="checkbox" id="bpDie"> meurt</label>
            <label class="chk"><input type="checkbox" id="bpThr"> voit un danger</label>
            <label class="chk"><input type="checkbox" id="bpWall"> touche un mur</label>
          </div>
          <div class="lt-bpn">
            <label class="chk"><input type="checkbox" id="bpNeu"> a un neurone</label>
            <select id="bpNeuSel" aria-label="Neurone surveillé"></select>
            <span class="lt-bpthr"><select id="bpDir" aria-label="Sens du seuil"><option value="up">au-dessus de</option><option value="down">en dessous de</option></select>
            <input type="number" id="bpThrV" value="0.5" step="0.05" aria-label="Seuil"></span>
          </div>
          <h3>Journal</h3>
          <ol class="events lt-log" id="ltLog"></ol>
          <p class="note" id="ltLogEmpty">Les repas, la mort et le but atteint s'écrivent ici.</p>
        </aside>

        <section class="lt-pane lt-pdbg" aria-label="Débogueur">
          <h3>Créature inspectée</h3>
          <p class="note lt-tight" id="ltInsp">Clique une créature dans l'arène pour l'inspecter. Par défaut, c'est celle que tu testes.</p>
          <canvas id="ltNet" aria-label="Schéma du réseau de la créature inspectée, avec les activations en direct. Clique un neurone pour suivre sa courbe dans le traceur."></canvas>
          <div class="lt-valbox"><table class="lt-vals" id="ltVals"></table></div>
        </section>
    </div>`;

    const el = id => $(id);
    const selScn = el('ltScn'), selBrain = el('ltBrain'), seedMode = el('ltSeedMode'), seedIn = el('ltSeed'), autoChk = el('ltAuto');
    const cv = el('ltCv'), frameEl = el('ltFrame'), banner = el('ltBanner'), playBtn = el('ltPlay'), stepBtn = el('ltStep');
    const followChk = el('ltFollow'), relaunchChk = el('ltRelaunch'), netCv = el('ltNet'), traceCv = el('ltTrace');
    regScnSel(selScn, 'meadow'); regBrainSel(selBrain, false, DRAFT);

    let rend = null, arena = null, sc = null, paused = false, spdI = 3, acc = 0, launches = 0, curSeed = 1, ended = false, relaunchAt = 0;
    let hist = [], insp = null, crs = [], state = new Map(), logs = [], logDirty = true, pending = false;
    let netKey = '', forceOn = [], forceVal = [], tracer = [], inEls = [], outEls = [], memEls = [], sigEl = null, layout = null;
    let lastMeas = 0, lastNet = 0, lastTrace = 0, traceDirty = true, histDirty = true;

    /* ----- vitesse et transport ----- */
    el('ltSpeeds').innerHTML = SPEEDS.map((s, i) => `<button data-i="${i}" aria-pressed="${i === spdI}">${s[1]}</button>`).join('');
    el('ltSpeeds').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      spdI = +b.dataset.i; acc = 0;
      el('ltSpeeds').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', +x.dataset.i === spdI));
    });
    function setPaused(p) {
      paused = p; playBtn.setAttribute('aria-pressed', p); playBtn.textContent = p ? 'Reprendre' : 'Pause';
      stepBtn.disabled = !p || !arena || arena.done;
    }
    playBtn.addEventListener('click', () => { if (ended) launch(); else setPaused(!paused); });
    stepBtn.addEventListener('click', () => { if (arena && !arena.done) { applyForce(); stepOnce(true); } });
    el('ltRestart').addEventListener('click', () => launch());

    /* ----- lancer un essai ----- */
    function say(msg) { banner.textContent = msg || ''; banner.hidden = !msg; }
    function launch() {
      pending = false;
      const scn = LS.getScenario(selScn.value);
      if (!scn) { ended = true; say('Choisis un scénario.'); return; }
      const spec = brainSpec(selBrain.value);
      if (!spec) { ended = true; say('Ce cerveau est introuvable ou invalide : choisis-en un autre.'); return; }
      launches++;
      const base = Math.max(0, Math.floor(+seedIn.value) || 0);
      curSeed = seedMode.value === 'fix' ? base : base + launches - 1;
      try { arena = new L.Arena(scn, spec, { seed: curSeed }); }
      catch (e) { arena = null; ended = true; say('Impossible de lancer l\'essai : ' + e.message); return; }
      sc = arena.scn; crs = arena.creatures; state = new Map(); ended = false; relaunchAt = 0; acc = 0;
      if (!rend) { rend = new P.Renderer(cv, arena.sim); rend.opts.zones = true; rend.opts.quality = 'normal'; rend.resize(); }
      rend.sim = arena.sim; rend.needClear = true;
      rend.cam.x = arena.focus.x; rend.cam.y = arena.focus.y; rend.setRel(followChk.checked ? 3 : 1);
      if (!followChk.checked) rend.resetView();
      insp = null; inspect(arena.focus);
      logs = []; logDirty = true; log(0, 'Essai n° ' + launches + ', graine ' + curSeed + '.', 'info');
      say(''); setPaused(false);
      el('ltScnNote').innerHTML = scnLine(sc); el('ltScnNote').title = el('ltScnNote').textContent;
      measure(true); histDirty = true;
    }
    function resetHist() { hist = []; launches = 0; histDirty = true; renderHist(); }
    function relaunchSoon() { pending = true; if (tabOn('test')) launch(); }
    function newTrial(clear) { if (clear) resetHist(); if (tabOn('test')) launch(); else pending = true; }

    /* ----- inspection ----- */
    function inspect(c) {
      if (insp && insp !== c && insp.force) insp.force = null;
      insp = c || null;
      if (rend) rend.selected = insp;
      if (!insp) { el('ltInsp').textContent = 'Aucune créature inspectée.'; return; }
      if (insp.net.key !== netKey) buildNet(insp.net);
      else { for (const t of tracer) t.vals = []; traceDirty = true; }
      const lead = arena && arena.focus === insp ? ' (la créature testée)' : '';
      el('ltInsp').innerHTML = `${dotSp(insp.sp)} <b>${esc(insp.name)}</b>, ${SPN[insp.sp]}${lead}. Génération ${insp.gen}, ${insp.eaten} repas.`;
      applyForce(); drawNetNow();
    }
    function buildNet(net) {
      netKey = net.key; const n0 = net.sizes[0], sh = net.shape, nl = net.sizes.length;
      forceOn = new Array(n0).fill(false); forceVal = new Array(n0).fill(0); tracer = []; traceDirty = true; renderLegend();
      let h = '<thead><tr><th scope="col">Entrée</th><th scope="col">Valeur</th><th scope="col">Forcer</th><th scope="col">Réglage</th></tr></thead><tbody>';
      for (let i = 0; i < n0; i++) {
        const lab = sensorLabel(sh.inputs[i]);
        h += `<tr><th scope="row">${esc(lab)}</th><td class="lt-v lt-vin">0</td><td><input type="checkbox" class="lt-fon" data-i="${i}" aria-label="Forcer ${esc(lab)}"></td>` +
          `<td><input type="range" class="lt-fsl" data-i="${i}" min="-1" max="1" step="0.05" value="0" disabled aria-label="Valeur forcée de ${esc(lab)}"></td></tr>`;
      }
      h += '</tbody><thead><tr><th scope="col">Sortie</th><th scope="col">Valeur</th><th colspan="2"></th></tr></thead><tbody>';
      sh.outputs.forEach(k => { h += `<tr><th scope="row">${esc(outputLabel(k))}</th><td class="lt-v lt-vout">0</td><td colspan="2"></td></tr>`; });
      h += '</tbody><thead><tr><th scope="col">Mémoires</th><th scope="col">Valeur</th><th colspan="2"></th></tr></thead><tbody>';
      MEMN.forEach(m => { h += `<tr><th scope="row">Mémoire ${m}</th><td class="lt-v lt-vmem">0</td><td colspan="2"></td></tr>`; });
      h += '<tr><th scope="row">Signal émis</th><td class="lt-v lt-vsig">0</td><td colspan="2"></td></tr></tbody>';
      const tb = el('ltVals'); tb.innerHTML = h;
      inEls = [...tb.querySelectorAll('.lt-vin')]; outEls = [...tb.querySelectorAll('.lt-vout')]; memEls = [...tb.querySelectorAll('.lt-vmem')]; sigEl = tb.querySelector('.lt-vsig');
      // neurones pour le point d'arrêt
      let o = '';
      for (let l = 0; l < nl; l++) {
        o += `<optgroup label="${l === 0 ? 'Entrées' : l === nl - 1 ? 'Sorties' : 'Couche cachée ' + l}">`;
        for (let i = 0; i < net.sizes[l]; i++) o += `<option value="${l}:${i}">${esc(nameOfNeuron(net, l, i))}</option>`;
        o += '</optgroup>';
      }
      el('bpNeuSel').innerHTML = o;
      const lastL = nl - 1; el('bpNeuSel').value = lastL + ':0';
      netCv.style.height = clamp(Math.max(...net.sizes) * 13 + 30, 240, 720) + 'px';
    }
    el('ltVals').addEventListener('input', e => {
      const t = e.target, i = +t.dataset.i;
      if (t.classList.contains('lt-fon')) { forceOn[i] = t.checked; t.closest('tr').querySelector('.lt-fsl').disabled = !t.checked; }
      else if (t.classList.contains('lt-fsl')) forceVal[i] = +t.value;
      applyForce();
    });
    function applyForce() {
      const c = insp; if (!c || c.dead) return;
      const n0 = c.net.sizes[0];
      if (!forceOn.some(Boolean)) { if (c.force) c.force = null; return; }
      if (!c.force || c.force.length !== n0) c.force = new Float32Array(n0);
      for (let i = 0; i < n0; i++) c.force[i] = forceOn[i] ? forceVal[i] : NaN;
    }

    /* ----- journal, points d'arrêt, traceur ----- */
    function log(t, text, kind) { logs.unshift({ t, text, kind }); if (logs.length > 150) logs.pop(); logDirty = true; }
    function renderLog() {
      logDirty = false;
      el('ltLog').innerHTML = logs.map(l => `<li class="${l.kind || ''}"><time>${l.t}</time><span>${esc(l.text)}</span></li>`).join('');
      el('ltLogEmpty').hidden = logs.length > 1;
    }
    function hit(msg, t) { setPaused(true); log(t, 'Point d\'arrêt : ' + msg, 'record'); toast('Point d\'arrêt : ' + msg, 'info', 2500); }
    function afterStep() {
      const t = arena.sim.t - arena.t0;
      const list = !insp || crs.includes(insp) ? crs : crs.concat(insp);
      for (const c of list) {
        let st = state.get(c);
        if (!st) { st = { e: c.eaten, d: c.dead, r: c.reached >= 0, thr: false, tc: false, nb: false }; state.set(c, st); }
        const who = crs.length > 1 ? c.name + ' : ' : '';
        const watched = c === insp;
        if (c.eaten > st.e) { log(t, who + 'repas (' + c.eaten + ' en tout)', 'info'); st.e = c.eaten; if (watched && el('bpEat').checked) hit('elle a mangé', t); }
        if (c.dead && !st.d) { st.d = true; log(t, who + 'morte', 'extinct'); if (watched && el('bpDie').checked) hit('elle est morte', t); }
        if (c.reached >= 0 && !st.r) { st.r = true; log(t, who + 'but atteint', 'record'); }
        if (watched && !c.dead) {
          if (c.hasThr && !st.thr && el('bpThr').checked) hit('elle voit un danger', t);
          st.thr = !!c.hasThr;
          if (c.touch && !st.tc && el('bpWall').checked) hit('elle touche un mur', t);
          st.tc = !!c.touch;
          if (el('bpNeu').checked) {
            const [l, i] = el('bpNeuSel').value.split(':').map(Number), v = c.layers[l] ? c.layers[l][i] : NaN, thr = numOf(el('bpThrV'), 0.5, -50, 50);
            const cond = el('bpDir').value === 'up' ? v >= thr : v <= thr;
            if (cond && !st.nb) hit(nameOfNeuron(c.net, l, i) + (el('bpDir').value === 'up' ? ' dépasse ' : ' passe sous ') + fmt(thr, 2), t);
            st.nb = cond;
          }
        }
      }
      if (insp && !insp.dead && tracer.length) {
        for (const tr of tracer) { const a = insp.layers[tr.l]; tr.vals.push(a ? a[tr.i] : 0); if (tr.vals.length > 300) tr.vals.shift(); }
        traceDirty = true;
      }
    }
    function stepOnce(manual) {
      const alive = arena.tick();
      afterStep();
      if (!alive) { finish(); return false; }
      return manual || !paused;
    }
    function finish() {
      ended = true; setPaused(true); stepBtn.disabled = true; playBtn.textContent = 'Relancer';
      const r = arena.result(), tm = r.teams[0];
      hist.push({ n: launches, score: r.score, meals: tm.meals, t: r.t, dead: !!tm.dead, seed: curSeed });
      log(r.t, 'Essai terminé : score ' + fmtN(r.score) + (tm.dead ? ', morte' : tm.reached >= 0 ? ', but atteint' : ', temps écoulé'), 'record');
      histDirty = true; measure(true);
      if (relaunchChk.checked) relaunchAt = performance.now() + 800;
      else say('Essai terminé : score ' + fmtN(r.score) + '. Appuie sur « Relancer » pour un autre essai.');
    }

    /* ----- mesures et historique ----- */
    function measure(force) {
      if (!arena) return;
      const now = performance.now(); if (!force && now - lastMeas < 120) return; lastMeas = now;
      const r = arena.result(), tm = r.teams[0];
      el('ltN').textContent = launches; el('ltT').textContent = P.fmtTime(r.t) + ' sur ' + P.fmtTime(sc.duration);
      el('ltMeals').textContent = tm.meals;
      const e = Math.max(0, tm.energy || 0);
      el('ltEBar').style.width = clamp(e / 250, 0, 1) * 100 + '%'; el('ltEVal').textContent = Math.round(e);
      el('ltDist').textContent = Math.round(tm.dist) + ' px';
      el('ltScoreLbl').textContent = 'Score (' + rule(sc.score).toLowerCase() + ')'; el('ltScore').textContent = fmtN(r.score);
    }
    function renderHist() {
      histDirty = false;
      const ul = el('ltHistList'), sum = el('ltHistSum');
      ul.innerHTML = hist.slice(-12).reverse().map(h => `<li><b>n° ${h.n}</b> score ${fmtN(h.score)}, ${h.meals} repas, ${P.fmtTime(h.t)}${h.dead ? ', morte' : ''}</li>`).join('');
      if (!hist.length) sum.textContent = 'Aucun essai terminé.';
      else { const m = hist.reduce((a, h) => a + h.score, 0) / hist.length, b = Math.max(...hist.map(h => h.score)); sum.textContent = `${hist.length} essai${hist.length > 1 ? 's' : ''}. Moyenne ${fmtN(m)}, meilleur ${fmtN(b)}.`; }
      dotChart(el('ltHistCv'), [{ vals: hist.map(h => h.score), color: BCOL[1], label: hist.length ? 'Tous les essais' : '' }], { bottom: 20 });
    }
    el('ltHistClear').addEventListener('click', () => { hist = []; histDirty = true; renderHist(); });

    /* ----- dessin : arène, schéma, traceur ----- */
    function overlay() {
      const g = rend.g, cam = rend.cam, d = rend.d, z = cam.z, k = z * d;
      g.setTransform(k, 0, 0, k, -cam.x * k + rend.cw * d / 2, -cam.y * k + rend.ch * d / 2);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      const X = x => cam.x + S.wrap(x - cam.x, W), Y = y => cam.y + S.wrap(y - cam.y, H);
      g.font = (12 / z) + 'px Bahnschrift,"Segoe UI",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'bottom';
      if (sc.goal) {
        const x = X(sc.goal[0]), y = Y(sc.goal[1]);
        g.fillStyle = 'rgba(15,127,98,.14)'; g.strokeStyle = '#0f7f62'; g.lineWidth = 2 / z; g.setLineDash([7 / z, 5 / z]);
        g.beginPath(); g.arc(x, y, sc.goal[2], 0, 6.2832); g.fill(); g.stroke(); g.setLineDash([]);
        g.fillStyle = '#0f7f62'; g.fillText('But', x, y - sc.goal[2] - 3 / z);
      }
      const x = X(sc.start.x), y = Y(sc.start.y);
      g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = 1.6 / z;
      g.beginPath(); g.arc(x, y, 3.5 / z + 1, 0, 6.2832); g.fill();
      if (sc.start.a !== null) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(sc.start.a) * 26, y + Math.sin(sc.start.a) * 26); g.stroke(); }
      g.fillStyle = DIM; g.fillText('Départ', x, y - 8 / z);
    }
    function drawArena() {
      if (!rend || !arena) return;
      if (followChk.checked) {
        const c = insp && !insp.dead ? insp : (arena.focus.dead ? null : arena.focus);
        if (c) { rend.cam.x += S.wrap(c.x - rend.cam.x, W) * 0.22; rend.cam.y += S.wrap(c.y - rend.cam.y, H) * 0.22; rend.norm(); }
      }
      rend.selected = insp; rend.draw(paused);
      overlay();
    }
    function drawNetNow() {
      if (!insp) return;
      layout = P.drawNet(netCv, insp.net, insp.w, insp.layers, { selected: tracer.map(t => ({ layer: t.l, idx: t.i })), radius: Math.max(...insp.net.sizes) > 30 ? 4 : 5.5, font: '11px Bahnschrift,"Segoe UI",sans-serif' });
    }
    netCv.addEventListener('click', e => {
      if (!layout || !insp) return;
      const r = netCv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      let best = null, bd = (layout.r + 6) ** 2;
      layout.xs.forEach((x, l) => layout.ys[l].forEach((y, i) => { const dd = (x - mx) ** 2 + (y - my) ** 2; if (dd < bd) { bd = dd; best = { l, i }; } }));
      if (!best) return;
      const at = tracer.findIndex(t => t.l === best.l && t.i === best.i);
      if (at >= 0) tracer.splice(at, 1);
      else if (tracer.length >= 6) { toast('Le traceur suit 6 neurones au plus : retires-en un d\'abord.', 'warn'); return; }
      else { const used = tracer.map(t => t.color), col = TCOL.find(c => !used.includes(c)) || TCOL[0]; tracer.push({ l: best.l, i: best.i, color: col, vals: [], name: nameOfNeuron(insp.net, best.l, best.i) }); }
      renderLegend(); traceDirty = true; drawNetNow();
    });
    function renderLegend() {
      el('ltLegend').innerHTML = tracer.length ? tracer.map((t, k) => `<button class="lt-chip" data-k="${k}" title="Retirer cette courbe" aria-label="Retirer la courbe ${esc(t.name)}"><i style="background:${t.color}"></i>${esc(t.name)}</button>`).join('')
        : '<span class="note" style="margin:0">Aucune courbe : clique un neurone du schéma.</span>';
    }
    el('ltLegend').addEventListener('click', e => { const b = e.target.closest('.lt-chip'); if (!b) return; tracer.splice(+b.dataset.k, 1); renderLegend(); traceDirty = true; drawNetNow(); });
    el('ltTrClear').addEventListener('click', () => { tracer = []; renderLegend(); traceDirty = true; drawNetNow(); });
    function drawTrace() {
      traceDirty = false;
      const s = P.prep(traceCv); if (!s) return;
      const { g, w, h } = s, x0 = 34, x1 = w - 8, y0 = h - 10, y1 = 8;
      let lo = -1, hi = 1;
      for (const t of tracer) for (const v of t.vals) { if (v < lo) lo = v; if (v > hi) hi = v; }
      const Y = v => y0 + (y1 - y0) * (v - lo) / (hi - lo);
      g.font = FONT; g.fillStyle = DIM; g.strokeStyle = RULE; g.textAlign = 'right'; g.textBaseline = 'middle';
      for (const v of [lo, 0, hi]) { g.globalAlpha = v === 0 ? .8 : .4; g.beginPath(); g.moveTo(x0, Y(v)); g.lineTo(x1, Y(v)); g.stroke(); g.globalAlpha = 1; g.fillText(fmt(v, v % 1 ? 1 : 0), x0 - 5, Y(v)); }
      if (!tracer.length) { g.textAlign = 'center'; g.fillText('Clique un neurone du schéma pour tracer sa valeur.', (x0 + x1) / 2, h / 2 - 20); return; }
      g.lineWidth = 1.6; g.lineJoin = 'round';
      for (const t of tracer) {
        g.strokeStyle = t.color; g.beginPath();
        t.vals.forEach((v, j) => { const x = x0 + (x1 - x0) * j / 299; if (j) g.lineTo(x, Y(v)); else g.moveTo(x, Y(v)); });
        g.stroke();
      }
    }
    function updVals() {
      const c = insp; if (!c || !inEls.length) return;
      const set = (e, v) => { const t = Number.isFinite(v) ? v.toFixed(2).replace('.', ',') : '–'; if (e.textContent !== t) { e.textContent = t; e.dataset.s = v > 0.05 ? 'p' : v < -0.05 ? 'n' : 'z'; } };
      const l0 = c.layers[0], lo = c.layers[c.layers.length - 1];
      for (let i = 0; i < inEls.length; i++) set(inEls[i], l0[i]);
      for (let i = 0; i < outEls.length; i++) set(outEls[i], lo[i]);
      for (let i = 0; i < memEls.length; i++) set(memEls[i], c.mem ? c.mem[i] : 0);
      set(sigEl, c.signal || 0);
    }

    /* ----- souris sur l'arène ----- */
    let drag = null;
    cv.addEventListener('pointerdown', e => {
      if (!rend) return;
      drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false }; cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', e => {
      if (!drag || !rend) return;
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
      if (drag.moved) { rend.panBy(e.clientX - drag.x, e.clientY - drag.y); if (followChk.checked) followChk.checked = false; }
      drag.x = e.clientX; drag.y = e.clientY;
    });
    cv.addEventListener('pointerup', e => {
      if (!drag) return; const d = drag; drag = null;
      if (d.moved || !arena || !rend) return;
      const r = cv.getBoundingClientRect(), w = rend.toWorld(e.clientX - r.left, e.clientY - r.top);
      const c = arena.sim.pick(w.x, w.y, Math.max(16, 14 / rend.cam.z));
      if (c) inspect(c);
    });
    cv.addEventListener('pointercancel', () => { drag = null; });
    cv.addEventListener('wheel', e => {
      if (!rend) return; e.preventDefault();
      const r = cv.getBoundingClientRect(); rend.zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.15 : 1 / 1.15);
    }, { passive: false });
    cv.addEventListener('keydown', e => {
      if (!rend) return;
      if (e.key === ' ') { e.preventDefault(); playBtn.click(); }
      else if (e.key === 'n' || e.key === 'N') stepBtn.click();
      else if (e.key === '+' || e.key === '=') rend.setRel(rend.rel * 1.25);
      else if (e.key === '-') rend.setRel(rend.rel / 1.25);
    });
    el('ltZin').addEventListener('click', () => rend && rend.setRel(rend.rel * 1.3));
    el('ltZout').addEventListener('click', () => rend && rend.setRel(rend.rel / 1.3));
    el('ltFit').addEventListener('click', () => { if (rend) { rend.resetView(); followChk.checked = false; } });
    if (window.ResizeObserver) {
      new ResizeObserver(() => { if (rend) rend.resize(); }).observe(frameEl);
      // le tableau de bord suit la taille de la fenêtre : les graphiques se redessinent à la nouvelle taille
      new ResizeObserver(() => { traceDirty = histDirty = true; }).observe(root);
    }

    /* ----- réglages ----- */
    selScn.addEventListener('change', () => newTrial(true));
    selScn.addEventListener('lt-refilled', () => { el('ltScnNote').innerHTML = scnLine(LS.getScenario(selScn.value)); el('ltScnNote').title = el('ltScnNote').textContent; });
    selBrain.addEventListener('change', () => newTrial(true));
    seedMode.addEventListener('change', () => newTrial(true));
    seedIn.addEventListener('change', () => newTrial(true));
    const onDraft = debounce(() => { if (autoChk.checked && selBrain.value === DRAFT) { resetHist(); if (tabOn('test')) launch(); else pending = true; } }, 400);
    LS.on('draft', e => { if (e && ['meta', 'saved', 'detach'].includes(e.reason)) return; onDraft(); });
    LS.on('tab', e => { if (e.tab === 'test') { if (!arena || pending) launch(); if (rend) rend.resize(); traceDirty = histDirty = true; } });
    LS.on('view', e => { if (e.view === 'lab' && LS.tab === 'test') { if (!arena || pending) launch(); if (rend) rend.resize(); } });
    renderLegend(); renderLog(); renderHist();

    /* ----- une image ----- */
    function frame(now) {
      if (!arena) { if (!ended) launch(); return; }
      if (ended && relaunchAt && now >= relaunchAt) { launch(); return; }
      if (!paused && !arena.done) {
        applyForce();
        const spd = SPEEDS[spdI][0];
        if (spd === 0) {
          const t0 = performance.now();
          do { let ok = true; for (let i = 0; i < 20 && ok; i++) ok = stepOnce(false); if (!ok) break; } while (performance.now() - t0 < 12 && !paused && !arena.done);
        } else {
          acc += spd; let n = Math.floor(acc); acc -= n;
          if (reducedMq.matches) { n = Math.min(n, 1); acc = 0; }
          for (let i = 0; i < n; i++) if (!stepOnce(false)) break;
        }
      }
      drawArena(); measure(false);
      if (logDirty) renderLog();
      if (histDirty) renderHist();
      if (now - lastNet > 50) { lastNet = now; drawNetNow(); updVals(); }
      if (traceDirty && now - lastTrace > 80) { lastTrace = now; drawTrace(); }
    }
    return { frame, setScenario(id) { if (LS.getScenario(id)) { selScn.value = id; resetHist(); if (tabOn('test')) launch(); else pending = true; } }, setBrain(v) { selBrain.value = v; if (selBrain.selectedIndex < 0) selBrain.value = DRAFT; } };
  })();

  /* =====================================================================
     COMPARER : banc d'essai, duel, tournée des scénarios
     ===================================================================== */
  const Bench = (() => {
    const root = $('lw-bench');
    root.innerHTML = `
    <div class="lt-wrap lt-board lt-bboard">
      <div class="lt-bgrid lt-col" aria-label="Réglages de la comparaison">
        <section class="lt-card">
          <h3>Qui joue</h3>
          <p class="note">Choisis de 1 à 4 cerveaux. Les fiches vides sont ignorées.</p>
          <div class="lt-slots" id="lbSlots"></div>
        </section>
        <section class="lt-card">
          <h3>Dans quelles conditions</h3>
          <label class="lt-f">Scénario<select id="lbScn"></select></label>
          <p class="lt-scnnote" id="lbScnNote"></p>
          <div class="row" style="margin:10px 0 4px">
            <div class="seg" id="lbMode" role="group" aria-label="Mode de comparaison">
              <button data-m="solo" aria-pressed="true" title="Chaque cerveau joue seul, avec les mêmes graines">Chacun seul, mêmes graines</button>
              <button data-m="duel" aria-pressed="false" title="Tous les cerveaux dans la même arène">Duel dans la même arène</button>
            </div>
          </div>
          <p class="note" id="lbModeNote"></p>
          <div class="lt-numrow">
            <label class="lt-f">Essais<input type="number" id="lbTrials" min="1" max="100" step="1" value="12"></label>
            <label class="lt-f">Graine de départ<input type="number" id="lbSeed" min="0" step="1" value="1"></label>
          </div>
          <div class="row" style="margin-top:12px">
            <button class="primary" id="lbRun">Lancer la comparaison</button>
            <button id="lbCancel" disabled>Annuler</button>
          </div>
        </section>
        <section class="lt-card">
          <h3>Tournée des scénarios</h3>
          <p class="note">Les cerveaux choisis jouent chacun des scénarios d'une espèce, chacun seul. Tu vois d'un coup d'œil où ils sont forts.</p>
          <label class="lt-f">Espèce testée
            <select id="lbSp"><option value="0">Herbivore</option><option value="1">Prédateur</option><option value="2">Charognard</option></select></label>
          <p class="note" id="lbTourNote"></p>
          <button id="lbTour">Lancer la tournée</button>
        </section>
      </div>

      <div class="lt-col lt-rescol">
        <h3 class="lt-colh">Résultats</h3>
        <div class="lt-progress" id="lbProg" hidden>
          <div class="lt-pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="lbPbar"><i id="lbPfill"></i></div>
          <p class="note" id="lbPtxt"></p>
        </div>
        <section class="lt-results" id="lbRes" aria-live="polite">
          <p class="lt-empty">Rien à comparer encore. Choisis au moins un cerveau et un scénario à gauche, puis lance la comparaison.</p>
        </section>
      </div>
    </div>`;

    const slotsEl = $('lbSlots'), selScn = $('lbScn'), runBtn = $('lbRun'), cancelBtn = $('lbCancel'), tourBtn = $('lbTour');
    let mode = 'solo', job = null, last = null, slotSels = [];
    slotsEl.innerHTML = [0, 1, 2, 3].map(i => `<div class="lt-slot"><i class="dot" style="--c:${BCOL[i]}"></i><select id="lbB${i}" aria-label="Cerveau ${i + 1}"></select></div>`).join('');
    slotSels = [0, 1, 2, 3].map(i => $('lbB' + i));
    regScnSel(selScn, 'meadow');
    const firstRec = LS.list()[0];
    regBrainSel(slotSels[0], true, DRAFT); regBrainSel(slotSels[1], true, firstRec ? firstRec.id : ''); regBrainSel(slotSels[2], true, ''); regBrainSel(slotSels[3], true, '');

    const MODE_NOTES = {
      solo: 'Chaque cerveau joue seul les mêmes essais (graines de départ, +1, +2…). La comparaison est équitable.',
      duel: 'À chaque essai, tous les cerveaux sont dans la même arène et se disputent la nourriture. Il en faut au moins deux. Le gagnant est celui qui a le meilleur score.',
    };
    function updNotes() {
      $('lbModeNote').textContent = MODE_NOTES[mode];
      $('lbScnNote').innerHTML = scnLine(LS.getScenario(selScn.value));
      const sp = +$('lbSp').value, n = LS.listScenarios().filter(s => s.sp === sp).length;
      $('lbTourNote').textContent = n + ' scénario' + (n > 1 ? 's' : '') + ' pour un ' + SPN[sp] + '. Chaque case utilise le nombre d\'essais choisi à gauche.';
    }
    $('lbMode').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return; mode = b.dataset.m;
      $('lbMode').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.m === mode)); updNotes();
    });
    selScn.addEventListener('change', () => { const s = LS.getScenario(selScn.value); if (s) $('lbSp').value = s.sp; updNotes(); });
    selScn.addEventListener('lt-refilled', updNotes);
    $('lbSp').addEventListener('change', updNotes);
    LS.on('scenarios', updNotes);
    $('lbSp').value = (LS.getScenario(selScn.value) || { sp: 0 }).sp; updNotes();

    /* ----- lancement ----- */
    function gather() {
      const out = [], seen = {};
      slotSels.forEach((s, i) => {
        if (!s.value) return;
        const spec = brainSpec(s.value); if (!spec) return;
        let label = brainName(s.value); seen[label] = (seen[label] || 0) + 1; if (seen[label] > 1) label += ' (' + seen[label] + ')';
        out.push({ spec, label, color: BCOL[i], recId: brainRecId(s.value) });
      });
      return out;
    }
    function start(kind) {
      if (job) return;
      const entries = gather();
      const m = kind === 'tour' ? 'solo' : mode;
      if (!entries.length) { toast('Choisis au moins un cerveau.', 'warn'); return; }
      if (m === 'duel' && entries.length < 2) { toast('Un duel demande au moins deux cerveaux.', 'warn'); return; }
      const scns = kind === 'tour' ? LS.listScenarios().filter(s => s.sp === +$('lbSp').value) : [LS.getScenario(selScn.value)];
      if (!scns.length || !scns[0]) { toast('Aucun scénario pour cette espèce.', 'warn'); return; }
      const trials = Math.round(numOf($('lbTrials'), 12, 1, 100)), seed = Math.max(0, Math.floor(numOf($('lbSeed'), 1, 0, 1e9)));
      job = { kind, entries, scns, mode: m, trials, seed, i: 0, bench: null, results: [], elapsed: 0, last: performance.now() };
      last = null; nextBench();
      runBtn.disabled = tourBtn.disabled = true; cancelBtn.disabled = false; $('lbProg').hidden = false;
      render();
    }
    function nextBench() {
      const s = job.scns[job.i];
      try { job.bench = new L.Bench(s, job.entries.map(e => ({ brain: e.spec, label: e.label })), { trials: job.trials, seed: job.seed, mode: job.mode }); }
      catch (e) { toast('Impossible de lancer : ' + e.message, 'err'); stop(); }
    }
    function stop() { job = null; runBtn.disabled = tourBtn.disabled = false; cancelBtn.disabled = true; $('lbProg').hidden = true; }
    runBtn.addEventListener('click', () => start('bench'));
    tourBtn.addEventListener('click', () => start('tour'));
    cancelBtn.addEventListener('click', () => { if (job) { toast('Comparaison annulée.', 'info'); stop(); render(); } });

    function frame(now) {
      if (!job || !job.bench) return;
      job.elapsed += Math.min(100, now - job.last); job.last = now;
      const more = job.bench.step(12);
      const prog = (job.i + job.bench.progress) / job.scns.length;
      $('lbPfill').style.width = (prog * 100).toFixed(1) + '%'; $('lbPbar').setAttribute('aria-valuenow', Math.round(prog * 100));
      $('lbPtxt').textContent = Math.round(prog * 100) + ' %, ' + mmss(job.elapsed) + ' écoulées' +
        (job.kind === 'tour' ? '. Scénario ' + Math.min(job.i + 1, job.scns.length) + ' sur ' + job.scns.length + ' : ' + job.scns[job.i].name : '.');
      if (!more) {
        job.results.push({ scn: job.scns[job.i], sum: job.bench.summary() });
        job.i++;
        if (job.i >= job.scns.length) { last = { kind: job.kind, entries: job.entries, mode: job.mode, trials: job.trials, seed: job.seed, results: job.results, elapsed: job.elapsed }; stop(); }
        else nextBench();
        render();
      }
    }

    /* ----- résultats ----- */
    function render() {
      const res = $('lbRes');
      const src = job && job.results.length ? job : last;
      if (!src) { res.innerHTML = '<p class="lt-empty">Rien à comparer encore. Choisis au moins un cerveau et un scénario à gauche, puis lance la comparaison.</p>'; return; }
      const top = res.parentElement.scrollTop;
      if (src.kind === 'tour') renderTour(res, src); else renderBench(res, src);
      res.parentElement.scrollTop = top;
    }
    // la colonne des résultats change de largeur avec la fenêtre : le nuage de points se redessine
    if (window.ResizeObserver) {
      let rw = 0;
      new ResizeObserver(() => { const w = $('lbRes').clientWidth; if (w && w !== rw) { rw = w; if ($('lbDots') && !job) render(); } }).observe($('lbRes'));
    }
    function renderBench(res, src) {
      const r = src.results[0], sum = r.sum, scn = r.scn;
      const bestMean = Math.max(...sum.map(s => s.score.mean));
      let h = `<h3>${esc(scn.name)}, ${src.trials} essais, graine ${src.seed}</h3>
        <p class="note">${src.mode === 'duel' ? 'Duel dans la même arène.' : 'Chacun seul, mêmes graines.'} Score : ${esc(rule(scn.score).toLowerCase())}.${last ? ' Calculé en ' + mmss(src.elapsed) + '.' : ''}</p>
        <div class="lt-tablewrap"><table class="lt-table"><thead><tr><th scope="col">Cerveau</th><th scope="col">Score moyen</th><th scope="col">Médiane</th><th scope="col">Min</th><th scope="col">Max</th><th scope="col">Repas</th><th scope="col">Survie</th><th scope="col">Morts</th>${src.mode === 'duel' ? '<th scope="col">Victoires</th>' : ''}<th scope="col"></th></tr></thead><tbody>`;
      sum.forEach((s, i) => {
        const e = src.entries[i], best = sum.length > 1 && s.score.mean === bestMean;
        h += `<tr class="${best ? 'lt-best' : ''}"><th scope="row"><i class="dot" style="--c:${e.color}"></i> ${esc(s.label)}${best ? ' <span class="lt-tag">meilleur</span>' : ''}</th>
          <td><b>${fmt(s.score.mean)}</b> <small>± ${fmt(s.score.sd)}</small></td><td>${fmt(s.score.median)}</td><td>${fmt(s.score.min)}</td><td>${fmt(s.score.max)}</td>
          <td>${fmt(s.meals.mean)}</td><td>${fmt(s.survival.mean, 0)} s</td><td>${s.deaths} sur ${s.trials}</td>${src.mode === 'duel' ? `<td>${s.wins}</td>` : ''}
          <td>${e.recId ? `<button class="lt-small" data-keep="${i}" title="Écrit ce score dans la fiche de la bibliothèque">Garder ce score dans la fiche</button>` : '<small>fiche non enregistrée</small>'}</td></tr>`;
      });
      h += '</tbody></table></div>';
      h += '<canvas class="chart lt-dotcv" id="lbDots" aria-label="Score de chaque essai, une colonne par cerveau, trait de la moyenne"></canvas><p class="note">Un point par essai, le trait épais est la moyenne.</p>';
      res.innerHTML = h;
      dotChart($('lbDots'), sum.map((s, i) => ({ vals: s.scores, color: src.entries[i].color, label: s.label })));
      res.querySelectorAll('[data-keep]').forEach(b => b.addEventListener('click', () => keep(src, +b.dataset.keep)));
    }
    function keep(src, i) {
      const e = src.entries[i], s = src.results[0].sum[i], scn = src.results[0].scn, rec = LS.get(e.recId);
      if (!rec) { toast('Cette fiche n\'existe plus.', 'warn'); return; }
      LS.save(Object.assign({}, rec, { bench: { scenario: scn.id, name: scn.name, mean: s.score.mean, sd: s.score.sd, trials: s.trials, at: Date.now() } }));
      toast('Score gardé dans la fiche « ' + rec.name + ' ».');
    }
    function renderTour(res, src) {
      const done = src.results.length, total = src.scns ? src.scns.length : src.results.length;
      let h = `<h3>Tournée des scénarios pour un ${SPN[src.results[0].scn.sp]}</h3><p class="note">Score moyen sur ${src.trials} essais. Plus la case est verte, mieux le cerveau s'en sort sur cette ligne (les scores ne se comparent pas d'une ligne à l'autre). En gras : le meilleur de la ligne.${job ? ' Tournée en cours : ' + done + ' sur ' + total + '.' : ''}</p>
        <div class="lt-tablewrap"><table class="lt-table lt-heat"><thead><tr><th scope="col">Scénario</th>`;
      src.entries.forEach(e => { h += `<th scope="col"><i class="dot" style="--c:${e.color}"></i> ${esc(e.label)}</th>`; });
      h += '</tr></thead><tbody>';
      const wins = src.entries.map(() => 0);
      for (const r of src.results) {
        const means = r.sum.map(s => s.score.mean), lo = Math.min(...means), hi = Math.max(...means);
        h += `<tr><th scope="row">${esc(r.scn.name)}<br><small>${esc(rule(r.scn.score))}</small></th>`;
        r.sum.forEach((s, i) => {
          const t = hi - lo < 1e-9 ? 0 : (s.score.mean - lo) / (hi - lo), best = s.score.mean === hi && src.entries.length > 1 && hi - lo > 1e-9;
          if (best) wins[i]++;
          h += `<td class="${best ? 'lt-bestc' : ''}" style="background:rgba(15,127,98,${(0.05 + t * 0.4).toFixed(2)})">${best ? '<b>' : ''}${fmt(s.score.mean)}${best ? '</b>' : ''} <small>± ${fmt(s.score.sd)}</small></td>`;
        });
        h += '</tr>';
      }
      if (src.entries.length > 1) h += `<tr class="lt-sumrow"><th scope="row">Lignes gagnées</th>${wins.map(w => `<td>${w}</td>`).join('')}</tr>`;
      h += '</tbody></table></div>';
      res.innerHTML = h;
    }
    LS.on('lib', () => { /* les noms des fiches ne changent pas les résultats déjà calculés */ });
    return { frame, setScenario(id) { if (LS.getScenario(id)) { selScn.value = id; selScn.dispatchEvent(new Event('change')); } } };
  })();

  /* =====================================================================
     ENTRAÎNER : algorithme génétique
     ===================================================================== */
  const Train = (() => {
    const root = $('lw-train');
    const MS = { light: 4, normal: 12, full: 40 };
    root.innerHTML = `
    <div class="lt-wrap lt-board">
      <div class="lt-tgrid">
        <section class="lt-card lt-opts lt-col" aria-label="Réglages de l'entraînement">
          <h3>Point de départ</h3>
          <label class="lt-f">Cerveau de départ<select id="ltrBrain"></select></label>
          <label class="lt-f">Scénario d'entraînement<select id="ltrScn"></select></label>
          <p class="lt-scnnote" id="ltrScnNote"></p>
          <label class="chk"><input type="checkbox" id="ltrStaged"> Entraînement par étapes</label>
          <div id="ltrStageBox" hidden>
            <p class="note">Une liste de scénarios dans l'ordre. On passe au suivant quand le score visé de l'étape est atteint : un nouvel entraînement repart du meilleur cerveau.</p>
            <ol class="lt-stages" id="ltrStages"></ol>
            <div class="row">
              <button id="ltrAddStage" class="lt-small">Ajouter le scénario choisi comme étape</button>
              <label class="lt-inline">Score visé <input type="number" id="ltrStageTarget" value="10" step="1" style="width:5.5em"></label>
            </div>
          </div>

          <h3>Le monde des individus</h3>
          ${slHtml('ltrPop', 'Taille de la population', 4, 120, 1, 24, 'Plus il y a d\'individus, plus la recherche est large, mais plus chaque génération est lente.')}
          ${slHtml('ltrElite', 'Élite gardée telle quelle', 0, 20, 1, 3, 'Les meilleurs passent à la génération suivante sans changer, pour ne jamais perdre le progrès.')}
          ${slHtml('ltrTrials', 'Essais par individu', 1, 8, 1, 2, 'Le score d\'un individu est la moyenne de ses essais. Plus il y en a, moins le hasard compte.')}
          ${slHtml('ltrDur', 'Durée max d\'un essai', 0, 300, 5, 0, '0 garde la durée du scénario. Raccourcir accélère beaucoup l\'entraînement.')}
          <label class="chk"><input type="checkbox" id="ltrFresh" checked> Nouvelles graines à chaque génération</label>
          <p class="note lt-hint">Évite qu'un cerveau apprenne un seul monde par cœur. Décoche pour des essais strictement identiques.</p>
          <label class="chk"><input type="checkbox" id="ltrKeep" checked> Garder le cerveau de départ intact dans la population</label>

          <h3>Les mutations</h3>
          ${slHtml('ltrRate', 'Part des poids mutés', 1, 100, 1, 15, 'Quelle proportion des poids bouge à chaque naissance.')}
          ${slHtml('ltrSize', 'Force des mutations', 0.02, 1, 0.02, 0.3, 'De combien un poids bouge, en moyenne.')}
          ${slHtml('ltrBig', 'Grands sauts', 0, 50, 1, 10, 'Part des mutations qui sont 4 fois plus fortes. Utile pour sortir d\'une impasse.')}
          ${slHtml('ltrCross', 'Croisement', 0, 100, 1, 60, 'Chance qu\'un enfant mélange les neurones de deux parents.')}
          <label class="chk"><input type="checkbox" id="ltrBody"> Le corps évolue aussi</label>
          <p class="note lt-hint">Vitesse, vision, taille, agilité et champ de vision mutent avec le cerveau.</p>
          <p class="note lt-hint" id="ltrLive">Ces quatre curseurs de mutation, le croisement, le corps, les graines et la durée agissent tout de suite, même en plein entraînement.</p>

          <h3>Quand s'arrêter</h3>
          <div class="lt-numrow">
            <label class="lt-f">Générations max<input type="number" id="ltrMaxGen" min="0" step="1" value="60"></label>
            <label class="lt-f">Score visé<input type="number" id="ltrTarget" step="1" placeholder="aucun"></label>
          </div>
          <p class="note">0 génération = sans limite. En étapes, la limite compte pour chaque étape.</p>
          <label class="lt-f">Graine<input type="number" id="ltrSeed" min="0" step="1" value="1"></label>
        </section>

        <section class="lt-run">
          <div class="lt-card lt-tcurve">
            <h3>Progression</h3>
            <div class="row">
              <button class="primary" id="ltrStart">Lancer l'entraînement</button>
              <button id="ltrPause" disabled>Mettre en pause</button>
              <button id="ltrStop" disabled>Arrêter</button>
              <label class="lt-inline">Vitesse de calcul
                <select id="ltrSpeed" aria-label="Millisecondes de calcul par image"><option value="light">Léger (interface fluide)</option><option value="normal" selected>Normal</option><option value="full">À fond</option></select></label>
            </div>
            <div class="lt-pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="ltrPbar"><i id="ltrPfill"></i></div>
            <p class="lt-status" id="ltrStatus">Choisis un cerveau et un scénario, puis lance l'entraînement.</p>
            <canvas class="chart lt-curve" id="ltrCurve" aria-label="Score du meilleur, de la moyenne et du pire par génération"></canvas>
            <p class="key"><span><i class="dot" style="--c:var(--herb)"></i> Meilleur</span><span><i class="dot" style="--c:var(--ink)"></i> Moyenne</span><span><i class="dot" style="--c:var(--pred)"></i> Pire</span></p>
          </div>

          <div class="lt-tside">
          <div class="lt-card" id="ltrBestBox">
            <h3>Le meilleur de tous les temps</h3>
            <p id="ltrBest" class="lt-bestline">Pas encore de génération terminée.</p>
            <div class="row">
              <button id="ltrWatch" disabled>Voir le meilleur jouer</button>
              <button id="ltrToDraft" disabled>Prendre le meilleur dans l'éditeur</button>
              <button id="ltrSave" disabled>Enregistrer le meilleur dans la bibliothèque</button>
            </div>
            <div class="lt-watch" id="ltrWatchBox" hidden>
              <div class="lt-frame lt-small-frame" id="ltrFrame"><canvas id="ltrCv" aria-label="Le meilleur cerveau en train de jouer le scénario d'entraînement"></canvas></div>
              <p class="note" id="ltrWatchNote"></p>
            </div>
          </div>

          <div class="lt-card">
            <h3>Les 10 meilleurs de la dernière génération</h3>
            <div class="lt-tablewrap"><table class="lt-table" id="ltrTop"><tbody><tr><td>Rien pour l'instant.</td></tr></tbody></table></div>
          </div>
          </div>
        </section>
      </div>
    </div>`;

    const el = id => $(id);
    regBrainSel(el('ltrBrain'), false, DRAFT); regScnSel(el('ltrScn'), 'meadow');
    const optIds = ['ltrPop', 'ltrElite', 'ltrTrials', 'ltrRate', 'ltrSize', 'ltrBig', 'ltrCross', 'ltrDur'];
    const fm = {
      ltrPop: v => v + ' individus', ltrElite: v => v + (v > 1 ? ' élites' : ' élite'), ltrTrials: v => v + (v > 1 ? ' essais' : ' essai'),
      ltrDur: v => v ? v + ' s' : 'celle du scénario', ltrRate: v => v + ' %', ltrSize: v => fmt(v, 2), ltrBig: v => v + ' %', ltrCross: v => v + ' %',
    };
    optIds.forEach(id => bindSl(id, fm[id], () => liveOpts()));
    el('ltrScn').addEventListener('change', () => { el('ltrScnNote').innerHTML = scnLine(LS.getScenario(el('ltrScn').value)); });
    el('ltrScn').addEventListener('lt-refilled', () => el('ltrScn').dispatchEvent(new Event('change')));
    el('ltrScn').dispatchEvent(new Event('change'));
    ['ltrFresh', 'ltrBody'].forEach(id => el(id).addEventListener('change', liveOpts));

    let tr = null, stages = [], si = 0, state = 'idle', hist = [], lastTop = [], stageStart = 0, stageList = [], elapsed = 0, lastT = 0, curveDirty = true, hover = -1;
    let stageUi = [];   // étapes choisies : { id, target }
    const stagedChk = el('ltrStaged');

    function liveOpts() {
      if (!tr) return;
      const o = tr.trainer.o;
      o.mutRate = +el('ltrRate').value / 100; o.mutSize = +el('ltrSize').value; o.bigJump = +el('ltrBig').value / 100; o.cross = +el('ltrCross').value / 100;
      o.body = el('ltrBody').checked; o.freshSeeds = el('ltrFresh').checked; o.maxTicks = +el('ltrDur').value * 60;
    }
    function readOpts() {
      return { pop: +el('ltrPop').value, elite: +el('ltrElite').value, trials: +el('ltrTrials').value, mutRate: +el('ltrRate').value / 100, mutSize: +el('ltrSize').value,
        bigJump: +el('ltrBig').value / 100, cross: +el('ltrCross').value / 100, body: el('ltrBody').checked, freshSeeds: el('ltrFresh').checked,
        maxTicks: +el('ltrDur').value * 60, keepStart: el('ltrKeep').checked, seed: Math.max(0, Math.floor(numOf(el('ltrSeed'), 1, 0, 1e9))) };
    }

    /* ----- étapes ----- */
    stagedChk.addEventListener('change', () => { el('ltrStageBox').hidden = !stagedChk.checked; renderStages(); });
    function renderStages() {
      el('ltrStages').innerHTML = stageUi.length ? stageUi.map((s, i) => {
        const scn = LS.getScenario(s.id);
        return `<li><span class="lt-stn">${i + 1}</span><span class="lt-stname">${scn ? esc(scn.name) : 'Scénario supprimé'}</span>
          <label class="lt-inline">visé <input type="number" data-t="${i}" value="${s.target}" step="1" style="width:5em" aria-label="Score visé de l'étape ${i + 1}"></label>
          <button class="lt-small" data-up="${i}" ${i ? '' : 'disabled'} aria-label="Monter l'étape ${i + 1}">Monter</button>
          <button class="lt-small" data-dn="${i}" ${i < stageUi.length - 1 ? '' : 'disabled'} aria-label="Descendre l'étape ${i + 1}">Descendre</button>
          <button class="lt-small danger" data-rm="${i}" aria-label="Retirer l'étape ${i + 1}">Retirer</button></li>`;
      }).join('') : '<li class="note">Aucune étape : choisis un scénario plus haut et ajoute-le.</li>';
    }
    el('ltrAddStage').addEventListener('click', () => {
      if (stageUi.length >= 12) { toast('12 étapes au plus.', 'warn'); return; }
      stageUi.push({ id: el('ltrScn').value, target: numOf(el('ltrStageTarget'), 10, -1e6, 1e6) }); renderStages();
    });
    el('ltrStages').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const d = b.dataset;
      if (d.up !== undefined) { const i = +d.up; [stageUi[i - 1], stageUi[i]] = [stageUi[i], stageUi[i - 1]]; }
      else if (d.dn !== undefined) { const i = +d.dn; [stageUi[i + 1], stageUi[i]] = [stageUi[i], stageUi[i + 1]]; }
      else if (d.rm !== undefined) stageUi.splice(+d.rm, 1);
      renderStages();
    });
    el('ltrStages').addEventListener('change', e => { const t = e.target; if (t.dataset.t !== undefined) stageUi[+t.dataset.t].target = numOf(t, 10, -1e6, 1e6); });
    renderStages();

    /* ----- lancement ----- */
    function newTrainer(scn, base) {
      const t = new L.Trainer(scn, base, readOpts());
      const orig = t.nextGen.bind(t);
      t.nextGen = function () {   // garde les 10 meilleurs notés avant que la population soit renouvelée
        const base0 = this.base.w;
        lastTop = this.pop.slice().sort((a, b) => b.score - a.score).slice(0, 10).map(p => {
          let d = 0; for (let k = 0; k < p.w.length; k++) d += (p.w[k] - base0[k]) ** 2;
          return { score: p.score, trials: p.trials.slice(), dist: Math.sqrt(d / p.w.length), brain: { shape: this.base.shape, w: Float32Array.from(p.w), body: p.body ? Object.assign({}, p.body) : null } };
        });
        return orig();
      };
      return t;
    }
    function start() {
      if (tr && state !== 'done' && state !== 'idle') return;
      const base = brainSpec(el('ltrBrain').value);
      if (!base) { toast('Choisis un cerveau de départ valide.', 'warn'); return; }
      stageList = stagedChk.checked ? stageUi.map(s => ({ scn: LS.getScenario(s.id), target: s.target })).filter(s => s.scn) : [];
      if (stagedChk.checked && !stageList.length) { toast('Ajoute au moins une étape, ou décoche l\'entraînement par étapes.', 'warn'); return; }
      if (!stagedChk.checked) { const scn = LS.getScenario(el('ltrScn').value); if (!scn) { toast('Choisis un scénario.', 'warn'); return; } stageList = [{ scn, target: null }]; }
      si = 0; hist = []; lastTop = []; elapsed = 0; stageStart = 0;
      try { tr = { trainer: newTrainer(stageList[0].scn, base), startName: brainName(el('ltrBrain').value) }; }
      catch (e) { toast('Entraînement impossible : ' + e.message, 'err'); tr = null; return; }
      state = 'running'; lastT = performance.now(); curveDirty = true; stopWatch();
      ui(); renderTop(); renderBest();
    }
    function ui() {
      el('ltrStart').disabled = state === 'running' || state === 'paused';
      el('ltrPause').disabled = !(state === 'running' || state === 'paused'); el('ltrPause').textContent = state === 'paused' ? 'Reprendre' : 'Mettre en pause';
      el('ltrStop').disabled = !(state === 'running' || state === 'paused');
      const has = !!(tr && tr.trainer.bestEver);
      el('ltrWatch').disabled = el('ltrToDraft').disabled = el('ltrSave').disabled = !has;
      ['ltrBrain', 'ltrScn', 'ltrPop', 'ltrElite', 'ltrTrials', 'ltrKeep', 'ltrSeed', 'ltrStaged'].forEach(id => { el(id).disabled = state === 'running' || state === 'paused'; });
    }
    el('ltrStart').addEventListener('click', start);
    el('ltrPause').addEventListener('click', () => { if (state === 'running') state = 'paused'; else if (state === 'paused') { state = 'running'; lastT = performance.now(); } ui(); status(); });
    el('ltrStop').addEventListener('click', () => { if (tr) { state = 'done'; endMsg = 'Entraînement arrêté.'; ui(); status(); } });
    let endMsg = '';

    function target() { const s = stageList[si]; const t = s && s.target !== null && s.target !== undefined ? s.target : numOf2(el('ltrTarget')); return t; }
    function numOf2(e) { const v = parseFloat(String(e.value).replace(',', '.')); return Number.isFinite(v) ? v : null; }
    function status() {
      if (!tr) return;
      const t = tr.trainer, scn = stageList[si] ? stageList[si].scn : null;
      const pg = state === 'done' ? 1 : t.progress;
      el('ltrPfill').style.width = (pg * 100).toFixed(1) + '%'; el('ltrPbar').setAttribute('aria-valuenow', Math.round(pg * 100));
      const h = hist.length ? hist[hist.length - 1] : null;
      let s = '';
      if (state === 'done') s = endMsg;
      else if (state === 'paused') s = 'En pause à la génération ' + (t.gen + 1) + '.';
      else s = 'Génération ' + (t.gen + 1) + ', individu ' + Math.min(t.i + 1, t.o.pop) + ' sur ' + t.o.pop + '.';
      if (stageList.length > 1) s += ' Étape ' + (si + 1) + ' sur ' + stageList.length + (scn ? ' : ' + scn.name : '') + '.';
      if (h) s += ' Dernière génération : meilleur ' + fmtN(h.best) + ', moyenne ' + fmtN(h.mean) + '.';
      const tg = target(); if (tg !== null && state !== 'done') s += ' Score visé : ' + fmtN(tg) + '.';
      s += ' ' + mmss(elapsed) + ' de calcul.';
      el('ltrStatus').textContent = s;
    }
    function renderBest() {
      const b = tr && tr.trainer.bestEver, line = el('ltrBest');
      if (!b) { line.textContent = 'Pas encore de génération terminée.'; return; }
      const scn = stageList[si] ? stageList[si].scn : null;
      line.innerHTML = `Score <b>${fmtN(b.score)}</b>, trouvé à la génération <b>${b.gen + 1}</b>${scn ? ' dans « ' + esc(scn.name) + ' »' : ''}.`;
    }
    function renderTop() {
      const t = el('ltrTop');
      if (!lastTop.length) { t.innerHTML = '<tbody><tr><td>Rien pour l\'instant : la liste apparaît après la première génération.</td></tr></tbody>'; return; }
      t.innerHTML = '<thead><tr><th scope="col">Rang</th><th scope="col">Score moyen</th><th scope="col">Chaque essai</th><th scope="col">Écart au départ</th><th scope="col"></th></tr></thead><tbody>' +
        lastTop.map((p, i) => `<tr><th scope="row">${i + 1}</th><td><b>${fmtN(p.score)}</b></td><td>${p.trials.map(fmtN).join(', ')}</td><td>${fmt(p.dist, 3)}</td>
        <td><button class="lt-small" data-w="${i}">Voir jouer</button></td></tr>`).join('') + '</tbody>';
    }
    el('ltrTop').addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b && lastTop[+b.dataset.w]) startWatch(lastTop[+b.dataset.w].brain, 'Le n° ' + (+b.dataset.w + 1) + ' de la dernière génération'); });

    /* ----- une génération est finie ----- */
    function genDone(sum) {
      hist.push({ n: hist.length, best: sum.best, mean: sum.mean, worst: sum.worst, stage: si }); curveDirty = true;
      renderTop(); renderBest();
      const t = tr.trainer, maxGen = Math.floor(numOf(el('ltrMaxGen'), 0, 0, 1e6)), tg = target();
      const reached = tg !== null && sum.best >= tg, outOfGens = maxGen > 0 && t.gen - stageStart >= maxGen;
      if (reached || outOfGens) {
        if (si < stageList.length - 1) {
          si++; stageStart = 0;
          try { tr.trainer = newTrainer(stageList[si].scn, t.bestEver.brain); }
          catch (e) { state = 'done'; endMsg = 'Étape suivante impossible : ' + e.message; }
          if (state !== 'done') { toast('Étape ' + si + ' réussie : passage à « ' + stageList[si].scn.name + ' ».'); stopWatch(); }
        } else {
          state = 'done';
          endMsg = reached ? 'Score visé atteint : ' + fmtN(sum.best) + ' à la génération ' + (t.gen) + '.' : 'Nombre maximal de générations atteint (' + maxGen + ').';
          toast('Entraînement terminé. ' + endMsg, 'info', 4000);
        }
      }
      ui();
    }

    /* ----- courbe ----- */
    const curve = el('ltrCurve');
    function drawCurve() {
      curveDirty = false;
      const s = P.prep(curve); if (!s) return;
      const { g, w, h } = s, x0 = 42, x1 = w - 10, y0 = h - 36, y1 = 10;
      g.font = FONT;
      if (hist.length < 1) { g.fillStyle = DIM; g.textAlign = 'center'; g.fillText('La courbe apparaît après la première génération.', w / 2, h / 2); return; }
      let lo = Infinity, hi = -Infinity;
      for (const p of hist) { lo = Math.min(lo, p.worst); hi = Math.max(hi, p.best); }
      if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
      const pad = (hi - lo) * .06; lo -= pad; hi += pad;
      const n = hist.length, X = i => n === 1 ? (x0 + x1) / 2 : x0 + (x1 - x0) * i / (n - 1), Y = v => y0 + (y1 - y0) * (v - lo) / (hi - lo);
      g.strokeStyle = RULE; g.fillStyle = DIM; g.textBaseline = 'middle'; g.textAlign = 'right';
      for (let k = 0; k <= 3; k++) { const v = lo + (hi - lo) * k / 3; g.globalAlpha = .4; g.beginPath(); g.moveTo(x0, Y(v)); g.lineTo(x1, Y(v)); g.stroke(); g.globalAlpha = 1; g.fillText(fmtN(v), x0 - 5, Y(v)); }
      g.textAlign = 'center'; g.textBaseline = 'top';
      const stepX = Math.max(1, Math.ceil(n / 8));
      for (let i = 0; i < n; i += stepX) g.fillText(String(i + 1), X(i), y0 + 5);
      g.fillText('génération', (x0 + x1) / 2, y0 + 19); // sous les numéros, pour ne jamais les chevaucher
      // séparateurs d'étapes
      for (let i = 1; i < n; i++) if (hist[i].stage !== hist[i - 1].stage) { g.setLineDash([4, 4]); g.strokeStyle = DIM; g.beginPath(); g.moveTo(X(i) - 0.5 * (x1 - x0) / Math.max(1, n - 1), y1); g.lineTo(X(i) - 0.5 * (x1 - x0) / Math.max(1, n - 1), y0); g.stroke(); g.setLineDash([]); }
      const line = (key, col, wd) => {
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = wd; g.lineJoin = 'round'; g.beginPath();
        hist.forEach((p, i) => { if (i) g.lineTo(X(i), Y(p[key])); else g.moveTo(X(i), Y(p[key])); }); g.stroke();
        if (n < 40) hist.forEach((p, i) => { g.beginPath(); g.arc(X(i), Y(p[key]), 2.2, 0, 6.2832); g.fill(); });
      };
      line('worst', '#c8175d', 1.3); line('mean', INK, 1.6); line('best', '#0f7f62', 2.2);
      if (hover >= 0 && hover < n) {
        const p = hist[hover], x = X(hover);
        g.strokeStyle = DIM; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y1); g.lineTo(x, y0); g.stroke();
        const rows = [['Meilleur', p.best, '#0f7f62'], ['Moyenne', p.mean, INK], ['Pire', p.worst, '#c8175d']];
        const bw = 128, bh = 62; let bx = x + 10; if (bx + bw > w - 4) bx = x - 10 - bw;
        g.fillStyle = 'rgba(27,42,58,.96)'; g.fillRect(bx, y1 + 2, bw, bh);
        g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#b7c3c9'; g.fillText('Génération ' + (hover + 1), bx + 8, y1 + 12);
        rows.forEach((r, k) => { g.fillStyle = r[2] === INK ? '#e6ebe9' : r[2]; g.fillRect(bx + 8, y1 + 26 + k * 14 - 3, 6, 6); g.fillStyle = '#f4f6f5'; g.fillText(r[0] + ' ' + fmtN(r[1]), bx + 20, y1 + 26 + k * 14); });
      }
    }
    curve.addEventListener('pointermove', e => {
      const r = curve.getBoundingClientRect(), n = hist.length; if (n < 1) return;
      const x = e.clientX - r.left, i = n === 1 ? 0 : Math.round((x - 42) / (r.width - 52) * (n - 1));
      hover = clamp(i, 0, n - 1); curveDirty = true;
    });
    curve.addEventListener('pointerleave', () => { hover = -1; curveDirty = true; });

    /* ----- voir jouer ----- */
    let wArena = null, wRend = null, wBrain = null, wN = 0, wAt = 0;
    function startWatch(brain, label) {
      wBrain = brain; wN = 0; el('ltrWatchBox').hidden = false; el('ltrWatch').textContent = 'Arrêter de regarder';
      el('ltrWatchNote').textContent = label + ' joue « ' + (stageList[si] ? stageList[si].scn.name : '') + ' ».';
      newWatchArena();
    }
    function stopWatch() { wArena = null; wBrain = null; el('ltrWatchBox').hidden = true; el('ltrWatch').textContent = 'Voir le meilleur jouer'; }
    function newWatchArena() {
      const scn = stageList[si] ? stageList[si].scn : null; if (!scn || !wBrain) return;
      try { wArena = new L.Arena(scn, wBrain, { seed: 900 + wN++ }); } catch (e) { stopWatch(); return; }
      if (!wRend) { wRend = new P.Renderer(el('ltrCv'), wArena.sim); wRend.resize(); }
      wRend.sim = wArena.sim; wRend.needClear = true; wRend.selected = wArena.focus; wRend.cam.x = wArena.focus.x; wRend.cam.y = wArena.focus.y; wRend.setRel(2.4); wAt = 0;
    }
    el('ltrWatch').addEventListener('click', () => {
      if (wBrain) { stopWatch(); return; }
      if (tr && tr.trainer.bestEver) startWatch(tr.trainer.bestEver.brain, 'Le meilleur de tous les temps');
    });
    if (window.ResizeObserver) {
      new ResizeObserver(() => { if (wRend) wRend.resize(); }).observe(el('ltrFrame'));
      new ResizeObserver(() => { curveDirty = true; }).observe(curve);
    }

    /* ----- récupérer le meilleur ----- */
    function bestInfo() {
      const b = tr.trainer.bestEver, scn = stageList[si].scn, o = tr.trainer.o;
      const notes = `Entraîné à partir de « ${tr.startName} » dans le scénario « ${scn.name} » (${rule(scn.score).toLowerCase()}), ${b.gen + 1} générations, score ${fmtN(b.score)}. ` +
        `Réglages : population ${o.pop}, élite ${o.elite}, ${o.trials} essais, mutations ${Math.round(o.mutRate * 100)} % de force ${fmt(o.mutSize, 2)}, grands sauts ${Math.round(o.bigJump * 100)} %, croisement ${Math.round(o.cross * 100)} %${o.body ? ', corps évolutif' : ''}.`;
      return { b, scn, notes, name: ('Entraîné : ' + scn.name).slice(0, 40) };
    }
    el('ltrToDraft').addEventListener('click', () => {
      if (!tr || !tr.trainer.bestEver) return;
      const i = bestInfo();
      LS.newDraft(i.b.brain, { name: i.name, origin: 'trained', sp: i.scn.sp, notes: i.notes, reflexes: null });
      toast('Le meilleur cerveau est dans l\'éditeur.'); LS.showTab('design');
    });
    el('ltrSave').addEventListener('click', () => {
      if (!tr || !tr.trainer.bestEver) return;
      const i = bestInfo(), br = i.b.brain;
      const r = LS.save({ name: i.name, origin: 'trained', sp: i.scn.sp, shape: br.shape, w: Array.from(br.w), body: br.body, notes: i.notes });
      if (r) toast('Enregistré dans la bibliothèque : « ' + r.name + ' ».');
    });
    LS.on('scenarios', renderStages);

    /* ----- une image ----- */
    function frame(now) {
      if (tr && state === 'running') {
        elapsed += Math.min(100, now - lastT); lastT = now;
        const sum = tr.trainer.step(MS[el('ltrSpeed').value] || 12);
        if (sum) genDone(sum);
        if (!tr) return;
        if (now - (frame.s || 0) > 150) { frame.s = now; status(); }
      } else lastT = now;
      if (state === 'done' && frame.d !== endMsg + hist.length) { frame.d = endMsg + hist.length; status(); }
      if (curveDirty && tabOn('train')) drawCurve();
      if (wArena && tabOn('train')) {
        const n = reducedMq.matches ? 1 : 3;
        for (let k = 0; k < n && !wArena.done; k++) wArena.tick();
        if (wArena.done) { if (!wAt) wAt = now; else if (now - wAt > 900) newWatchArena(); }
        if (wArena) { const c = wArena.focus; if (!c.dead) { wRend.cam.x += S.wrap(c.x - wRend.cam.x, W) * 0.2; wRend.cam.y += S.wrap(c.y - wRend.cam.y, H) * 0.2; wRend.norm(); } wRend.draw(false); }
      }
    }
    LS.on('tab', e => { if (e.tab === 'train') { curveDirty = true; if (wRend) wRend.resize(); } });
    // l'entraînement se met en pause tout seul quand la page est cachée ou qu'on revient à la Culture (frame n'est appelée que si l'atelier est ouvert)
    function setScenario(id) {
      if (!LS.getScenario(id)) return;
      if (state === 'running' || state === 'paused') { toast('Un entraînement est en cours : arrête-le d\'abord pour changer de scénario.', 'warn'); return; }
      el('ltrScn').value = id; el('ltrScn').dispatchEvent(new Event('change'));
    }
    ui();
    return { frame, setScenario, pending: () => state === 'running' };
  })();

  /* =====================================================================
     SCÉNARIOS : bibliothèque et éditeur visuel
     ===================================================================== */
  const clone = o => JSON.parse(JSON.stringify(o));
  const rngOf = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const getP = (o, p) => p.split('.').reduce((a, k) => a == null ? a : a[k], o);
  const setP = (o, p, v) => { const ks = p.split('.'), last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };

  /* Dessine un scénario (monde entier) : utilisé par l'éditeur et par les vignettes. */
  function drawWorld(g, ox, oy, k, s, o) {
    o = o || {};
    const lw = n => n / k, T = 6.2832;
    g.save(); g.translate(ox, oy); g.scale(k, k);
    g.fillStyle = '#ead094'; g.fillRect(0, 0, W, H);
    if (o.grid) {
      g.strokeStyle = 'rgba(122,78,12,.14)'; g.lineWidth = lw(1); g.beginPath();
      for (let x = 100; x < W; x += 100) { g.moveTo(x, 0); g.lineTo(x, H); }
      for (let y = 100; y < H; y += 100) { g.moveTo(0, y); g.lineTo(W, y); }
      g.stroke();
    }
    g.lineWidth = lw(o.thin ? 1 : 1.4);
    for (const z of s.zones) {
      g.fillStyle = 'rgba(176,112,18,.12)'; g.strokeStyle = '#7a4e0c';
      g.beginPath(); g.arc(z[0], z[1], z[2], 0, T); g.fill();
      g.setLineDash([lw(6), lw(5)]); g.stroke(); g.setLineDash([]);
    }
    g.lineWidth = lw(o.thin ? .8 : 1.3);
    for (const w of s.walls) { g.beginPath(); g.arc(w[0], w[1], w[2], 0, T); g.fillStyle = 'rgba(196,212,214,.92)'; g.fill(); g.strokeStyle = '#5c6e78'; g.stroke(); }
    const pr = Math.max(4, (o.thin ? 2 : 3.2) / k);
    const dotsOf = (cfg, fill, line) => {
      g.globalAlpha = cfg.where === 'points' ? 1 : .4; g.fillStyle = fill; g.strokeStyle = line; g.lineWidth = lw(1);
      for (const p of cfg.points) { g.beginPath(); g.arc(p[0], p[1], pr, 0, T); g.fill(); g.stroke(); }
      g.globalAlpha = 1;
    };
    dotsOf(s.food, '#fffaea', 'rgba(140,96,20,.8)'); dotsOf(s.meat, 'rgba(92,40,22,.9)', 'rgba(60,24,12,.9)');
    if (s.goal) {
      g.fillStyle = 'rgba(15,127,98,.16)'; g.strokeStyle = '#0f7f62'; g.lineWidth = lw(o.thin ? 1 : 2); g.setLineDash([lw(7), lw(5)]);
      g.beginPath(); g.arc(s.goal[0], s.goal[1], s.goal[2], 0, T); g.fill(); g.stroke(); g.setLineDash([]);
    }
    const sx = s.start.x, sy = s.start.y, sr = Math.max(7, (o.thin ? 3 : 5.5) / k);
    g.fillStyle = INK; g.strokeStyle = INK; g.lineWidth = lw(o.thin ? 1.2 : 2);
    g.beginPath(); g.arc(sx, sy, sr, 0, T); g.fill();
    if (s.start.a !== null && s.start.a !== undefined) {
      const L2 = sr * 4.2, ax = sx + Math.cos(s.start.a) * L2, ay = sy + Math.sin(s.start.a) * L2, hd = sr * 1.5;
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(ax, ay); g.stroke();
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax - Math.cos(s.start.a - .5) * hd, ay - Math.sin(s.start.a - .5) * hd); g.lineTo(ax - Math.cos(s.start.a + .5) * hd, ay - Math.sin(s.start.a + .5) * hd); g.closePath(); g.fill();
    } else { g.setLineDash([lw(3), lw(3)]); g.beginPath(); g.arc(sx, sy, sr * 2.2, 0, T); g.stroke(); g.setLineDash([]); }
    g.strokeStyle = 'rgba(27,42,58,.55)'; g.lineWidth = lw(1.5); g.strokeRect(0, 0, W, H);
    g.restore();
  }

  const Scn = (() => {
    const root = $('lw-scn');
    const TOOLS = [
      ['move', 'Déplacer', 'Glisse un élément (départ, but, zone, mur ou point) pour le déplacer.'],
      ['wall', 'Mur', 'Clique ou glisse pour peindre des murs ronds.'],
      ['line', 'Ligne de murs', 'Glisse d\'un point à un autre : une ligne de murs se pose au relâchement.'],
      ['ring', 'Anneau', 'Glisse depuis le centre jusqu\'au bord : un anneau de murs se pose.'],
      ['erase', 'Gomme', 'Clique ou glisse pour effacer murs, zones, points et but.'],
      ['zone', 'Zone fertile', 'Clique pour poser une zone où la nourriture pousse mieux (12 au plus).'],
      ['food', 'Nourriture', 'Clique pour poser un point de nourriture.'],
      ['meat', 'Carcasse', 'Clique pour poser un point de carcasse.'],
      ['start', 'Départ', 'Clique pour placer le départ. Glisse pour choisir la direction.'],
      ['goal', 'But', 'Clique pour placer le but, un cercle à atteindre.'],
    ];
    const RADII = { wall: [4, 60, 22], line: [4, 60, 22], ring: [4, 60, 22], erase: [8, 120, 30], zone: [40, 260, 120], goal: [10, 300, 50] };
    const rad = { wall: 22, line: 22, ring: 22, erase: 30, zone: 120, goal: 50 };

    const ctl = {
      text: (p, l, max) => `<label class="lt-f">${l}<input type="text" data-p="${p}" data-k="text" maxlength="${max}"></label>`,
      area: (p, l, max) => `<label class="lt-f">${l}<textarea data-p="${p}" data-k="text" maxlength="${max}" rows="2"></textarea></label>`,
      sel: (p, l, opts, num) => `<label class="lt-f">${l}<select data-p="${p}" data-k="sel" ${num ? 'data-num="1"' : ''}>${opts.map(o => `<option value="${o[0]}">${o[1]}</option>`).join('')}</select></label>`,
      num: (p, l, min, max, step, scale) => `<label class="lt-f">${l}<input type="number" data-p="${p}" data-k="num" min="${min}" max="${max}" step="${step}" ${scale ? `data-scale="${scale}"` : ''}></label>`,
      rng: (p, l, min, max, step, u) => `<label class="sl">${l}<output data-o="${p}"></output><input type="range" data-p="${p}" data-k="rng" min="${min}" max="${max}" step="${step}" data-u="${u || ''}"></label>`,
      chk: (p, l) => `<label class="chk"><input type="checkbox" data-p="${p}" data-k="chk"> ${l}</label>`,
    };
    const whereOpts = L.WHERE.map(w => [w.key, w.label]);
    const grp = (t, body, open) => `<details class="group" ${open ? 'open' : ''}><summary>${t}</summary><div class="group-body">${body}</div></details>`;
    const formHtml =
      grp('Général',
        ctl.text('name', 'Nom', 50) + ctl.area('desc', 'Description', 300) +
        ctl.sel('sp', 'Espèce testée', [[0, 'Herbivore'], [1, 'Prédateur'], [2, 'Charognard']], true) +
        ctl.num('duration', 'Durée de l\'essai, en secondes', 2, 600, 1, 60) +
        ctl.rng('startEnergy', 'Énergie de départ', 10, 300, 5, '') +
        '<label class="lt-f">Règle de score<select id="lsScore"></select></label><p class="note lt-hint" id="lsScoreHint"></p>', true) +
      grp('Départ et but',
        '<div class="lt-numrow">' + ctl.num('start.x', 'Départ, x', 0, W, 10) + ctl.num('start.y', 'Départ, y', 0, H, 10) + '</div>' +
        '<label class="chk"><input type="checkbox" id="lsAr"> Direction de départ au hasard</label>' +
        '<label class="lt-f">Direction, en degrés<input type="number" id="lsAng" min="0" max="359" step="5" value="0"></label>' +
        '<label class="chk"><input type="checkbox" id="lsGoalOn"> Il y a un but à atteindre</label>' +
        '<div class="lt-numrow">' + ctl.num('goal.0', 'But, x', 0, W, 10) + ctl.num('goal.1', 'But, y', 0, H, 10) + ctl.num('goal.2', 'But, rayon', 10, 300, 5) + '</div>') +
      grp('Nourriture',
        ctl.num('food.n', 'Nombre de plantes', 0, 300, 1) + ctl.chk('food.keep', 'Garder ce nombre (on en remet toutes les 10 étapes)') +
        ctl.sel('food.where', 'Où elle pousse', whereOpts) + ctl.rng('food.spread', 'Étalement autour de la créature', 30, 1600, 10, 'px')) +
      grp('Carcasses',
        ctl.num('meat.n', 'Nombre de carcasses', 0, 300, 1) + ctl.chk('meat.keep', 'Garder ce nombre') +
        ctl.sel('meat.where', 'Où elles tombent', whereOpts) + ctl.rng('meat.spread', 'Étalement autour de la créature', 30, 1600, 10, 'px') +
        ctl.rng('meat.e', 'Énergie d\'une carcasse', 5, 200, 5, '')) +
      grp('Proies (herbivores fondateurs)',
        ctl.num('prey.n', 'Nombre de proies', 0, 300, 1) + ctl.chk('prey.keep', 'Garder ce nombre') + ctl.rng('prey.spread', 'Étalement', 30, 1600, 10, 'px') +
        '<p class="note lt-hint">Utile quand la créature testée est un prédateur.</p>') +
      grp('Prédateurs',
        ctl.num('enemies.n', 'Nombre de prédateurs', 0, 300, 1) + ctl.chk('enemies.keep', 'Garder ce nombre') +
        ctl.rng('enemies.energy', 'Énergie des prédateurs', 20, 300, 5, '') + ctl.rng('enemies.spread', 'Étalement', 30, 1600, 10, 'px') +
        '<label class="lt-f">Cerveau des prédateurs<select id="lsEB"></select></label>') +
      grp('Congénères',
        ctl.num('allies.n', 'Congénères avec le même cerveau', 0, 30, 1) + '<p class="note lt-hint">Ils comptent dans le score de l\'équipe.</p>') +
      grp('Saisons et pousse',
        ctl.chk('seasons', 'Les saisons font varier la nourriture') + ctl.rng('foodRate', 'Pousse en plus', 0, 0.5, 0.005, 'rate'));

    root.innerHTML = `
    <div class="lt-wrap lt-scnwrap lt-board">
      <section class="lt-scnlist" aria-label="Liste des scénarios">
        <div class="row lt-listhead">
          <button class="primary" id="lsNew">Nouveau scénario</button>
          <label class="file-btn"><button type="button" tabindex="-1">Importer un fichier</button><input type="file" id="lsImport" accept=".json,application/json" aria-label="Importer un scénario, un cerveau ou un paquet de l'atelier"></label>
        </div>
        <div class="lt-cards lt-col" id="lsList"></div>
      </section>
      <section class="lt-editor" id="lsEd" hidden aria-label="Éditeur de scénario">
        <div class="lt-edhead"><h3 id="lsTitle">Scénario</h3><span class="lt-state" id="lsState"></span>
          <div class="row tight lt-edactions">
            <button class="primary" id="lsSave">Enregistrer</button>
            <button id="lsTest" title="Enregistre d'abord le scénario">Tester ce scénario</button>
            <button id="lsTrain" title="Enregistre d'abord le scénario">Entraîner sur ce scénario</button>
            <button id="lsClose">Fermer l'éditeur</button>
          </div></div>
        <p class="lt-ro" id="lsRo" hidden>Ce scénario est tout fait : il est en lecture seule. Duplique-le pour le modifier.</p>
        <fieldset class="lt-fs" id="lsFs">
          <div class="lt-tools" role="toolbar" aria-label="Outils de dessin">
            <div class="seg lt-seg" id="lsTools">${TOOLS.map(t => `<button data-t="${t[0]}" aria-pressed="false">${t[1]}</button>`).join('')}</div>
            <label class="sl lt-rad">Rayon<output id="lsRadO"></output><input type="range" id="lsRad" min="4" max="60" step="1" value="22"></label>
            <div class="row tight">
              <button id="lsUndo" disabled>Annuler</button><button id="lsRedo" disabled>Rétablir</button>
              <button id="lsMaze" title="Remplace les murs par un labyrinthe tiré avec la graine">Labyrinthe au hasard</button>
              <button id="lsIsl" title="Remplace les murs par des îlots tirés avec la graine">Îlots au hasard</button>
              <label class="lt-inline">Graine <input type="number" id="lsGenSeed" value="1" min="0" step="1" style="width:5.5em"></label>
              <button id="lsClear" class="danger">Effacer tous les murs</button>
            </div>
          </div>
          <div class="lt-edplan">
            <div class="lt-edframe"><canvas id="lsCv" tabindex="0" aria-label="Plan du monde de 1600 sur 1000. Dessine les murs, les zones, la nourriture, le départ et le but avec la souris."></canvas></div>
            <p class="note" id="lsHint"></p>
          </div>
          <div id="lsForm" class="lt-col" aria-label="Réglages du scénario">${formHtml}</div>
        </fieldset>
      </section>
      <p class="lt-empty lt-edempty" id="lsEmpty">Choisis un scénario à modifier dans la liste, ou crée-en un nouveau. Un scénario tout fait s'ouvre en aperçu : duplique-le pour le changer.</p>
    </div>`;

    const el = id => $(id), cv = el('lsCv'), form = el('lsForm');
    let ed = null, edId = '', ro = false, tool = 'wall', undoS = [], redoS = [], dirty = false, gesture = null, hoverP = null, needDraw = true, view = { k: 1, ox: 0, oy: 0 };
    let lastKey = '', lastAt = 0;

    /* ----- liste ----- */
    function renderList() {
      const all = LS.listScenarios();
      const card = s => {
        const mine = !s.builtin;
        return `<article class="lt-scard ${edId && edId === s.id ? 'on' : ''}">
          <canvas class="lt-thumb" width="128" height="80" data-th="${esc(s.id)}" aria-hidden="true"></canvas>
          <div class="lt-sbody"><h4>${dotSp(s.sp)} ${esc(s.name)}</h4><p class="note">${esc(s.desc || 'Pas de description.')}</p>
          <p class="lt-meta">${P.fmtTime(s.duration)}, score : ${esc(rule(s.score).toLowerCase())}</p>
          <div class="row tight">${mine
            ? `<button class="lt-small" data-a="edit" data-id="${esc(s.id)}">Modifier</button><button class="lt-small" data-a="dup" data-id="${esc(s.id)}">Dupliquer</button><button class="lt-small" data-a="exp" data-id="${esc(s.id)}">Exporter</button><button class="lt-small" data-a="test" data-id="${esc(s.id)}">Tester</button><button class="lt-small danger" data-a="del" data-id="${esc(s.id)}">Supprimer</button>`
            : `<button class="lt-small" data-a="view" data-id="${esc(s.id)}">Aperçu</button><button class="lt-small" data-a="dup" data-id="${esc(s.id)}">Dupliquer pour modifier</button><button class="lt-small" data-a="test" data-id="${esc(s.id)}">Tester</button>`}</div></div></article>`;
      };
      const mine = all.filter(s => !s.builtin);
      el('lsList').innerHTML = '<h3>Tout faits</h3>' + all.filter(s => s.builtin).map(card).join('') +
        '<h3>Les miens</h3>' + (mine.length ? mine.map(card).join('') : '<p class="note">Aucun scénario à toi pour l\'instant. Crée-en un, duplique un scénario tout fait ou importe un fichier.</p>');
      el('lsList').querySelectorAll('canvas[data-th]').forEach(c => {
        const s = LS.getScenario(c.dataset.th); if (!s) return;
        drawWorld(c.getContext('2d'), 0, 0, c.width / W, s, { thin: true });
      });
    }
    el('lsList').addEventListener('click', e => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const id = b.dataset.id, scn = LS.getScenario(id), a = b.dataset.a; if (!scn) return;
      if (a === 'edit') openEd(scn, false);
      else if (a === 'view') openEd(scn, true);
      else if (a === 'dup') { const n = LS.saveScenario(Object.assign(L.scenarioToJSON(scn), { id: '', name: ('Copie de ' + scn.name).slice(0, 50) })); openEd(n, false, true); toast('Copie créée : « ' + n.name + ' ».'); }
      else if (a === 'exp') LS.exportScenario(scn);
      else if (a === 'test') { Test.setScenario(id); LS.showTab('test'); }
      else if (a === 'del') { if (confirmed(b)) { LS.removeScenario(id); toast('Scénario supprimé.'); } }
    });
    el('lsNew').addEventListener('click', () => { if (!leave()) return; const d = L.defaults(); d.name = 'Nouveau scénario'; setEd(clone(d), '', false); });
    el('lsImport').addEventListener('change', e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      LS.importFile(f).then(r => toast('Importé : ' + [r.scenarios && r.scenarios + ' scénario(s)', r.brains && r.brains + ' cerveau(x)', r.reflexes && r.reflexes + ' réflexe(s)'].filter(Boolean).join(', ') + '.'))
        .catch(err => toast(err.message || 'Fichier illisible.', 'err', 6000));
    });
    LS.on('scenarios', () => { renderList(); if (edId && !LS.getScenario(edId) && !dirty) closeEd(); });

    /* ----- ouverture et fermeture de l'éditeur ----- */
    function leave() { return !(ed && dirty && !ro) || window.confirm('Abandonner les modifications non enregistrées de ce scénario ?'); }
    function openEd(scn, readonly, force) {
      if (!force && !leave()) return;
      const o = clone(L.scenarioToJSON(L.normScenario(scn))); delete o.builtin; o.id = scn.id || '';
      setEd(o, scn.id || '', readonly);
    }
    function setEd(o, id, readonly) {
      ed = o; edId = id; ro = readonly; undoS = []; redoS = []; dirty = false; gesture = null; lastKey = '';
      el('lsEd').hidden = false; el('lsEmpty').hidden = true; el('lsFs').disabled = readonly; el('lsRo').hidden = !readonly;
      syncForm(); updUndo(); updState(); needDraw = true; renderList(); selectTool(readonly ? 'move' : tool);
      // en tableau de bord l'éditeur est déjà à l'écran ; sur petit écran on le fait venir
      if (getComputedStyle(root).overflowY !== 'hidden') el('lsEd').scrollIntoView({ block: 'nearest', behavior: reducedMq.matches ? 'auto' : 'smooth' });
    }
    function closeEd() { ed = null; edId = ''; dirty = false; el('lsEd').hidden = true; el('lsEmpty').hidden = false; renderList(); }
    el('lsClose').addEventListener('click', () => { if (leave()) closeEd(); });

    /* ----- annuler / rétablir ----- */
    function snap(label) {
      const now = Date.now();
      if (label && label === lastKey && now - lastAt < 900) { lastAt = now; dirty = true; updState(); return; }
      undoS.push(JSON.stringify(ed)); if (undoS.length > 80) undoS.shift();
      redoS = []; lastKey = label || ''; lastAt = now; dirty = true; updUndo(); updState();
    }
    function restore(s) { ed = JSON.parse(s); lastKey = ''; dirty = true; syncForm(); needDraw = true; updUndo(); updState(); }
    function undo() { if (!undoS.length) return; redoS.push(JSON.stringify(ed)); restore(undoS.pop()); }
    function redo() { if (!redoS.length) return; undoS.push(JSON.stringify(ed)); restore(redoS.pop()); }
    function updUndo() { el('lsUndo').disabled = !undoS.length; el('lsRedo').disabled = !redoS.length; }
    el('lsUndo').addEventListener('click', undo); el('lsRedo').addEventListener('click', redo);
    root.addEventListener('keydown', e => {
      if (!ed || ro) return;
      const t = e.target; if (t && (t.tagName === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox' || t.tagName === 'TEXTAREA')) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { undo(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { redo(); }
      else if (k === 's') { save(); }
      else return;
      e.preventDefault(); e.stopPropagation();
    });
    function updState() {
      el('lsTitle').textContent = ed ? (ed.name || 'Sans nom') : '';
      el('lsState').textContent = !ed ? '' : ro ? 'Lecture seule' : dirty ? 'Modifications non enregistrées' : edId ? 'Enregistré' : 'Nouveau, pas encore enregistré';
      el('lsSave').disabled = ro;
      if (ed) el('lsHint').textContent = (TOOLS.find(t => t[0] === tool) || [0, 0, ''])[2] + `  Murs : ${ed.walls.length} sur 600. Zones : ${ed.zones.length} sur 12. Points de nourriture : ${ed.food.points.length}. Points de carcasse : ${ed.meat.points.length}.`;
    }

    /* ----- formulaire ----- */
    const unitTxt = (u, v) => u === 'px' ? v + ' px' : u === 'rate' ? fmt(v * 60, 1) + ' par seconde' : String(v);
    function syncForm() {
      form.querySelectorAll('[data-p]').forEach(c => {
        const v = getP(ed, c.dataset.p), k = c.dataset.k;
        if (k === 'chk') c.checked = !!v;
        else if (k === 'num') c.value = v === null || v === undefined ? '' : +(v / (+c.dataset.scale || 1)).toFixed(2);
        else c.value = v === null || v === undefined ? '' : v;
        if (k === 'rng') form.querySelector(`[data-o="${c.dataset.p}"]`).textContent = unitTxt(c.dataset.u, +c.value);
      });
      const sel = el('lsScore');
      sel.innerHTML = L.SCORES.map(s => `<option value="${s.key}" ${s.key === 'goal' && !ed.goal ? 'disabled' : ''}>${esc(s.label)}${s.key === 'goal' && !ed.goal ? ' (il faut un but)' : ''}</option>`).join('');
      sel.value = ed.score; el('lsScoreHint').textContent = (L.SCORES.find(s => s.key === ed.score) || {}).hint || '';
      el('lsAr').checked = ed.start.a === null || ed.start.a === undefined; el('lsAng').disabled = el('lsAr').checked;
      el('lsAng').value = el('lsAr').checked ? 0 : Math.round(((ed.start.a * 180 / Math.PI) % 360 + 360) % 360);
      el('lsGoalOn').checked = !!ed.goal;
      ['goal.0', 'goal.1', 'goal.2'].forEach(p => { form.querySelector(`[data-p="${p}"]`).disabled = !ed.goal; if (!ed.goal) form.querySelector(`[data-p="${p}"]`).value = ''; });
      fillEB(); updState();
    }
    function fillEB() {
      const s = el('lsEB'), keepOpt = ed && ed.enemies.brain && !ed._eb ? '<option value="__keep">Le cerveau enregistré avec ce scénario</option>' : '';
      s.innerHTML = '<option value="">Fondateurs (cerveau d\'origine)</option>' + keepOpt + LS.list().map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('');
      s.value = !ed || !ed.enemies.brain ? '' : ed._eb || '__keep'; if (s.selectedIndex < 0) s.value = '';
    }
    LS.on('lib', () => { if (ed) fillEB(); });
    form.addEventListener('input', e => {
      const c = e.target, p = c.dataset.p; if (!p || !ed) return;
      const k = c.dataset.k; let v;
      if (k === 'chk') v = c.checked;
      else if (k === 'num') { v = parseFloat(String(c.value).replace(',', '.')); if (!Number.isFinite(v)) return; v = clamp(v, +c.min, +c.max) * (+c.dataset.scale || 1); }
      else if (k === 'rng') v = +c.value;
      else if (k === 'sel') v = c.dataset.num ? +c.value : c.value;
      else v = c.value;
      snap(p); setP(ed, p, v);
      if (k === 'rng') form.querySelector(`[data-o="${p}"]`).textContent = unitTxt(c.dataset.u, v);
      if (p === 'name') updState();
      needDraw = true; updState();
    });
    form.addEventListener('change', e => { const c = e.target; if (c.dataset && c.dataset.k === 'num' && ed) syncForm(); });
    el('lsScore').addEventListener('change', () => { snap('score'); ed.score = el('lsScore').value; el('lsScoreHint').textContent = (L.SCORES.find(s => s.key === ed.score) || {}).hint || ''; });
    el('lsAr').addEventListener('change', () => { snap(); ed.start.a = el('lsAr').checked ? null : (+el('lsAng').value || 0) * Math.PI / 180; syncForm(); needDraw = true; });
    el('lsAng').addEventListener('input', () => { snap('ang'); ed.start.a = (+el('lsAng').value || 0) * Math.PI / 180; needDraw = true; });
    el('lsGoalOn').addEventListener('change', () => {
      snap(); ed.goal = el('lsGoalOn').checked ? (ed.goal || [Math.round(W * .8), Math.round(H / 2), 50]) : null;
      if (!ed.goal && ed.score === 'goal') ed.score = 'meals';
      syncForm(); needDraw = true;
    });
    el('lsEB').addEventListener('change', () => {
      const v = el('lsEB').value; snap();
      if (v === '') { ed.enemies.brain = null; ed._eb = ''; }
      else if (v !== '__keep') { const rec = LS.get(v), sp = rec && LS.specOf(rec); if (sp) { ed.enemies.brain = { shape: sp.shape, w: Array.from(sp.w), body: sp.body }; ed._eb = v; } }
      fillEB();
    });

    /* ----- outils ----- */
    function selectTool(t) {
      tool = t;
      el('lsTools').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t));
      const r = RADII[t], sl = el('lsRad');
      sl.disabled = !r; if (r) { sl.min = r[0]; sl.max = r[1]; sl.value = rad[t]; el('lsRadO').textContent = rad[t] + ' px'; } else el('lsRadO').textContent = 'sans objet';
      updState(); needDraw = true;
    }
    el('lsTools').addEventListener('click', e => { const b = e.target.closest('button'); if (b) selectTool(b.dataset.t); });
    el('lsRad').addEventListener('input', () => {
      rad[tool] = +el('lsRad').value; el('lsRadO').textContent = rad[tool] + ' px'; needDraw = true;
      if (tool === 'goal' && ed && ed.goal && !ro) { snap('goalr'); ed.goal[2] = rad.goal; syncForm(); }
    });
    const changed = () => { dirty = true; needDraw = true; updState(); };
    const R0 = v => Math.round(v);
    function wpos(e) {
      const r = cv.getBoundingClientRect();
      return { x: clamp((e.clientX - r.left - view.ox) / view.k, 0, W), y: clamp((e.clientY - r.top - view.oy) / view.k, 0, H) };
    }
    function addWalls(list) {
      const room = 600 - ed.walls.length;
      if (list.length > room) { toast('Un scénario porte 600 murs au plus : le reste est ignoré.', 'warn'); list = list.slice(0, room); }
      for (const w of list) ed.walls.push([R0(w[0]), R0(w[1]), w[2]]);
    }
    function addPoint(kind, p) {
      const o = ed[kind];
      if (o.points.length >= 300) { toast('300 points au plus.', 'warn'); return; }
      snap(); o.points.push([R0(p.x), R0(p.y)]);
      if (o.where !== 'points') { o.where = 'points'; toast(kind === 'food' ? 'La nourriture est maintenant posée aux points dessinés.' : 'Les carcasses sont maintenant posées aux points dessinés.'); }
      if (o.n < o.points.length) o.n = o.points.length;
      syncForm(); changed();
    }
    function eraseAt(p) {
      const er = rad.erase; let n = 0;
      const keepW = ed.walls.filter(w => Math.hypot(w[0] - p.x, w[1] - p.y) >= er + w[2] * .7); n += ed.walls.length - keepW.length; ed.walls = keepW;
      const keepZ = ed.zones.filter(z => Math.hypot(z[0] - p.x, z[1] - p.y) >= Math.max(er, 18)); n += ed.zones.length - keepZ.length; ed.zones = keepZ;
      for (const k of ['food', 'meat']) { const kp = ed[k].points.filter(q => Math.hypot(q[0] - p.x, q[1] - p.y) >= er + 4); n += ed[k].points.length - kp.length; ed[k].points = kp; }
      if (ed.goal && Math.hypot(ed.goal[0] - p.x, ed.goal[1] - p.y) < Math.max(er, 18)) { ed.goal = null; if (ed.score === 'goal') ed.score = 'meals'; n++; syncForm(); }
      if (n) changed();
    }
    function hit(p) {
      const near = (x, y, r) => Math.hypot(x - p.x, y - p.y) <= r;
      if (near(ed.start.x, ed.start.y, 16)) return { k: 'start' };
      for (const k of ['food', 'meat']) for (let i = ed[k].points.length - 1; i >= 0; i--) if (near(ed[k].points[i][0], ed[k].points[i][1], 10)) return { k, i };
      for (let i = ed.walls.length - 1; i >= 0; i--) if (near(ed.walls[i][0], ed.walls[i][1], ed.walls[i][2])) return { k: 'wall', i };
      if (ed.goal && near(ed.goal[0], ed.goal[1], ed.goal[2])) return { k: 'goal' };
      for (let i = ed.zones.length - 1; i >= 0; i--) if (near(ed.zones[i][0], ed.zones[i][1], ed.zones[i][2])) return { k: 'zone', i };
      return null;
    }
    function moveTo(t, p) {
      const x = R0(p.x), y = R0(p.y);
      if (t.k === 'start') { ed.start.x = x; ed.start.y = y; }
      else if (t.k === 'goal') { ed.goal[0] = x; ed.goal[1] = y; }
      else if (t.k === 'zone') { ed.zones[t.i][0] = x; ed.zones[t.i][1] = y; }
      else if (t.k === 'wall') { ed.walls[t.i][0] = x; ed.walls[t.i][1] = y; }
      else { ed[t.k].points[t.i][0] = x; ed[t.k].points[t.i][1] = y; }
    }
    cv.addEventListener('pointerdown', e => {
      if (!ed || ro || e.button > 0) return;
      cv.focus(); cv.setPointerCapture(e.pointerId);
      const p = wpos(e); hoverP = p;
      switch (tool) {
        case 'wall': snap(); gesture = { t: 'wall', last: p }; addWalls([[p.x, p.y, rad.wall]]); changed(); break;
        case 'line': case 'ring': gesture = { t: tool, a: p, b: p }; break;
        case 'erase': snap(); gesture = { t: 'erase' }; eraseAt(p); break;
        case 'zone': if (ed.zones.length >= 12) { toast('12 zones fertiles au plus.', 'warn'); break; } snap(); ed.zones.push([R0(p.x), R0(p.y), rad.zone]); changed(); break;
        case 'food': case 'meat': addPoint(tool, p); break;
        case 'start': snap(); ed.start.x = R0(p.x); ed.start.y = R0(p.y); gesture = { t: 'start', a: p }; syncForm(); changed(); break;
        case 'goal': snap(); ed.goal = [R0(p.x), R0(p.y), rad.goal]; syncForm(); changed(); break;
        case 'move': { const h = hit(p); if (h) { snap(); gesture = { t: 'move', h }; } break; }
      }
    });
    cv.addEventListener('pointermove', e => {
      if (!ed) return;
      const p = wpos(e); hoverP = p; needDraw = true;
      if (!gesture || ro) return;
      const g = gesture;
      if (g.t === 'wall') { if (Math.hypot(p.x - g.last.x, p.y - g.last.y) >= rad.wall * 1.2) { addWalls([[p.x, p.y, rad.wall]]); g.last = p; changed(); } }
      else if (g.t === 'line' || g.t === 'ring') g.b = p;
      else if (g.t === 'erase') eraseAt(p);
      else if (g.t === 'start') { if (Math.hypot(p.x - ed.start.x, p.y - ed.start.y) > 24) { ed.start.a = Math.atan2(p.y - ed.start.y, p.x - ed.start.x); syncForm(); changed(); } }
      else if (g.t === 'move') { moveTo(g.h, p); if (g.h.k === 'start' || g.h.k === 'goal') syncForm(); changed(); }
    });
    const endGesture = e => {
      const g = gesture; gesture = null; if (!g || !ed) return;
      const p = wpos(e);
      if (g.t === 'line') { if (Math.hypot(p.x - g.a.x, p.y - g.a.y) > 8) { snap(); addWalls(L.wallLine(g.a.x, g.a.y, p.x, p.y, rad.line)); changed(); } }
      else if (g.t === 'ring') { const R = Math.hypot(p.x - g.a.x, p.y - g.a.y); if (R > rad.ring * 2) { snap(); addWalls(L.wallRing(g.a.x, g.a.y, R, rad.ring)); changed(); } }
      needDraw = true; syncForm();
    };
    cv.addEventListener('pointerup', endGesture);
    cv.addEventListener('pointercancel', () => { gesture = null; needDraw = true; });
    cv.addEventListener('pointerleave', () => { hoverP = null; needDraw = true; });

    /* ----- générateurs ----- */
    el('lsMaze').addEventListener('click', () => {
      if (!ed || ro) return; snap();
      const R = rngOf(Math.floor(numOf(el('lsGenSeed'), 1, 0, 1e9))), cols = 7, rows = 4, cs = 200, ox = 100, oy = 100, rr = 16;
      const seen = new Set(), open = new Set(), key = (c, r) => c + ',' + r, stack = [[0, 0]]; seen.add(key(0, 0));
      while (stack.length) {
        const [c, r] = stack[stack.length - 1];
        const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(d => [c + d[0], r + d[1]]).filter(([a, b]) => a >= 0 && b >= 0 && a < cols && b < rows && !seen.has(key(a, b)));
        if (!nb.length) { stack.pop(); continue; }
        const [a, b] = nb[Math.floor(R() * nb.length)]; seen.add(key(a, b)); open.add(key(c, r) + '|' + key(a, b)); open.add(key(a, b) + '|' + key(c, r)); stack.push([a, b]);
      }
      const walls = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const x = ox + c * cs, y = oy + r * cs;
        if (c === 0) walls.push(...L.wallLine(x, y, x, y + cs, rr));
        if (r === 0) walls.push(...L.wallLine(x, y, x + cs, y, rr));
        if (c === cols - 1 || !open.has(key(c, r) + '|' + key(c + 1, r))) walls.push(...L.wallLine(x + cs, y, x + cs, y + cs, rr));
        if (r === rows - 1 || !open.has(key(c, r) + '|' + key(c, r + 1))) walls.push(...L.wallLine(x, y + cs, x + cs, y + cs, rr));
      }
      ed.walls = []; addWalls(walls);
      ed.start.x = ox + cs / 2; ed.start.y = oy + cs / 2;
      if (ed.goal) { ed.goal[0] = ox + (cols - .5) * cs; ed.goal[1] = oy + (rows - .5) * cs; }
      syncForm(); changed(); toast('Labyrinthe posé. Le départ est dans le coin en haut à gauche.');
    });
    el('lsIsl').addEventListener('click', () => {
      if (!ed || ro) return; snap();
      const R = rngOf(Math.floor(numOf(el('lsGenSeed'), 1, 0, 1e9)) + 77), out = [], n = 5 + Math.floor(R() * 5);
      for (let i = 0; i < n * 3 && out.length < 400; i++) {
        const x = 150 + R() * (W - 300), y = 120 + R() * (H - 240);
        if (Math.hypot(x - ed.start.x, y - ed.start.y) < 190 || (ed.goal && Math.hypot(x - ed.goal[0], y - ed.goal[1]) < ed.goal[2] + 140)) continue;
        const k = 2 + Math.floor(R() * 4), rr = 18 + R() * 24;
        for (let j = 0; j < k; j++) out.push([x + (R() - .5) * 70, y + (R() - .5) * 70, R0(rr)]);
        if (out.length >= n * 3.5) break;
      }
      ed.walls = []; addWalls(out); changed(); toast('Îlots posés.');
    });
    el('lsClear').addEventListener('click', () => { if (!ed || ro) return; if (!ed.walls.length) { toast('Il n\'y a aucun mur.'); return; } snap(); ed.walls = []; changed(); });

    /* ----- enregistrer, tester, entraîner ----- */
    function save() {
      if (!ed || ro) return null;
      ed.id = edId; const n = LS.saveScenario(ed); if (!n) return null;
      edId = n.id; ed.id = n.id; dirty = false; updState(); renderList(); toast('Scénario « ' + n.name + ' » enregistré.'); return n;
    }
    el('lsSave').addEventListener('click', save);
    el('lsTest').addEventListener('click', () => { const id = ro ? edId : (save() || {}).id; if (id) { Test.setScenario(id); LS.showTab('test'); } });
    el('lsTrain').addEventListener('click', () => { const id = ro ? edId : (save() || {}).id; if (id) { Train.setScenario(id); LS.showTab('train'); } });

    /* ----- dessin de l'éditeur ----- */
    new (window.ResizeObserver || function () { this.observe = () => {}; })(() => { needDraw = true; }).observe(cv);
    function draw() {
      needDraw = false;
      const s = P.prep(cv); if (!s) return;
      const { g, w, h } = s, k = Math.min(w / W, h / H);
      view = { k, ox: (w - W * k) / 2, oy: (h - H * k) / 2 };
      drawWorld(g, view.ox, view.oy, k, ed, { grid: true });
      g.save(); g.translate(view.ox, view.oy); g.scale(k, k);
      const lw = n => n / k, T = 6.2832;
      g.strokeStyle = INK; g.lineWidth = lw(1.4); g.setLineDash([lw(5), lw(4)]);
      const ring = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, T); g.stroke(); };
      if (gesture && gesture.t === 'line') {
        g.setLineDash([]); g.fillStyle = 'rgba(27,42,58,.35)';
        for (const q of L.wallLine(gesture.a.x, gesture.a.y, gesture.b.x, gesture.b.y, rad.line)) { g.beginPath(); g.arc(q[0], q[1], q[2], 0, T); g.fill(); }
      } else if (gesture && gesture.t === 'ring') {
        const R = Math.hypot(gesture.b.x - gesture.a.x, gesture.b.y - gesture.a.y);
        ring(gesture.a.x, gesture.a.y, R);
      } else if (hoverP && !ro && RADII[tool]) {
        ring(hoverP.x, hoverP.y, rad[tool]);
      } else if (hoverP && !ro && (tool === 'food' || tool === 'meat')) ring(hoverP.x, hoverP.y, 8);
      g.setLineDash([]); g.restore();
    }

    /* ----- une image ----- */
    function frame() { if (needDraw && ed) draw(); }
    LS.on('tab', e => { if (e.tab === 'scn') { needDraw = true; renderList(); } });
    LS.on('view', e => { if (e.view === 'lab') needDraw = true; });
    renderList(); selectTool('wall');
    return { frame };
  })();

  /* =====================================================================
     Boucle commune : une seule requestAnimationFrame pour les quatre onglets.
     Rien ne tourne hors de l'atelier ou quand la page est cachée.
     ===================================================================== */
  function loop(now) {
    requestAnimationFrame(loop);
    if (!labOpen()) return;
    try {
      if (LS.tab === 'test') Test.frame(now);
      if (LS.tab === 'scn') Scn.frame(now);
      Bench.frame(now);
      Train.frame(now);
    } catch (e) { console.error(e); }
  }
  requestAnimationFrame(loop);
})();