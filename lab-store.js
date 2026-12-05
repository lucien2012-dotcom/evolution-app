/* lab-store.js : état partagé de l'atelier des cerveaux + bascule Culture / Atelier.
   Chargé après sim.js et lab-core.js, avant lab.js, lab-test.js et ui.js.
   lab.js (bibliothèque, conception) et lab-test.js (tests, comparaison, entraînement, scénarios) ne se parlent
   qu'à travers Petri.LabStore. ui.js (le monde) utilise Petri.Brains (menu « Cerveau » de la barre d'outils).
   L'API complète est décrite dans CONTRAT_SIM.md, section « Atelier ». */
(() => {
  'use strict';
  const S = PetriSim, L = PetriLab, P = window.Petri = window.Petri || {};
  const { sanitizeSpec, normShape, compile, LEGACY_SHAPE, REFLEXES, applyLinks } = S;
  const LS_LIB = 'petri.lab.v1', LS_OLD = 'petri.brains.v1', LS_PICK = 'petri.brains.pick';
  const LS_SCN = 'petri.lab.scenarios.v1', LS_RFX = 'petri.lab.reflexes.v1', LS_UI = 'petri.lab.ui';
  const r4 = v => Math.round(v * 1e4) / 1e4;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const newId = (p) => (p || 'b') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const ORIGINS = { reflexes: 'Réflexes', weights: 'Poids', copy: 'Copié', trained: 'Entraîné', import: 'Importé', random: 'Hasard', blank: 'Vide' };
  const MAX_VERSIONS = 20;

  /* ---------- événements ---------- */
  const handlers = {};
  const on = (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); return () => { handlers[ev] = handlers[ev].filter(f => f !== fn); }; };
  const emit = (ev, data) => { for (const f of handlers[ev] || []) { try { f(data); } catch (e) { console.error(e); } } };

  let ctx = { toast: (m) => console.log(m), getSelected: () => null, getSim: () => null, useForDrop: () => {} };
  const toast = (m, kind, ms) => ctx.toast(m, kind, ms);

  /* ---------- stockage ---------- */
  const readJSON = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } };
  const writeJSON = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { toast('Le navigateur refuse d\'enregistrer (stockage plein). Exporte tes cerveaux en fichier .json.', 'err', 7000); return false; }
  };

  /* ---------- bibliothèque de cerveaux ----------
     Fiche : { id, name, notes, tags: [], color, sp (espèce conseillée 0/1/2, -1 = toutes), fav, origin, parent,
               shape, w: [nombres], body: {…}|null, reflexes: {clé: valeur}|null, created, at,
               versions: [{ at, label, shape, w, body }] (anciennes versions, la plus récente en premier),
               bench: { scenario, name, mean, sd, trials, at }|null (dernier banc d'essai) } */
  function normRec(o) {
    if (!o || typeof o !== 'object') return null;
    const spec = sanitizeSpec(o.shape ? { shape: o.shape, w: o.w, body: o.body } : (o.w ? { w: o.w, body: o.body } : null));
    if (!spec) return null;
    const versions = [];
    for (const v of Array.isArray(o.versions) ? o.versions.slice(0, MAX_VERSIONS) : []) {
      const vs = sanitizeSpec(v && v.shape ? { shape: v.shape, w: v.w, body: v.body } : null);
      if (vs) versions.push({ at: +v.at || 0, label: String(v.label || '').slice(0, 60), shape: vs.shape, w: Array.from(vs.w, r4), body: vs.body });
    }
    return {
      id: String(o.id || newId()), name: String(o.name || 'Sans nom').slice(0, 40), notes: String(o.notes || '').slice(0, 2000),
      tags: (Array.isArray(o.tags) ? o.tags : []).map(t => String(t).trim().slice(0, 20)).filter(Boolean).slice(0, 8),
      color: /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : '', sp: [0, 1, 2].includes(+o.sp) ? +o.sp : -1, fav: !!o.fav,
      origin: ORIGINS[o.origin] ? o.origin : (o.kind === 'reflexes' ? 'reflexes' : o.kind === 'copy' ? 'copy' : 'weights'),
      parent: o.parent ? String(o.parent) : '',
      shape: spec.shape, w: Array.from(spec.w, r4), body: spec.body,
      reflexes: o.reflexes && typeof o.reflexes === 'object' ? Object.assign({}, o.reflexes) : null,
      created: +o.created || +o.at || Date.now(), at: +o.at || Date.now(), versions,
      bench: o.bench && typeof o.bench === 'object' ? o.bench : null,
    };
  }
  let lib = (readJSON(LS_LIB, null) || []).map(normRec).filter(Boolean);
  // reprise de l'ancienne bibliothèque (onglet « Cerveaux » d'avant l'atelier)
  if (!localStorage.getItem(LS_LIB)) {
    const old = readJSON(LS_OLD, []);
    if (Array.isArray(old) && old.length) { lib = old.map(normRec).filter(Boolean); writeJSON(LS_LIB, lib); }
  }
  const writeLib = () => writeJSON(LS_LIB, lib);
  const byId = id => lib.find(b => b.id === id) || null;
  const specOf = rec => rec ? sanitizeSpec({ shape: rec.shape, w: rec.w, body: rec.body }) : null;

  function saveRec(rec, label) {
    const r = normRec(rec); if (!r) return null;
    const old = byId(r.id);
    if (old) {
      // l'ancienne version part dans l'historique si les poids, la forme ou le corps ont changé
      const changed = JSON.stringify([old.shape, old.w, old.body]) !== JSON.stringify([r.shape, r.w, r.body]);
      r.versions = old.versions.slice();
      if (changed) r.versions.unshift({ at: old.at, label: label || 'avant modification', shape: old.shape, w: old.w, body: old.body });
      r.versions = r.versions.slice(0, MAX_VERSIONS);
      r.created = old.created; r.at = Date.now();
      lib[lib.indexOf(old)] = r;
    } else { r.at = Date.now(); lib.unshift(r); }
    writeLib(); emit('lib', { id: r.id }); fillPick();
    return r;
  }
  function removeRec(id) {
    const r = byId(id); if (!r) return false;
    lib = lib.filter(b => b.id !== id);
    if (pick === id) setPick('');
    if (draft.id === id) { draft.id = null; emit('draft', { reason: 'detach' }); }
    writeLib(); emit('lib', { id }); fillPick();
    return true;
  }
  function duplicateRec(id) {
    const r = byId(id); if (!r) return null;
    return saveRec(Object.assign({}, r, { id: newId(), name: ('Copie de ' + r.name).slice(0, 40), parent: r.id, versions: [], created: Date.now() }));
  }
  function restoreVersion(id, k) {
    const r = byId(id); if (!r || !r.versions[k]) return null;
    const v = r.versions[k];
    return saveRec(Object.assign({}, r, { shape: v.shape, w: v.w, body: v.body }), 'avant retour à une version du ' + new Date(v.at).toLocaleString('fr-FR'));
  }

  /* ---------- fichiers ---------- */
  function download(name, obj, ext) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }));
    a.download = (String(name).replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'atelier') + (ext || '.petri-cerveau.json');
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const recOut = r => ({ name: r.name, notes: r.notes, tags: r.tags, color: r.color, sp: r.sp, origin: r.origin, shape: r.shape, w: r.w, body: r.body, reflexes: r.reflexes, created: r.created, versions: r.versions, bench: r.bench });
  function exportBrains(ids) {
    const list = ids ? ids.map(byId).filter(Boolean) : lib;
    if (!list.length) { toast('Rien à exporter : la bibliothèque est vide.', 'warn'); return; }
    if (list.length === 1) download(list[0].name, Object.assign({ app: 'petri-brain', version: 2 }, recOut(list[0])));
    else download('mes-cerveaux', { app: 'petri-brains', version: 2, brains: list.map(recOut) });
  }
  /* Importe un fichier (cerveau seul, plusieurs cerveaux, scénario(s), ou paquet complet de l'atelier). Renvoie un résumé. */
  async function importFile(file) {
    const o = JSON.parse(await file.text());
    let nb = 0, ns = 0, nr = 0;
    const addBrain = it => { const r = normRec(Object.assign({}, it, { id: newId(), origin: it.origin || 'import' })); if (r) { lib.unshift(r); nb++; } };
    if (o && o.app === 'petri-brain') addBrain(o);
    else if (o && o.app === 'petri-brains' && Array.isArray(o.brains)) o.brains.forEach(addBrain);
    else if (o && o.app === 'petri-scenario') { saveScenario(Object.assign({}, o.scenario, { id: '' })); ns++; }
    else if (o && o.app === 'petri-lab') {
      (o.brains || []).forEach(addBrain);
      for (const s of o.scenarios || []) { saveScenario(Object.assign({}, s, { id: '' })); ns++; }
      for (const r of o.reflexes || []) { if (saveReflex(Object.assign({}, r, { key: '' }))) nr++; }
    } else throw new Error('Fichier non reconnu : ce n\'est ni un cerveau, ni un scénario, ni un paquet de l\'atelier Pétri.');
    if (nb) { writeLib(); emit('lib', {}); fillPick(); }
    if (!nb && !ns && !nr) throw new Error('Rien de valide dans ce fichier.');
    return { brains: nb, scenarios: ns, reflexes: nr };
  }
  function exportAll() {
    download('atelier-petri', { app: 'petri-lab', version: 2, brains: lib.map(recOut), scenarios: userScn.map(L.scenarioToJSON), reflexes: customRfx }, '.petri-atelier.json');
  }

  /* ---------- brouillon (cerveau en cours d'édition) + annuler / refaire ----------
     draft : { id (fiche d'origine ou null), name, notes, tags, color, sp, origin, reflexes, brain: { shape, w: Float32Array, body } } */
  const freshDraft = () => ({ id: null, name: 'Mon cerveau', notes: '', tags: [], color: '', sp: 0, origin: 'reflexes', parent: '',
    reflexes: Object.assign(S.reflexDefaults()), brain: { shape: LEGACY_SHAPE, w: S.brainFromReflexes({}), body: null } });
  let draft = freshDraft(), dirty = false;
  const undoStack = [], redoStack = [];
  const snap = () => ({ brain: { shape: draft.brain.shape, w: Float32Array.from(draft.brain.w), body: draft.brain.body ? Object.assign({}, draft.brain.body) : null }, reflexes: draft.reflexes ? Object.assign({}, draft.reflexes) : null, origin: draft.origin });
  let lastPush = 0, lastReason = '';
  function pushUndo(reason) {
    // les réglages continus (curseur glissé) ne font qu'une seule étape d'annulation
    const now = Date.now();
    if (reason && reason === lastReason && now - lastPush < 800) { lastPush = now; return; }
    undoStack.push(snap()); if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0; lastPush = now; lastReason = reason || '';
  }
  /* Remplace le cerveau du brouillon (forme, poids et/ou corps). reason : texte court (« poids », « forme », …). */
  function setBrain(brain, reason, extra) {
    const spec = sanitizeSpec(brain);
    if (!spec) { toast('Cerveau invalide : modification refusée.', 'err'); return false; }
    pushUndo(reason);
    draft.brain = spec;
    if (extra) Object.assign(draft, extra);
    dirty = true; emit('draft', { reason: reason || 'brain' });
    return true;
  }
  /* Petite modification en place d'un poids (rapide, pour les curseurs). */
  function setWeight(idx, v, reason) {
    if (!(idx >= 0 && idx < draft.brain.w.length)) return;
    pushUndo(reason || 'poids');
    draft.brain.w[idx] = clamp(+v || 0, -4, 4);
    if (draft.origin === 'reflexes') draft.origin = 'weights';
    dirty = true; emit('draft', { reason: reason || 'poids', idx });
  }
  function setMeta(fields) {   // nom, notes, étiquettes, couleur, espèce : pas d'annulation
    Object.assign(draft, fields); dirty = true; emit('draft', { reason: 'meta' });
  }
  function undo() { if (!undoStack.length) return false; redoStack.push(snap()); const s = undoStack.pop(); Object.assign(draft, s); dirty = true; lastReason = ''; emit('draft', { reason: 'undo' }); return true; }
  function redo() { if (!redoStack.length) return false; undoStack.push(snap()); const s = redoStack.pop(); Object.assign(draft, s); dirty = true; lastReason = ''; emit('draft', { reason: 'redo' }); return true; }
  function newDraft(brain, meta) {
    pushUndo('nouveau');
    draft = Object.assign(freshDraft(), meta || {});
    if (brain) { const s = sanitizeSpec(brain); if (s) draft.brain = s; }
    dirty = false; emit('draft', { reason: 'new' });
  }
  function openInDraft(id) {
    const r = byId(id); if (!r) return false;
    pushUndo('ouvrir');
    draft = { id: r.id, name: r.name, notes: r.notes, tags: r.tags.slice(), color: r.color, sp: r.sp < 0 ? 0 : r.sp, origin: r.origin, parent: r.parent,
      reflexes: r.reflexes ? Object.assign(S.reflexDefaults(), r.reflexes) : null, brain: specOf(r) };
    dirty = false; emit('draft', { reason: 'open' });
    return true;
  }
  /* Enregistre le brouillon dans la bibliothèque. asNew : toujours une nouvelle fiche. */
  function commitDraft(asNew, label) {
    const name = String(draft.name || '').trim().slice(0, 40);
    if (!name) { toast('Donne un nom au cerveau avant de l\'enregistrer.', 'warn'); return null; }
    const old = !asNew && draft.id ? byId(draft.id) : null;
    const rec = Object.assign({}, old || {}, {
      id: old ? old.id : newId(), name, notes: draft.notes, tags: draft.tags, color: draft.color, sp: draft.sp, origin: draft.origin,
      parent: old ? old.parent : (draft.parent || (draft.id && asNew ? draft.id : '')),
      shape: draft.brain.shape, w: Array.from(draft.brain.w, r4), body: draft.brain.body, reflexes: draft.reflexes,
      versions: old ? old.versions : [], bench: old ? old.bench : null,
    });
    const r = saveRec(rec, label);
    if (r) { draft.id = r.id; draft.name = r.name; dirty = false; emit('draft', { reason: 'saved' }); }
    return r;
  }
  function draftFromCreature(c) {
    if (!c) { toast('Aucune créature observée : dans la Culture, choisis l\'outil Observer et clique une créature.', 'warn'); return false; }
    const sim = ctx.getSim();
    const brain = sim ? sim.brainOf(c) : { shape: c.net ? c.net.shape : LEGACY_SHAPE, w: c.w, body: Object.assign({}, c.g) };
    newDraft(brain, { name: ('Copie de ' + c.name).slice(0, 40), origin: 'copy', sp: c.sp, reflexes: null,
      notes: 'Copié de ' + c.name + ' (génération ' + c.gen + ', ' + c.kids + ' descendants, ' + c.eaten + ' repas).' });
    return true;
  }

  /* ---------- réflexes (ceux du moteur + ceux créés par Lucien) ----------
     Réflexe perso : { key: 'c…', label, hint, min, max, step, def, links: [[de, vers, poids, proportionnel?]], custom: true }
     Les adresses (« i:tgtDir », « h0:3 », « o:turn ») sont décrites dans sim.js. */
  let customRfx = (readJSON(LS_RFX, []) || []).map(normReflex).filter(Boolean);
  function normReflex(o) {
    if (!o || typeof o !== 'object') return null;
    const links = (Array.isArray(o.links) ? o.links : []).filter(l => Array.isArray(l) && l.length >= 3 && Number.isFinite(+l[2]))
      .slice(0, 64).map(l => [String(l[0]), String(l[1]), clamp(+l[2], -4, 4), l[3] !== false]);
    const min = Number.isFinite(+o.min) ? +o.min : 0, max = Number.isFinite(+o.max) ? +o.max : 2;
    return { key: o.key ? String(o.key) : newId('c'), label: String(o.label || 'Réflexe perso').slice(0, 40), hint: String(o.hint || '').slice(0, 200),
      min: Math.min(min, max), max: Math.max(min, max), step: clamp(+o.step || 0.1, 0.01, 1), def: clamp(+o.def || 0, Math.min(min, max), Math.max(min, max)), links, custom: true };
  }
  const listReflexes = () => REFLEXES.map(r => Object.assign({ custom: false }, r)).concat(customRfx);
  function saveReflex(r) {
    const n = normReflex(r); if (!n) return null;
    const i = customRfx.findIndex(x => x.key === n.key);
    if (i >= 0) customRfx[i] = n; else customRfx.push(n);
    writeJSON(LS_RFX, customRfx); emit('reflexes', { key: n.key });
    return n;
  }
  function removeReflex(key) { customRfx = customRfx.filter(r => r.key !== key); writeJSON(LS_RFX, customRfx); emit('reflexes', { key }); }
  /* Poids d'un cerveau de forme `shape` d'après les valeurs des curseurs (réflexes du moteur + perso).
     base (facultatif) : poids de départ (sinon zéros). */
  function brainFromAllReflexes(values, shape, base) {
    const sh = normShape(shape || LEGACY_SHAPE), net = compile(sh);
    const w = base && base.length === net.nw ? Float32Array.from(base) : new Float32Array(net.nw);
    for (const f of listReflexes()) {
      const v = values && values[f.key] !== undefined ? +values[f.key] : f.def;
      if (v) applyLinks(net.shape, w, f.links, v);
    }
    return w;
  }

  /* ---------- scénarios de Lucien ---------- */
  let userScn = (readJSON(LS_SCN, []) || []).map(s => { const n = L.normScenario(s); n.id = s.id || newId('s'); return n; });
  const listScenarios = () => L.BUILTIN.concat(userScn);
  const getScenario = id => L.scenarioById(id) || userScn.find(s => s.id === id) || null;
  function saveScenario(s) {
    const n = L.normScenario(s); n.id = s.id && !L.scenarioById(s.id) ? s.id : newId('s');
    const i = userScn.findIndex(x => x.id === n.id);
    if (i >= 0) userScn[i] = n; else userScn.push(n);
    writeJSON(LS_SCN, userScn.map(L.scenarioToJSON)); emit('scenarios', { id: n.id });
    return n;
  }
  function removeScenario(id) { userScn = userScn.filter(s => s.id !== id); writeJSON(LS_SCN, userScn.map(L.scenarioToJSON)); emit('scenarios', { id }); }
  function exportScenario(s) { download(s.name, { app: 'petri-scenario', version: 1, scenario: L.scenarioToJSON(s) }, '.petri-scenario.json'); }

  /* ---------- cerveau choisi pour déposer des créatures dans le monde ---------- */
  let pick = localStorage.getItem(LS_PICK) || '';
  if (!byId(pick)) pick = '';
  let pickSel = null;
  function setPick(id) {
    pick = byId(id) ? id : '';
    localStorage.setItem(LS_PICK, pick);
    if (pickSel) pickSel.value = pick;
    emit('pick', { id: pick });
  }
  function fillPick() {
    if (!pickSel) return;
    pickSel.textContent = '';
    const o0 = document.createElement('option'); o0.value = ''; o0.textContent = 'D\'origine'; pickSel.appendChild(o0);
    for (const b of lib) { const o = document.createElement('option'); o.value = b.id; o.textContent = b.name; pickSel.appendChild(o); }
    if (!byId(pick)) pick = '';
    pickSel.value = pick;
  }

  /* ---------- bascule Culture / Atelier et onglets de l'atelier ---------- */
  const ui = Object.assign({ view: 'sim', tab: 'design' }, readJSON(LS_UI, {}));
  const $ = id => document.getElementById(id);
  function showView(v) {
    v = v === 'lab' ? 'lab' : 'sim';
    ui.view = v; writeJSON(LS_UI, ui);
    document.body.dataset.view = v;
    document.querySelectorAll('#viewSwitch [data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === v));
    const app = $('app'), lab = $('lab');
    if (app) app.hidden = v !== 'sim';
    if (lab) lab.hidden = v !== 'lab';
    emit('view', { view: v });
  }
  function showTab(t) {
    const tabs = [...document.querySelectorAll('#labTabs [data-ltab]')];
    if (!tabs.some(b => b.dataset.ltab === t)) t = 'design';
    ui.tab = t; writeJSON(LS_UI, ui);
    tabs.forEach(b => { const on = b.dataset.ltab === t; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; const p = $('lw-' + b.dataset.ltab); if (p) p.hidden = !on; });
    emit('tab', { tab: t });
  }
  function initShell() {
    document.querySelectorAll('#viewSwitch [data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
    const tabs = [...document.querySelectorAll('#labTabs [data-ltab]')];
    tabs.forEach(b => b.addEventListener('click', () => showTab(b.dataset.ltab)));
    const bar = $('labTabs');
    if (bar) bar.addEventListener('keydown', e => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const names = tabs.map(b => b.dataset.ltab), i = (names.indexOf(ui.tab) + (e.key === 'ArrowRight' ? 1 : -1) + names.length) % names.length;
      showTab(names[i]); tabs[i].focus(); e.preventDefault();
    });
    // raccourcis de l'atelier : Ctrl+Z / Ctrl+Y (hors champs de texte)
    document.addEventListener('keydown', e => {
      if (ui.view !== 'lab') return;
      const t = e.target; if (t && (t.tagName === 'INPUT' && t.type === 'text' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { if (undo()) toast('Annulé.'); e.preventDefault(); }
      else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { if (redo()) toast('Rétabli.'); e.preventDefault(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { if (commitDraft(false)) toast('Cerveau « ' + draft.name + ' » enregistré.'); e.preventDefault(); }
    });
    showTab(ui.tab);
    showView(ui.view);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initShell); else initShell();

  /* ---------- API ---------- */
  P.LabStore = {
    on, emit, ORIGINS,
    // bibliothèque
    list: () => lib, get: byId, specOf, save: saveRec, remove: removeRec, duplicate: duplicateRec, restoreVersion,
    exportBrains, exportAll, importFile, download,
    // brouillon
    get draft() { return draft; }, get dirty() { return dirty; },
    setBrain, setWeight, setMeta, newDraft, openInDraft, commitDraft, draftFromCreature,
    undo, redo, canUndo: () => undoStack.length > 0, canRedo: () => redoStack.length > 0,
    // réflexes
    listReflexes, saveReflex, removeReflex, brainFromAllReflexes,
    // scénarios
    listScenarios, getScenario, saveScenario, removeScenario, exportScenario,
    // monde
    picked: () => pick, setPick, getSelected: () => ctx.getSelected(), getSim: () => ctx.getSim(), useForDrop: (sp, id) => { setPick(id); showView('sim'); ctx.useForDrop(sp); },
    // affichage
    get view() { return ui.view; }, get tab() { return ui.tab; }, showView, showTab,
    toast,
  };
  /* Compatibilité avec ui.js (menu « Cerveau » de la barre d'outils). */
  P.Brains = {
    weightsFor(id) { return specOf(byId(id === undefined ? pick : id)) || undefined; },
    picked: () => pick,
    bind(o) {
      ctx = Object.assign(ctx, o);
      if (o.select) { pickSel = o.select; fillPick(); pickSel.addEventListener('change', () => setPick(pickSel.value)); }
    },
  };
})();
