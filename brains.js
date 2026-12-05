/* brains.js : panneau « Cerveaux ».
   Bibliothèque de cerveaux faits à la main (enregistrée dans le navigateur, exportable en .json),
   trois façons d'en créer (réflexes, poids un par un, copie d'une créature) et un test en direct
   dans un mini-monde séparé. ui.js appelle Petri.Brains.bind() et Petri.Brains.weightsFor(). */
(() => {
  'use strict';
  const S = PetriSim, P = window.Petri = window.Petri || {};
  const { Sim, NI, NH, NO, NW, SPECIES, IN_LABELS, OUT_LABELS, REFLEXES, brainFromReflexes, sanitizeBrain, reflexDefaults } = S;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const r4 = v => Math.round(v * 1e4) / 1e4;
  const LS_LIB = 'petri.brains.v1', LS_PICK = 'petri.brains.pick';
  const panel = $('p-brain');
  if (!panel) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let ctx = { toast: (m) => console.log(m), getSelected: () => null, useForDrop: () => {} };

  /* ---------- noms des neurones cachés (rappel du réflexe qui les utilise) ---------- */
  const HID_ROLE = ['poursuite : virage', 'poursuite : vitesse', 'fuite : virage', 'élan', 'murs', 'fuite : vitesse', 'faim', 'économie',
    'sociabilité : virage', 'sociabilité : arrêt', 'horloge C', 'horloge D', 'virage permanent', 'amorce'];
  const KIND = { reflexes: 'Réflexes', weights: 'Poids', copy: 'Copié' };

  /* ---------- bibliothèque ---------- */
  let lib = readLib();
  let pick = localStorage.getItem(LS_PICK) || '';
  function readLib() {
    try {
      const arr = JSON.parse(localStorage.getItem(LS_LIB));
      if (!Array.isArray(arr)) return [];
      const out = [];
      for (const b of arr) {
        const w = sanitizeBrain(b && b.w);
        if (w) out.push({ id: String(b.id), name: String(b.name || 'Sans nom').slice(0, 40), kind: KIND[b.kind] ? b.kind : 'weights', reflexes: b.reflexes || null, at: +b.at || 0, w: Array.from(w, r4) });
      }
      return out;
    } catch (e) { return []; }
  }
  function writeLib() {
    try { localStorage.setItem(LS_LIB, JSON.stringify(lib)); return true; }
    catch (e) { ctx.toast('Le navigateur refuse d\'enregistrer (stockage plein). Exporte tes cerveaux en fichier .json.', 'err', 7000); return false; }
  }
  const byId = id => lib.find(b => b.id === id);
  const newId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------- cerveau en cours d'édition ---------- */
  let draft = freshDraft();
  function freshDraft() { return { id: null, name: 'Mon cerveau', w: brainFromReflexes({}), kind: 'reflexes', reflexes: reflexDefaults() }; }

  /* ---------- structure du panneau ---------- */
  panel.innerHTML = `
    <details class="group" data-k="b-lib" open>
      <summary>Mes cerveaux</summary>
      <div class="group-body">
        <ul class="brains" id="bList"></ul>
        <p class="note" id="bEmpty">Aucun cerveau enregistré pour l'instant. Crée-en un dans l'éditeur ci-dessous.</p>
        <div class="row">
          <button id="bImport">Importer un fichier</button>
          <button id="bExportAll">Tout exporter</button>
          <input type="file" id="bFile" accept=".json,application/json" hidden>
        </div>
        <p class="note">Pour déposer des créatures avec un cerveau, choisis-le dans le menu « Cerveau » de la barre d'outils, puis utilise Herbivore, Prédateur ou Charognard.</p>
      </div>
    </details>

    <details class="group" data-k="b-edit" open id="bEdit">
      <summary>Éditeur</summary>
      <div class="group-body">
        <div class="row">
          <input type="text" id="bName" class="grow" maxlength="40" aria-label="Nom du cerveau" autocomplete="off">
          <button id="bNew" title="Repartir d'un cerveau neuf">Nouveau</button>
          <button class="primary" id="bSaveBrain">Enregistrer</button>
        </div>
        <div class="seg" id="bMode" role="group" aria-label="Façon de créer le cerveau" style="margin-top:12px">
          <button data-m="reflex" aria-pressed="true">Réflexes</button>
          <button data-m="weights" aria-pressed="false">Poids</button>
          <button data-m="copy" aria-pressed="false">Depuis une créature</button>
        </div>

        <div id="bModeReflex">
          <p class="note">Règle les instincts de la créature : chaque curseur est traduit en poids du réseau. À chaque réglage, tous les poids sont recalculés.</p>
          <div id="bReflexList"></div>
          <button id="bReflexReset">Remettre les réglages de départ</button>
        </div>

        <div id="bModeWeights" hidden>
          <p class="note">Clique un neurone ou un lien dans le schéma, ou choisis-les ci-dessous. Vert : le lien renforce. Fuchsia : il freine.</p>
          <div class="linkedit">
            <label>De <select id="bFrom"></select></label>
            <label>Vers <select id="bTo"></select></label>
          </div>
          <label class="sl"><span id="bWLabel">Poids du lien</span><output id="bWOut">0</output>
            <input type="range" id="bWSl" min="-4" max="4" step="0.05" value="0" aria-label="Poids du lien"></label>
          <div class="row">
            <button id="bWZero">Couper ce lien</button>
            <button id="bWClear" class="danger">Tout mettre à zéro</button>
            <button id="bWNoise" title="Ajoute un léger bruit à tous les poids">Ajouter du hasard</button>
          </div>
        </div>

        <div id="bModeCopy" hidden>
          <p class="note">Observe une créature dans le monde (outil Observer), puis copie son cerveau ici. Tu pourras le retoucher dans l'onglet Poids avant de l'enregistrer.</p>
          <button id="bCopy" class="primary">Copier le cerveau de la créature observée</button>
          <p class="note" id="bCopyInfo"></p>
        </div>

        <canvas id="bNet" aria-label="Schéma du cerveau en cours d'édition : 18 entrées, 14 neurones cachés, 6 sorties"></canvas>
        <p class="note" id="bNetNote">Les neurones s'allument d'après la créature du test en direct.</p>
      </div>
    </details>

    <details class="group" data-k="b-test" open id="bTest">
      <summary>Test en direct</summary>
      <div class="group-body">
        <div class="row">
          <div class="seg" id="bSpBtns" role="group" aria-label="Espèce testée"></div>
          <div class="seg" id="bSpeed" role="group" aria-label="Vitesse du test">
            <button data-v="1" aria-pressed="true">×1</button><button data-v="3" aria-pressed="false">×3</button><button data-v="8" aria-pressed="false">×8</button>
          </div>
        </div>
        <label class="chk" id="bDangerRow"><input type="checkbox" id="bDanger" checked><span id="bDangerLbl">Un prédateur rôde</span></label>
        <label class="chk"><input type="checkbox" id="bWalls"> <span>Des murs dans l'arène</span></label>
        <div class="testbox"><canvas id="bArena" aria-label="Mini-monde de test : la créature de ce cerveau cherche à manger"></canvas></div>
        <dl class="facts">
          <dt>Essai</dt><dd id="tTry"></dd>
          <dt>Vie en cours</dt><dd id="tNow"></dd>
          <dt>Meilleure vie</dt><dd id="tBest"></dd>
          <dt>Moyenne</dt><dd id="tAvg"></dd>
        </dl>
        <div class="row"><button id="bRestart">Relancer le test</button></div>
        <p class="note">Quand la créature meurt, un nouvel essai démarre tout seul. Pas de naissances dans cette arène.</p>
      </div>
    </details>`;

  const q = id => $(id);
  const listEl = q('bList'), emptyEl = q('bEmpty'), nameEl = q('bName');
  const gEdit = q('bEdit'), gTest = q('bTest');

  /* ---------- liste des cerveaux enregistrés ---------- */
  function fmtDate(at) { return at ? new Date(at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : ''; }
  function paintList() {
    listEl.textContent = '';
    emptyEl.hidden = lib.length > 0;
    for (const b of lib) {
      const li = document.createElement('li');
      const used = pick === b.id;
      li.innerHTML = `<div class="b-head"><strong>${esc(b.name)}</strong><small>${KIND[b.kind]}${b.at ? ' · ' + esc(fmtDate(b.at)) : ''}${used ? ' · utilisé pour déposer' : ''}</small></div>
        <div class="row tight"><button data-a="edit">Modifier</button><button data-a="use" aria-pressed="${used}">${used ? 'Utilisé' : 'Déposer'}</button><button data-a="export">Exporter</button><button data-a="del" class="danger">Supprimer</button></div>`;
      li.querySelector('[data-a=edit]').addEventListener('click', () => editBrain(b));
      li.querySelector('[data-a=use]').addEventListener('click', () => { setPick(used ? '' : b.id); if (!used) ctx.useForDrop(testSp, b); });
      li.querySelector('[data-a=export]').addEventListener('click', () => download(b.name, { app: 'petri-brain', version: 1, name: b.name, kind: b.kind, reflexes: b.reflexes, w: b.w }));
      const del = li.querySelector('[data-a=del]'); let t = 0;
      del.addEventListener('click', () => {
        if (!del.classList.contains('armed')) { del.classList.add('armed'); del.textContent = 'Confirmer ?'; t = setTimeout(() => { del.classList.remove('armed'); del.textContent = 'Supprimer'; }, 3000); return; }
        clearTimeout(t); lib = lib.filter(x => x.id !== b.id); if (pick === b.id) setPick('');
        if (draft.id === b.id) draft.id = null;
        writeLib(); paintList(); fillPickSelect(); ctx.toast('Cerveau « ' + b.name + ' » supprimé.');
      });
      listEl.appendChild(li);
    }
  }
  function setPick(id) {
    pick = byId(id) ? id : '';
    localStorage.setItem(LS_PICK, pick);
    if (pickSel) pickSel.value = pick;
    paintList();
  }
  let pickSel = null;
  function fillPickSelect() {
    if (!pickSel) return;
    pickSel.textContent = '';
    const o0 = document.createElement('option'); o0.value = ''; o0.textContent = 'D\'origine'; pickSel.appendChild(o0);
    for (const b of lib) { const o = document.createElement('option'); o.value = b.id; o.textContent = b.name; pickSel.appendChild(o); }
    if (!byId(pick)) pick = '';
    pickSel.value = pick;
  }

  function download(name, obj) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }));
    a.download = (String(name).replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'cerveau') + '.petri-cerveau.json';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  q('bExportAll').addEventListener('click', () => {
    if (!lib.length) { ctx.toast('Rien à exporter : la bibliothèque est vide.', 'warn'); return; }
    download('mes-cerveaux', { app: 'petri-brains', version: 1, brains: lib.map(b => ({ name: b.name, kind: b.kind, reflexes: b.reflexes, w: b.w })) });
  });
  q('bImport').addEventListener('click', () => q('bFile').click());
  q('bFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const o = JSON.parse(await f.text());
      const items = o && o.app === 'petri-brains' && Array.isArray(o.brains) ? o.brains : o && o.app === 'petri-brain' ? [o] : null;
      if (!items) throw new Error('Fichier non reconnu : ce n\'est pas un cerveau Pétri.');
      let n = 0;
      for (const it of items) {
        const w = sanitizeBrain(it.w);
        if (!w) continue;
        lib.push({ id: newId(), name: String(it.name || f.name.replace(/\..*$/, '') || 'Importé').slice(0, 40), kind: KIND[it.kind] ? it.kind : 'weights', reflexes: it.reflexes || null, at: Date.now(), w: Array.from(w, r4) });
        n++;
      }
      if (!n) throw new Error('Aucun cerveau valide dans ce fichier (il faut ' + NW + ' poids par cerveau).');
      writeLib(); paintList(); fillPickSelect();
      ctx.toast(n === 1 ? 'Cerveau importé.' : n + ' cerveaux importés.', 'info');
    } catch (err) { ctx.toast(err.message || 'Import impossible.', 'err', 6000); }
  });

  /* ---------- éditeur : en-tête, modes ---------- */
  function paintDraftHead() { nameEl.value = draft.name; }
  nameEl.addEventListener('input', () => { draft.name = nameEl.value; });
  q('bNew').addEventListener('click', () => { draft = freshDraft(); setMode('reflex'); paintAll(); restartTest(true); ctx.toast('Cerveau neuf : les réflexes de départ.'); });
  q('bSaveBrain').addEventListener('click', () => {
    const name = draft.name.trim().slice(0, 40);
    if (!name) { ctx.toast('Donne un nom au cerveau avant de l\'enregistrer.', 'warn'); nameEl.focus(); return; }
    const rec = { name, kind: draft.kind, reflexes: draft.kind === 'reflexes' ? Object.assign({}, draft.reflexes) : null, w: Array.from(draft.w, r4), at: Date.now() };
    // même nom que le cerveau ouvert : on le met à jour ; autre nom : nouveau cerveau, l'ancien reste intact
    const old = draft.id && byId(draft.id);
    const update = old && old.name === name;
    if (update) Object.assign(old, rec); else { draft.id = newId(); lib.unshift(Object.assign({ id: draft.id }, rec)); }
    draft.name = name; nameEl.value = name;
    if (writeLib()) {
      paintList(); fillPickSelect();
      ctx.toast(update ? 'Cerveau « ' + name + ' » mis à jour.' : old ? 'Enregistré sous « ' + name + ' » : l\'ancien « ' + old.name + ' » est conservé.' : 'Cerveau « ' + name + ' » enregistré.');
    }
  });
  function editBrain(b) {
    draft = { id: b.id, name: b.name, w: Float32Array.from(b.w), kind: b.kind, reflexes: Object.assign(reflexDefaults(), b.reflexes || {}) };
    setMode(b.kind === 'reflexes' ? 'reflex' : 'weights');
    gEdit.open = true; paintAll(); restartTest(true);
    gEdit.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  }

  let mode = 'reflex';
  function setMode(m) {
    mode = m;
    document.querySelectorAll('#bMode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m));
    q('bModeReflex').hidden = m !== 'reflex'; q('bModeWeights').hidden = m !== 'weights'; q('bModeCopy').hidden = m !== 'copy';
    netDirty = true;
  }
  document.querySelectorAll('#bMode button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.m)));

  /* ---------- mode réflexes ---------- */
  const reflexOut = {};
  (function buildReflexes() {
    const box = q('bReflexList');
    for (const f of REFLEXES) {
      const l = document.createElement('label'); l.className = 'sl';
      l.innerHTML = `<span>${esc(f.label)}</span><output></output><input type="range" min="${f.min}" max="${f.max}" step="${f.step}" aria-label="${esc(f.label)}"><small class="rhint">${esc(f.hint)}</small>`;
      const inp = l.querySelector('input'), out = l.querySelector('output');
      reflexOut[f.key] = { inp, out };
      inp.addEventListener('input', () => {
        draft.reflexes[f.key] = +inp.value; out.textContent = fmtR(+inp.value);
        draft.w = brainFromReflexes(draft.reflexes); draft.kind = 'reflexes';
        netDirty = true; restartSoon();
      });
      box.appendChild(l);
    }
  })();
  const fmtR = v => (+v).toFixed(1).replace('.', ',');
  function paintReflexes() {
    for (const f of REFLEXES) {
      const v = draft.reflexes[f.key] === undefined ? f.def : draft.reflexes[f.key];
      reflexOut[f.key].inp.value = v; reflexOut[f.key].out.textContent = fmtR(v);
    }
  }
  q('bReflexReset').addEventListener('click', () => {
    draft.reflexes = reflexDefaults(); draft.w = brainFromReflexes(draft.reflexes); draft.kind = 'reflexes';
    paintReflexes(); netDirty = true; restartTest(true);
  });

  /* ---------- mode poids : lien sélectionné ---------- */
  // un nœud = { layer: 0 entrée | 1 caché | 2 sortie, idx }
  let sel = { a: { layer: 0, idx: 0 }, b: { layer: 1, idx: 0 } };
  const fromSel = q('bFrom'), toSel = q('bTo'), wSl = q('bWSl');
  const nodeName = (n) => n.layer === 0 ? IN_LABELS[n.idx] : n.layer === 1 ? 'caché ' + (n.idx + 1) + ' (' + HID_ROLE[n.idx] + ')' : OUT_LABELS[n.idx];
  function linkIndex(s) { return s.a.layer === 0 ? s.b.idx * NI + s.a.idx : NH * NI + s.b.idx * NH + s.a.idx; }
  function fillSelects() {
    fromSel.textContent = '';
    const g1 = document.createElement('optgroup'); g1.label = 'Entrées';
    IN_LABELS.forEach((l, i) => { const o = document.createElement('option'); o.value = '0:' + i; o.textContent = l; g1.appendChild(o); });
    const g2 = document.createElement('optgroup'); g2.label = 'Neurones cachés';
    for (let j = 0; j < NH; j++) { const o = document.createElement('option'); o.value = '1:' + j; o.textContent = nodeName({ layer: 1, idx: j }); g2.appendChild(o); }
    fromSel.append(g1, g2);
    fillTo();
  }
  function fillTo() {
    toSel.textContent = '';
    const n = sel.a.layer === 0 ? NH : NO;
    for (let k = 0; k < n; k++) { const o = document.createElement('option'); o.value = (sel.a.layer + 1) + ':' + k; o.textContent = nodeName({ layer: sel.a.layer + 1, idx: k }); toSel.appendChild(o); }
  }
  function paintLink() {
    fromSel.value = sel.a.layer + ':' + sel.a.idx;
    if (+toSel.options[0]?.value.split(':')[0] !== sel.a.layer + 1) fillTo();
    toSel.value = sel.b.layer + ':' + sel.b.idx;
    const v = draft.w[linkIndex(sel)];
    wSl.value = v; q('bWOut').textContent = (+v).toFixed(2).replace('.', ',');
    q('bWLabel').textContent = nodeName(sel.a).split(' (')[0] + ' → ' + nodeName(sel.b).split(' (')[0];
    netDirty = true;
  }
  const parseNode = s => { const [l, i] = s.split(':').map(Number); return { layer: l, idx: i }; };
  fromSel.addEventListener('change', () => {
    const a = parseNode(fromSel.value);
    sel = { a, b: { layer: a.layer + 1, idx: sel.b.layer === a.layer + 1 ? sel.b.idx : 0 } };
    fillTo(); paintLink();
  });
  toSel.addEventListener('change', () => { sel.b = parseNode(toSel.value); paintLink(); });
  function setWeight(v) {
    draft.w[linkIndex(sel)] = clamp(+v || 0, -4, 4); draft.kind = 'weights';
    q('bWOut').textContent = (+v).toFixed(2).replace('.', ','); netDirty = true; restartSoon();
  }
  wSl.addEventListener('input', () => setWeight(wSl.value));
  q('bWZero').addEventListener('click', () => { setWeight(0); paintLink(); });
  q('bWClear').addEventListener('click', () => { draft.w = new Float32Array(NW); draft.kind = 'weights'; paintLink(); restartTest(true); });
  q('bWNoise').addEventListener('click', () => {
    for (let i = 0; i < NW; i++) draft.w[i] = clamp(draft.w[i] + (Math.random() + Math.random() + Math.random() - 1.5) * 0.4, -4, 4);
    draft.kind = 'weights'; paintLink(); restartTest(true);
  });

  /* ---------- mode copie ---------- */
  q('bCopy').addEventListener('click', () => {
    const c = ctx.getSelected();
    if (!c) { ctx.toast('Aucune créature observée : choisis l\'outil Observer et clique une créature.', 'warn'); return; }
    const w = sanitizeBrain(c.w);
    if (!w) { ctx.toast('Ce cerveau ne peut pas être copié.', 'err'); return; }
    draft = { id: null, name: ('Copie de ' + c.name).slice(0, 40), w, kind: 'copy', reflexes: reflexDefaults() };
    paintAll(); restartTest(true);
    q('bCopyInfo').textContent = 'Copié depuis ' + c.name + '. Retouche-le dans l\'onglet Poids ou enregistre-le tel quel.';
    ctx.toast('Cerveau de ' + c.name + ' copié dans l\'éditeur.');
  });
  function paintCopyBtn() {
    const c = ctx.getSelected(), b = q('bCopy');
    b.disabled = !c;
    if (!c && !q('bCopyInfo').textContent.startsWith('Copié')) q('bCopyInfo').textContent = 'Aucune créature observée pour l\'instant.';
  }

  /* ---------- schéma du réseau (interactif en mode Poids) ---------- */
  const net = q('bNet');
  let netDirty = true, netBox = null;
  const FONT = '10.5px Bahnschrift,"Segoe UI",sans-serif';
  function layout(w, h) {
    const T = 12, xi = 120, xo = w - 62, xh = (xi + xo) / 2;
    const ys = n => Array.from({ length: n }, (_, i) => n === 1 ? h / 2 : T + (h - 2 * T) * i / (n - 1));
    return { xs: [xi, xh, xo], ys: [ys(NI), ys(NH), ys(NO)], w, h };
  }
  const pos = (L, n) => ({ x: L.xs[n.layer], y: L.ys[n.layer][n.idx] });
  function weightOf(a, b) { return draft.w[a.layer === 0 ? b.idx * NI + a.idx : NH * NI + b.idx * NH + a.idx]; }

  function drawNet() {
    const s = P.prep(net); if (!s) return;
    const { g, w, h } = s, L = layout(w, h); netBox = L;
    const live = T.c && !T.c.dead ? T.c : null;
    const act = [live ? live.inp : null, live ? live.hid : null, live ? live.out : null];
    const sn = sel;
    const sNodes = [sn.a, sn.b];
    const link = (a, b, selected) => {
      const wt = weightOf(a, b);
      if (!selected && Math.abs(wt) < 0.02) return;
      const p = pos(L, a), r = pos(L, b), ac = act[a.layer] ? act[a.layer][a.idx] : 0;
      const al = Math.min(.85, .06 + Math.abs(wt) * .1 + Math.abs(wt * ac) * .5);
      g.strokeStyle = wt >= 0 ? `rgba(15,127,98,${al})` : `rgba(200,23,93,${al})`;
      g.lineWidth = Math.min(3.5, .4 + Math.abs(wt) * .9);
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(r.x, r.y); g.stroke();
    };
    for (let j = 0; j < NH; j++) for (let i = 0; i < NI; i++) link({ layer: 0, idx: i }, { layer: 1, idx: j }, false);
    for (let k = 0; k < NO; k++) for (let j = 0; j < NH; j++) link({ layer: 1, idx: j }, { layer: 2, idx: k }, false);
    // lien choisi : trait d'encre avec un liseré clair
    { const p = pos(L, sn.a), r = pos(L, sn.b);
      g.lineCap = 'round';
      g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(r.x, r.y); g.stroke();
      const wt = weightOf(sn.a, sn.b);
      g.strokeStyle = Math.abs(wt) < 0.02 ? '#1b2a3a' : wt > 0 ? '#0f7f62' : '#c8175d'; g.lineWidth = 3; g.setLineDash(Math.abs(wt) < 0.02 ? [3, 3] : []);
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(r.x, r.y); g.stroke(); g.setLineDash([]); }
    g.font = FONT; g.textBaseline = 'middle';
    for (let layer = 0; layer < 3; layer++) {
      const n = layer === 0 ? NI : layer === 1 ? NH : NO;
      for (let idx = 0; idx < n; idx++) {
        const p = pos(L, { layer, idx }), a = act[layer] ? clamp(act[layer][idx], -1, 1) : 0;
        g.beginPath(); g.arc(p.x, p.y, 5.5, 0, 6.2832);
        g.fillStyle = '#f7f8f6'; g.fill();
        g.fillStyle = a >= 0 ? `rgba(15,127,98,${.06 + a * .94})` : `rgba(200,23,93,${.06 - a * .94})`; g.fill();
        const chosen = sNodes.some(m => m.layer === layer && m.idx === idx);
        g.strokeStyle = '#1b2a3a'; g.lineWidth = chosen ? 2.2 : 1; g.stroke();
        if (layer === 0) { g.textAlign = 'right'; g.fillStyle = chosen ? '#1b2a3a' : '#5b6b76'; g.fillText(IN_LABELS[idx], p.x - 10, p.y); }
        if (layer === 2) { g.textAlign = 'left'; g.fillStyle = chosen ? '#1b2a3a' : '#5b6b76'; g.fillText(OUT_LABELS[idx], p.x + 10, p.y); }
      }
    }
    netDirty = false;
  }
  net.addEventListener('pointerdown', e => {
    if (mode !== 'weights' || !netBox) return;
    const r = net.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, L = netBox;
    // 1) un neurone ?
    let best = null, bd = 9 * 9;
    for (let layer = 0; layer < 3; layer++) for (let idx = 0; idx < L.ys[layer].length; idx++) {
      const p = pos(L, { layer, idx }), d = (p.x - mx) ** 2 + (p.y - my) ** 2;
      if (d < bd) { bd = d; best = { layer, idx }; }
    }
    if (best) {
      if (best.layer === 0) sel = { a: best, b: sel.b.layer === 1 ? sel.b : { layer: 1, idx: 0 } };
      else if (best.layer === 2) sel = { a: sel.a.layer === 1 ? sel.a : { layer: 1, idx: 0 }, b: best };
      else if (sel.b.layer === 1) sel = { a: sel.a, b: best }; else sel = { a: best, b: sel.b };
      fillTo(); paintLink(); return;
    }
    // 2) un lien visible ? (le plus proche, à poids égal le plus fort)
    let bl = null, bs = 6;
    const test = (a, b) => {
      const wt = weightOf(a, b); if (Math.abs(wt) < 0.02) return;
      const p = pos(L, a), t = pos(L, b), dx = t.x - p.x, dy = t.y - p.y;
      const u = clamp(((mx - p.x) * dx + (my - p.y) * dy) / (dx * dx + dy * dy), 0, 1);
      const d = Math.hypot(p.x + u * dx - mx, p.y + u * dy - my) - Math.min(Math.abs(wt), 2) * .5;
      if (d < bs) { bs = d; bl = { a, b }; }
    };
    for (let j = 0; j < NH; j++) for (let i = 0; i < NI; i++) test({ layer: 0, idx: i }, { layer: 1, idx: j });
    for (let k = 0; k < NO; k++) for (let j = 0; j < NH; j++) test({ layer: 1, idx: j }, { layer: 2, idx: k });
    if (bl) { sel = bl; fillTo(); paintLink(); }
  });

  /* ---------- test en direct ---------- */
  const T = { sim: null, view: null, c: null, sp: 0, speed: 1, lives: [], n: 0, soon: 0, acc: 0 };
  let testSp = 0;
  const arena = q('bArena');
  const spBox = q('bSpBtns');
  SPECIES.forEach((s, i) => {
    const b = document.createElement('button');
    b.setAttribute('aria-pressed', i === 0); b.innerHTML = `<i class="dot ${['', 'pred', 'scav'][i]}" style="--c:${s.color}"></i>${s.name[0].toUpperCase() + s.name.slice(1)}`;
    b.addEventListener('click', () => { testSp = i; T.sp = i; spBox.querySelectorAll('button').forEach((x, k) => x.setAttribute('aria-pressed', k === i)); paintDanger(); restartTest(true); });
    spBox.appendChild(b);
  });
  function paintDanger() {
    q('bDangerRow').hidden = T.sp === 1;
    q('bDangerLbl').textContent = 'Un prédateur rôde';
  }
  q('bSpeed').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    T.speed = +b.dataset.v; q('bSpeed').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  }));
  q('bDanger').addEventListener('change', () => restartTest(true));
  q('bWalls').addEventListener('change', () => restartTest(true));
  q('bRestart').addEventListener('click', () => restartTest(true));

  const WALLS = [[-200, -80, 28], [150, 120, 32], [260, -110, 26], [-120, 160, 30], [40, -200, 24], [-280, 60, 26]];
  const CX = 800, CY = 500;
  function buildArena() {
    const s = new Sim(7000 + (++T.n));
    Object.assign(s.params, { immigration: false, seasons: false, fertile: false, foodRate: 0, scavengers: true, maxPop: 1, mut: 0 });
    s.cs = []; s.food = []; s.meat = []; s.obs = []; s.zones = []; s.events = [];
    if (q('bWalls').checked) for (const [dx, dy, r] of WALLS) s.addObstacle(CX + dx, CY + dy, r);
    T.sim = s;
    T.c = s.spawn(T.sp, CX, CY, draft.w);
    T.birth = s.t;
    if (!T.view) { T.view = new P.Renderer(arena, s); T.view.opts.quality = 'normal'; }
    T.view.sim = s; T.view.needClear = true; T.view.setRel(5.5);
    T.view.cam.x = CX; T.view.cam.y = CY; T.view.selected = T.c;
    refill();
  }
  function refill() {
    const s = T.sim, c = T.c, near = (r) => ({ x: c.x + (Math.random() * 2 - 1) * r, y: c.y + (Math.random() * 2 - 1) * r * .7 });
    if (T.sp === 0) {
      while (s.food.length < 30) { const p = near(300); s.addFood(p.x, p.y); }
    } else if (T.sp === 2) {
      let n = 0; for (const m of s.meat) if (!m.dead) n++;
      while (n++ < 10) { const p = near(300); s.addMeat(p.x, p.y, 45); }
    } else {
      let n = 0; for (const o of s.cs) if (o.sp === 0 && !o.dead) { n++; o.energy = 150; }
      while (n++ < 8) { const p = near(260); s.spawn(0, p.x, p.y); }
    }
    if (T.sp !== 1 && q('bDanger').checked) {
      let pr = null; for (const o of s.cs) if (o.sp === 1 && !o.dead) pr = o;
      if (!pr) { const a = Math.random() * 6.28; pr = s.spawn(1, c.x + Math.cos(a) * 240, c.y + Math.sin(a) * 240); }
      pr.energy = 150;
    }
  }
  function restartTest(resetLives) { clearTimeout(T.soon); T.soon = 0; if (resetLives) T.lives = []; buildArena(); paintStats(); }
  function restartSoon() { clearTimeout(T.soon); T.soon = setTimeout(() => restartTest(true), 350); }
  function endLife() {
    const ticks = T.sim.t - T.birth;
    T.lives.push({ ticks, meals: T.c.eaten, dead: T.c.dead });
    if (T.lives.length > 60) T.lives.shift();
    buildArena();
  }
  const fmtS = ticks => (ticks / 60).toFixed(1).replace('.', ',') + ' s';
  function paintStats() {
    const L = T.lives, c = T.c;
    q('tTry').textContent = '№ ' + (L.length + 1);
    q('tNow').textContent = c ? fmtS(T.sim.t - T.birth) + ', ' + c.eaten + ' repas, énergie ' + Math.max(0, Math.round(c.energy)) : '';
    if (!L.length) { q('tBest').textContent = 'pas encore de vie terminée'; q('tAvg').textContent = ''; return; }
    const best = L.reduce((m, l) => l.meals > m.meals ? l : m, L[0]);
    const tt = L.reduce((a, l) => a + l.ticks, 0), mm = L.reduce((a, l) => a + l.meals, 0);
    q('tBest').textContent = best.meals + ' repas en ' + fmtS(best.ticks);
    q('tAvg').textContent = (mm / Math.max(1, tt) * 1000).toFixed(1).replace('.', ',') + ' repas / 1000 pas, vie moyenne ' + fmtS(tt / L.length) + ' (' + L.length + ' essais)';
  }

  /* ---------- boucle (active seulement quand l'onglet est visible) ---------- */
  let frame = 0, lastW = 0, lastH = 0;
  function loop() {
    requestAnimationFrame(loop);
    if (panel.hidden || document.hidden) return;
    frame++;
    if (gTest.open && T.sim) {
      try {
        const steps = reduced ? 1 : T.speed;
        for (let i = 0; i < steps; i++) {
          T.sim.tick();
          if (T.sim.t % 10 === 0) refill();
          if (T.c.dead || T.sim.t - T.birth > 3600) { endLife(); break; }
        }
      } catch (e) { ctx.toast('Le test a rencontré une erreur (' + e.message + ').', 'err', 6000); T.sim = null; return; }
      const v = T.view, p = arena.parentElement;
      if (p.clientWidth !== lastW || p.clientHeight !== lastH) { lastW = p.clientWidth; lastH = p.clientHeight; v.resize(); }
      if (!T.c.dead) { v.cam.x = T.c.x; v.cam.y = T.c.y; v.norm(); }
      v.selected = T.c; v.draw(false);
      if (frame % 6 === 0) paintStats();
    }
    if (gEdit.open && (netDirty || (T.c && frame % 2 === 0))) drawNet();
    if (frame % 20 === 0 && mode === 'copy') paintCopyBtn();
  }

  /* ---------- assemblage ---------- */
  function paintAll() { paintDraftHead(); paintReflexes(); paintLink(); paintList(); netDirty = true; }
  fillSelects(); paintAll(); setMode('reflex'); paintDanger();

  P.Brains = {
    /* Poids du cerveau choisi pour déposer des créatures (undefined = cerveau d'origine). */
    weightsFor(id) { const b = byId(id === undefined ? pick : id); return b ? sanitizeBrain(b.w) : undefined; },
    picked() { return pick; },
    bind(o) {
      ctx = Object.assign(ctx, o);
      if (o.select) {
        pickSel = o.select; fillPickSelect();
        pickSel.addEventListener('change', () => { setPick(pickSel.value); });
      }
    },
  };
  restartTest(true);
  requestAnimationFrame(loop);
})();
