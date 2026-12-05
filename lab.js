/* lab.js : bibliothèque de cerveaux, barre du cerveau en cours et onglet « Concevoir » de l'atelier.
   Ne parle aux autres parties de l'atelier que par Petri.LabStore (voir CONTRAT_SIM.md).
   Conteneurs : #labLib (bibliothèque), #labDraft (cerveau en cours), #lw-design (éditeur). */
(() => {
  'use strict';
  const S = window.PetriSim, P = window.Petri, LS = P && P.LabStore;
  if (!S || !LS) { console.error('lab.js : PetriSim ou Petri.LabStore est introuvable.'); return; }
  const $ = id => document.getElementById(id);
  const toast = (m, k, ms) => LS.toast(m, k, ms);
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const r2 = v => Math.round(v * 100) / 100;
  const fmt = (v, d = 2) => (Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v).toFixed(d).replace('.', ',').replace('-', '−');
  const clone = o => JSON.parse(JSON.stringify(o));
  const SENS = {}, OUTS = {}, ACTK = {};
  S.SENSORS.forEach(s => { SENS[s.key] = s; });
  S.OUTPUTS.forEach(s => { OUTS[s.key] = s; });
  S.ACTS.forEach(s => { ACTK[s.key] = s; });
  const SPC = S.SPECIES;
  const spColor = sp => sp >= 0 && SPC[sp] ? SPC[sp].color : '#5b6b76';
  const spDot = ['', 'pred', 'scav'];
  const dateFr = t => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const plural = (n, un, plu) => n + ' ' + (n > 1 ? plu : un);
  const active = () => LS.view === 'lab' && LS.tab === 'design' && !document.hidden;
  const shp = () => LS.draft.brain.shape;

  /* ---------- fabrique d'éléments ---------- */
  // ajoute des enfants en sautant null / undefined / false (append natif écrirait « null »)
  const add = (p, ...k) => p.append(...k.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false));
  function el(tag, a, ...kids) {
    const e = document.createElement(tag), late = {};
    if (a) for (const n in a) {
      const v = a[n];
      if (v === undefined || v === null || v === false) continue;
      if (n === 'class') e.className = v;
      else if (n === 'text') e.textContent = v;
      else if (n === 'style') e.style.cssText = v;
      else if (n.slice(0, 2) === 'on') e.addEventListener(n.slice(2), v);
      else if (n === 'value' || n === 'checked' || n === 'disabled' || n === 'selected') late[n] = v;
      else e.setAttribute(n, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      e.append(k.nodeType ? k : document.createTextNode(String(k)));
    }
    for (const n in late) e[n] = late[n];
    return e;
  }
  const setVal = (inp, v) => { if (inp && document.activeElement !== inp && inp.value !== String(v)) inp.value = v; };
  const gauss = () => { let u = 0; while (u === 0) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.2832 * Math.random()); };
  const measure = (() => { const g = document.createElement('canvas').getContext('2d'); return (txt, font) => { g.font = font; return g.measureText(txt).width; }; })();
  const FONT = '10.5px Bahnschrift,"Segoe UI",sans-serif';
  function armButton(btn, label, action) {   // suppression en deux clics
    let t = 0;
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (btn.classList.contains('armed')) { clearTimeout(t); action(); return; }
      btn.classList.add('armed'); btn.textContent = 'Confirmer ?';
      t = setTimeout(() => { btn.classList.remove('armed'); btn.textContent = label; }, 3000);
    });
  }

  /* ---------- outils sur les formes ---------- */
  const LEG = () => clone(S.LEGACY_SHAPE);
  function shapeText(sh) {
    const n = sh.layers.length;
    const hid = n === 0 ? 'aucune couche cachée' : n === 1 ? '1 couche de ' + sh.layers[0]
      : n + ' couches de ' + sh.layers.slice(0, -1).join(', ') + ' et ' + sh.layers[n - 1];
    return plural(sh.inputs.length, 'entrée', 'entrées') + ', ' + hid + ', ' + plural(sh.outputs.length, 'sortie', 'sorties')
      + ', ' + plural(S.weightCount(sh), 'poids', 'poids');
  }
  const shortShape = sh => [sh.inputs.length].concat(sh.layers, [sh.outputs.length]).join(' → ');
  const linkMissing = (sh, l) => (l[0] === 'b' ? S.biasIndex(sh, l[1]) : l[0] === 'r' ? S.recIndex(sh, l[1]) : S.linkIndex(sh, l[0], l[1])) < 0;
  function whyRef(sh, ref) {
    if (S.refPos(sh, ref)) return '';
    const m = /^(i|o|h(\d)):(.+)$/.exec(String(ref));
    if (!m) return 'une adresse valide (« ' + ref + ' »)';
    if (m[1] === 'i') return 'le capteur « ' + (SENS[m[3]] ? SENS[m[3]].label : m[3]) + ' »';
    if (m[1] === 'o') return 'la sortie « ' + (OUTS[m[3]] ? OUTS[m[3]].label : m[3]) + ' »';
    return 'une couche cachée n° ' + (+m[2] + 1) + ' d\'au moins ' + (+m[3] + 1) + ' neurones';
  }
  /* État d'un ensemble de liens dans une forme : { miss, total, kind: 'ok'|'partial'|'none', why: [] } */
  function linkStatus(sh, links) {
    let miss = 0; const why = new Set();
    for (const l of links) {
      if (!linkMissing(sh, l)) continue;
      miss++;
      const kindB = l[0] === 'b' || l[0] === 'r';
      for (const ref of kindB ? [l[1]] : [l[0], l[1]]) { const w = whyRef(sh, ref); if (w) why.add(w); }
      if (l[0] === 'b' && !sh.bias) why.add('les biais activés');
      if (l[0] === 'r' && !sh.rec) why.add('le rebouclage activé');
    }
    if (miss && !why.size) why.add('une seule couche cachée entre les entrées et les sorties');
    return { miss, total: links.length, kind: miss === 0 ? 'ok' : miss === links.length ? 'none' : 'partial', why: [...why] };
  }
  const chipText = st => st.kind === 'ok' ? 'possible' : st.kind === 'partial' ? 'partiel : ' + plural(st.miss, 'lien perdu', 'liens perdus') : 'impossible dans cette forme';

  /* ================================================================
     MODÈLES PRÊTS
     ================================================================ */
  const ZERO = () => { const o = {}; for (const f of S.REFLEXES) o[f.key] = 0; return o; };
  const rx = over => Object.assign(ZERO(), over);
  function fromReflexes(shape, vals, extra, body) {
    const sh = S.normShape(shape), net = S.compile(sh), w = new Float32Array(net.nw);
    S.applyReflexes(w, vals, sh);
    if (extra) S.applyLinks(sh, w, extra, 1);
    return { shape: net.shape, w, body: body || null };
  }
  const MODELS = [
    { name: 'Fondateur d\'origine', sp: 0, note: 'Les réflexes de départ : poursuivre, fuir, éviter les murs, avancer. Le cerveau des fondateurs du monde.',
      build: () => { const r = rx({ chase: 1, flee: 1, walls: 1, drive: 1 }); return { brain: fromReflexes(LEG(), r), reflexes: r }; } },
    { name: 'Brouteur prudent', sp: 0, note: 'Suit la nourriture, mais fuit très fort tout ce qui le chasse et contourne les murs.',
      build: () => { const r = rx({ chase: 1, flee: 1.8, walls: 1.3, drive: 0.7 }); return { brain: fromReflexes(LEG(), r), reflexes: r }; } },
    { name: 'Chasseur', sp: 1, note: 'Pour un prédateur : poursuite forte, élan constant et un peu de faim pour ne pas traîner.',
      build: () => { const r = rx({ chase: 1.8, walls: 1, drive: 1.3, hunger: 0.8 }); return { brain: fromReflexes(LEG(), r), reflexes: r }; } },
    { name: 'Explorateur', sp: 0, note: 'Zigzague au rythme d\'une horloge interne et garde un fort élan : il couvre beaucoup de terrain.',
      build: () => { const r = rx({ chase: 0.8, walls: 1, drive: 1.4, wander: 1.2 }); return { brain: fromReflexes(LEG(), r), reflexes: r }; } },
    { name: 'Minimaliste', sp: 0, note: 'Aucune couche cachée : 4 capteurs relient directement les 2 sorties. Peu de poids, facile à comprendre.', build: () => {
      const shape = { inputs: ['tgtDir', 'tgtNear', 'wallDir', 'bias'], layers: [], acts: ['tanh'], outputs: ['turn', 'move'], bias: false, rec: false };
      const sh = S.normShape(shape), net = S.compile(sh), w = new Float32Array(net.nw);
      S.applyLinks(sh, w, [['i:tgtDir', 'o:turn', 2.2], ['i:wallDir', 'o:turn', -1.4], ['i:tgtNear', 'o:move', 1.2], ['i:bias', 'o:move', 0.8]], 1);
      return { brain: { shape: net.shape, w, body: null }, reflexes: null }; } },
    { name: 'Profond', sp: 0, note: 'Deux couches cachées (16 ReLU, 8 tanh) aux poids faibles tirés au hasard. À faire apprendre dans l\'onglet Entraîner.', build: () => {
      const shape = { inputs: LEG().inputs, layers: [16, 8], acts: ['relu', 'tanh', 'tanh'], outputs: LEG().outputs, bias: true, rec: false };
      return { brain: S.makeBrain(shape, 0.3), reflexes: null }; } },
    { name: 'Communicant', sp: 0, note: 'Émet un signal quand un danger approche et réagit au signal de ses congénères. Sociable.', build: () => {
      const shape = { inputs: LEG().inputs.concat(['allySignal']), layers: [14], acts: ['tanh', 'tanh'], outputs: LEG().outputs.concat(['signal']), bias: false, rec: false };
      const r = rx({ chase: 1, flee: 1, walls: 1, drive: 1, social: 0.8 });
      return { brain: fromReflexes(shape, r, [['h0:5', 'o:signal', 1.5, false], ['i:allySignal', 'h0:5', 1.2, false]]), reflexes: r }; } },
    { name: 'Mémoire longue', sp: 0, note: 'Huit mémoires (A à H) et des neurones cachés qui se rebouclent : il garde une trace de ce qu\'il a vu.', build: () => {
      const shape = { inputs: LEG().inputs.concat(['memE', 'memF', 'memG', 'memH']), layers: [16], acts: ['tanh', 'tanh'],
        outputs: LEG().outputs.concat(['memE', 'memF', 'memG', 'memH']), bias: false, rec: true };
      const r = rx({ chase: 1, flee: 1, walls: 1, drive: 1, wander: 0.5 });
      return { brain: fromReflexes(shape, r, [['i:memE', 'h0:14', 1, false], ['h0:14', 'o:memE', 1, false], ['r', 'h0:14', 0.8, false],
        ['i:energy', 'h0:15', 1.5, false], ['h0:15', 'o:memF', 1, false]]), reflexes: r }; } },
    { name: 'Prudent à vision étroite', sp: 0, note: 'Corps : champ de vision de 120 degrés mais portée de 220 px. Voit loin devant, rien sur les côtés.',
      build: () => { const r = rx({ chase: 1.2, flee: 1.8, walls: 1.4, drive: 0.6 }); return { brain: fromReflexes(LEG(), r, null, { fov: 120, vision: 220 }), reflexes: r }; } },
    { name: 'Charognard économe', sp: 2, note: 'Pour un charognard : va vers les carcasses, ralentit quand il est rassasié, fuit le danger.',
      build: () => { const r = rx({ chase: 1, flee: 1, walls: 1, drive: 0.6, thrift: 1.2, hunger: 0.6 }); return { brain: fromReflexes(LEG(), r), reflexes: r }; } },
  ];

  /* ================================================================
     BIBLIOTHÈQUE (#labLib)
     ================================================================ */
  const LIB = { q: '', sp: 'all', fav: false, tag: '', sort: 'recent', sigma: 0.5 };
  const R = {};   // références DOM

  function newFrom(brain, meta, msg) {
    const was = LS.dirty;
    LS.newDraft(brain, meta);
    LS.showTab('design');
    toast(msg + (was ? ' Le brouillon précédent revient avec Ctrl+Z.' : ''));
  }
  function buildLib() {
    const host = $('labLib'); if (!host) return;
    host.textContent = '';
    R.menu = el('details', { class: 'ld-newmenu' }, el('summary', { text: 'Nouveau cerveau' }));
    const close = () => { R.menu.open = false; };
    const item = (title, sub, fn) => el('button', { class: 'ld-menuitem', type: 'button', onclick: () => { fn(); close(); } },
      el('b', { text: title }), sub ? el('small', { text: sub }) : null);
    const sig = el('output', { text: fmt(LIB.sigma) });
    const sigIn = el('input', { type: 'range', min: 0.05, max: 1.5, step: 0.05, value: LIB.sigma, 'aria-label': 'Écart des poids au hasard',
      oninput: () => { LIB.sigma = +sigIn.value; sig.textContent = fmt(LIB.sigma); } });
    add(R.menu, el('div', { class: 'ld-menubody' },
      item('Réflexes de départ', 'Forme d\'origine, réflexes des fondateurs.', () => {
        const r = rx({ chase: 1, flee: 1, walls: 1, drive: 1 });
        newFrom(fromReflexes(LEG(), r), { name: 'Réflexes de départ', origin: 'reflexes', reflexes: r, sp: 0 }, 'Nouveau cerveau : réflexes de départ.'); }),
      item('Cerveau vide', 'Tous les poids à zéro, forme d\'origine.', () =>
        newFrom(S.makeBrain(LEG()), { name: 'Cerveau vide', origin: 'blank', reflexes: null, sp: 0 }, 'Nouveau cerveau vide.')),
      el('div', { class: 'ld-menurand' },
        el('label', { class: 'sl' }, el('span', { text: 'Écart des poids au hasard' }), sig, sigIn),
        el('button', { type: 'button', text: 'Tirer un cerveau au hasard', onclick: () => {
          newFrom(S.makeBrain(LEG(), LIB.sigma), { name: 'Cerveau au hasard', origin: 'random', reflexes: null, sp: 0 }, 'Nouveau cerveau tiré au hasard.'); close(); } })),
      item('Copier la créature observée', 'Reprend le cerveau et le corps de la créature suivie dans la Culture.', () => {
        const c = LS.getSelected();
        if (LS.draftFromCreature(c)) { LS.showTab('design'); toast('Cerveau de ' + c.name + ' copié dans le brouillon.'); } }),
      el('h4', { class: 'ld-menuh', text: 'Modèles prêts' }),
      MODELS.map(m => item(m.name, m.note, () => {
        const b = m.build();
        newFrom(b.brain, { name: m.name, notes: m.note, sp: m.sp, origin: b.reflexes ? 'reflexes' : 'weights', reflexes: b.reflexes }, 'Modèle « ' + m.name + ' » ouvert.'); }))));

    const file = el('input', { type: 'file', accept: '.json,application/json', multiple: 'multiple', hidden: 'hidden', 'aria-label': 'Importer des fichiers de cerveaux',
      onchange: async () => {
        for (const f of [...file.files]) {
          try {
            const r = await LS.importFile(f);
            toast('Importé : ' + plural(r.brains, 'cerveau', 'cerveaux') + ', ' + plural(r.scenarios, 'scénario', 'scénarios') + ', ' + plural(r.reflexes, 'réflexe', 'réflexes') + '.');
          } catch (e) { toast(f.name + ' : ' + e.message, 'err', 6000); }
        }
        file.value = '';
      } });
    R.q = el('input', { type: 'search', placeholder: 'Chercher un nom, une note, une étiquette', 'aria-label': 'Chercher dans la bibliothèque',
      oninput: () => { LIB.q = R.q.value; renderCards(); } });
    R.spSel = el('select', { 'aria-label': 'Espèce conseillée', onchange: () => { LIB.sp = R.spSel.value; renderCards(); } },
      el('option', { value: 'all', text: 'Toutes les espèces' }), SPC.map((s, i) => el('option', { value: String(i), text: s.plural })));
    R.tagSel = el('select', { 'aria-label': 'Étiquette', onchange: () => { LIB.tag = R.tagSel.value; renderCards(); } });
    R.sortSel = el('select', { 'aria-label': 'Tri', onchange: () => { LIB.sort = R.sortSel.value; renderCards(); } },
      el('option', { value: 'recent', text: 'Plus récents' }), el('option', { value: 'name', text: 'Par nom' }), el('option', { value: 'score', text: 'Meilleur score de banc' }));
    R.favChk = el('input', { type: 'checkbox', onchange: () => { LIB.fav = R.favChk.checked; renderCards(); } });
    R.count = el('p', { class: 'note ld-count' });
    R.cards = el('ul', { class: 'ld-cards', 'aria-label': 'Cerveaux enregistrés' });
    R.vers = el('section', { class: 'ld-vers', 'aria-label': 'Versions du cerveau ouvert' });
    add(host, el('h2', { class: 'ld-h', text: 'Bibliothèque' }), R.menu,
      el('div', { class: 'row tight ld-libbtns' }, el('button', { type: 'button', text: 'Importer des fichiers', onclick: () => file.click() }), file,
        el('button', { type: 'button', text: 'Tout exporter', onclick: () => LS.exportAll() })),
      el('div', { class: 'ld-filters' }, R.q, R.spSel, R.tagSel, R.sortSel,
        el('label', { class: 'chk' }, R.favChk, 'Favoris seulement')),
      R.count, R.cards, R.vers);
    R.cards.addEventListener('click', onCardClick);
  }
  function renderCards() {
    if (!R.cards) return;
    const all = LS.list(), tags = [...new Set(all.flatMap(b => b.tags))].sort((a, b) => a.localeCompare(b, 'fr'));
    if (LIB.tag && !tags.includes(LIB.tag)) LIB.tag = '';
    R.tagSel.textContent = '';
    add(R.tagSel, el('option', { value: '', text: 'Toutes les étiquettes' }), tags.map(t => el('option', { value: t, text: t })));
    R.tagSel.value = LIB.tag;
    const q = LIB.q.trim().toLowerCase();
    let list = all.filter(b => {
      if (LIB.fav && !b.fav) return false;
      if (LIB.sp !== 'all' && b.sp >= 0 && b.sp !== +LIB.sp) return false;
      if (LIB.tag && !b.tags.includes(LIB.tag)) return false;
      if (q && !(b.name + ' ' + b.notes + ' ' + b.tags.join(' ')).toLowerCase().includes(q)) return false;
      return true;
    });
    const sc = b => b.bench && Number.isFinite(+b.bench.mean) ? +b.bench.mean : -Infinity;
    if (LIB.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    else if (LIB.sort === 'score') list.sort((a, b) => sc(b) - sc(a) || b.at - a.at);
    else list.sort((a, b) => b.at - a.at);
    R.count.textContent = all.length ? (list.length === all.length ? plural(all.length, 'cerveau', 'cerveaux') + ' dans la bibliothèque.' : list.length + ' sur ' + all.length + ' cerveaux affichés.')
      : 'La bibliothèque est vide. Crée un cerveau avec « Nouveau cerveau », puis enregistre-le.';
    const open = LS.draft.id, picked = LS.picked();
    R.cards.textContent = '';
    for (const b of list) {
      const col = b.color || spColor(b.sp);
      const li = el('li', { class: 'ld-card' + (b.id === open ? ' is-open' : '') + (b.id === picked ? ' is-picked' : ''), 'data-id': b.id, style: '--c:' + col });
      const sp = Math.max(b.sp, 0);
      add(li, 
        el('div', { class: 'ld-card-top' },
          el('span', { class: 'dot ' + spDot[sp < 0 ? 0 : sp], style: '--c:' + col, title: b.sp < 0 ? 'Toutes les espèces' : SPC[b.sp].name }),
          el('button', { type: 'button', class: 'link ld-card-name', 'data-act': 'open', text: b.name, title: 'Ouvrir dans le brouillon' }),
          el('button', { type: 'button', class: 'ld-star', 'data-act': 'fav', 'aria-pressed': String(!!b.fav), 'aria-label': 'Favori', title: b.fav ? 'Retirer des favoris' : 'Mettre en favori', text: b.fav ? '★' : '☆' })),
        el('div', { class: 'ld-card-meta' },
          el('span', { text: LS.ORIGINS[b.origin] || b.origin }), el('span', { class: 'ld-shape', text: shortShape(b.shape) }), el('span', { text: dateFr(b.at) }),
          b.bench && Number.isFinite(+b.bench.mean) ? el('span', { class: 'ld-bench', title: 'Dernier banc d\'essai' + (b.bench.name ? ' : ' + b.bench.name : ''), text: 'banc ' + fmt(+b.bench.mean, 1) }) : null),
        b.tags.length ? el('div', { class: 'ld-tags' }, b.tags.map(t => el('span', { class: 'ld-tag', text: t }))) : null,
        b.id === open ? el('p', { class: 'ld-flag', text: 'Ouvert dans le brouillon' }) : null,
        b.id === picked ? el('p', { class: 'ld-flag ld-flag-pick', text: 'Choisi pour déposer des créatures' }) : null,
        el('div', { class: 'ld-card-act' },
          el('button', { type: 'button', 'data-act': 'open', text: 'Ouvrir' }),
          el('button', { type: 'button', 'data-act': 'dup', text: 'Dupliquer' }),
          el('button', { type: 'button', 'data-act': 'drop', text: 'Déposer dans le monde' }),
          el('button', { type: 'button', 'data-act': 'exp', text: 'Exporter' }),
          el('button', { type: 'button', class: 'danger', 'data-act': 'del', text: 'Supprimer' })));
      add(R.cards, li);
    }
    R.cards.querySelectorAll('[data-act="del"]').forEach(btn => {
      const id = btn.closest('li').dataset.id;
      armButton(btn, 'Supprimer', () => { LS.remove(id); });
      btn.dataset.armed = '1';
    });
    renderVersions();
  }
  function onCardClick(e) {
    const btn = e.target.closest('[data-act]'); if (!btn || btn.dataset.act === 'del') return;
    const li = btn.closest('li'), id = li && li.dataset.id, b = id && LS.get(id); if (!b) return;
    const act = btn.dataset.act;
    if (act === 'open') {
      const was = LS.dirty && LS.draft.id !== id;
      if (LS.openInDraft(id)) { LS.showTab('design'); toast('« ' + b.name + ' » ouvert.' + (was ? ' Le brouillon précédent revient avec Ctrl+Z.' : '')); }
    } else if (act === 'fav') LS.save(Object.assign({}, b, { fav: !b.fav }));
    else if (act === 'dup') { const c = LS.duplicate(id); if (c) toast('« ' + c.name + ' » créé.'); }
    else if (act === 'drop') LS.useForDrop(b.sp < 0 ? 0 : b.sp, id);
    else if (act === 'exp') LS.exportBrains([id]);
  }
  function renderVersions() {
    const box = R.vers; if (!box) return;
    box.textContent = '';
    const b = LS.draft.id ? LS.get(LS.draft.id) : null;
    add(box, el('h3', { class: 'ld-h2', text: 'Versions' }));
    if (!b) { add(box, el('p', { class: 'note', text: 'Ouvre une fiche pour voir ses anciennes versions. Chaque enregistrement qui change les poids, la forme ou le corps garde l\'ancienne version.' })); return; }
    add(box, el('p', { class: 'note', text: 'Fiche « ' + b.name + ' ».' }));
    if (!b.versions.length) { add(box, el('p', { class: 'note', text: 'Aucune ancienne version pour l\'instant.' })); return; }
    const ul = el('ul', { class: 'ld-verlist' });
    b.versions.forEach((v, k) => add(ul, el('li', {},
      el('span', { class: 'ld-vdate', text: dateFr(v.at) }), el('span', { class: 'ld-vlab', text: v.label || 'ancienne version' }), el('span', { class: 'ld-shape', text: shortShape(v.shape) }),
      el('button', { type: 'button', text: 'Revenir à cette version', onclick: () => {
        if (LS.restoreVersion(b.id, k)) { LS.openInDraft(b.id); toast('Version du ' + dateFr(v.at) + ' rétablie. L\'état d\'avant est gardé dans les versions.'); } } }))));
    add(box, ul);
  }

  /* ================================================================
     BANDEAU DU CERVEAU EN COURS (#labDraft)
     ================================================================ */
  const B = {};
  function buildBanner() {
    const host = $('labDraft'); if (!host) return;
    host.textContent = '';
    B.name = el('input', { type: 'text', maxlength: 40, placeholder: 'Nom du cerveau', 'aria-label': 'Nom du cerveau', class: 'ld-name-in', autocomplete: 'off',
      oninput: () => LS.setMeta({ name: B.name.value }) });
    B.color = el('input', { type: 'color', 'aria-label': 'Couleur de la fiche', title: 'Couleur de la fiche', oninput: () => LS.setMeta({ color: B.color.value }) });
    B.spBtns = SPC.map((s, i) => el('button', { type: 'button', 'aria-pressed': 'false', title: 'Espèce conseillée : ' + s.name, onclick: () => LS.setMeta({ sp: i }) },
      el('span', { class: 'dot ' + spDot[i], style: '--c:' + s.color }), s.name));
    B.tags = el('input', { type: 'text', placeholder: 'Étiquettes, séparées par des virgules', 'aria-label': 'Étiquettes', autocomplete: 'off',
      oninput: () => LS.setMeta({ tags: B.tags.value.split(/[,;]/).map(t => t.trim().slice(0, 20)).filter(Boolean).slice(0, 8) }) });
    B.state = el('span', { class: 'ld-state' });
    B.sum = el('span', { class: 'ld-sum' });
    B.undo = el('button', { type: 'button', text: 'Annuler', title: 'Ctrl+Z', onclick: () => { if (LS.undo()) toast('Annulé.'); } });
    B.redo = el('button', { type: 'button', text: 'Rétablir', title: 'Ctrl+Y', onclick: () => { if (LS.redo()) toast('Rétabli.'); } });
    B.save = el('button', { type: 'button', class: 'primary', text: 'Enregistrer', title: 'Ctrl+S', onclick: () => { const r = LS.commitDraft(false); if (r) toast('Cerveau « ' + r.name + ' » enregistré.'); } });
    B.saveNew = el('button', { type: 'button', text: 'Enregistrer comme nouveau', onclick: () => { const r = LS.commitDraft(true); if (r) toast('Nouvelle fiche « ' + r.name + ' » créée.'); } });
    B.drop = el('button', { type: 'button', text: 'Déposer dans le monde', onclick: () => {
      let id = LS.draft.id;
      if (!id || LS.dirty) { const r = LS.commitDraft(false); if (!r) return; id = r.id; }
      LS.useForDrop(LS.draft.sp, id);
    } });
    // bandeau repliable : replié, il ne garde qu'une ligne (nom, espèce, état, annuler, rétablir, enregistrer)
    let folded = false; try { folded = localStorage.getItem('petri.lab.bannerFolded') === '1'; } catch (_) {}
    B.fold = el('button', { type: 'button', class: 'ld-fold', onclick: () => {
      folded = !folded; try { localStorage.setItem('petri.lab.bannerFolded', folded ? '1' : '0'); } catch (_) {}
      setFold();
    } });
    const setFold = () => {
      B.box.classList.toggle('is-folded', folded);
      B.fold.textContent = folded ? 'Tout afficher' : 'Replier';
      B.fold.title = folded ? 'Afficher la couleur, les étiquettes et les autres boutons' : 'Replier le bandeau sur une ligne pour laisser plus de place';
      B.fold.setAttribute('aria-expanded', String(!folded));
      window.dispatchEvent(new Event('resize'));
    };
    add(host, B.box = el('div', { class: 'ld-banner' },
      el('div', { class: 'ld-b1' }, B.name, B.color,
        el('button', { type: 'button', class: 'link', text: 'couleur de l\'espèce', onclick: () => LS.setMeta({ color: '' }) }),
        el('div', { class: 'seg', role: 'group', 'aria-label': 'Espèce conseillée' }, B.spBtns), B.state),
      el('div', { class: 'ld-b2' }, B.tags, B.sum),
      el('div', { class: 'ld-b3' }, B.undo, B.redo, B.save, B.saveNew, B.drop,
        el('span', { class: 'ld-keys' }, el('kbd', { text: 'Ctrl+Z' }), ' annule, ', el('kbd', { text: 'Ctrl+Y' }), ' rétablit, ', el('kbd', { text: 'Ctrl+S' }), ' enregistre.')), B.fold));
    setFold();
  }
  function updateBanner() {
    if (!B.name) return;
    const d = LS.draft;
    setVal(B.name, d.name); setVal(B.color, /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : spColor(d.sp)); setVal(B.tags, (d.tags || []).join(', '));
    B.spBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(d.sp === i)));
    const mod = LS.dirty;
    B.state.className = 'ld-state ' + (mod ? 'mod' : d.id ? 'ok' : 'new');
    B.state.textContent = mod ? 'modifié' : d.id ? 'enregistré' : 'pas encore enregistré';
    B.sum.textContent = shapeText(d.brain.shape);
    B.undo.disabled = !LS.canUndo(); B.redo.disabled = !LS.canRedo();
  }

  /* ================================================================
     ONGLET CONCEVOIR (#lw-design)
     ================================================================ */
  const UI = {
    sub: 'shape', sel: null, lk: null, minW: 0.02, labels: true,
    vals: {}, keep: false, state: null, stateKey: '', lay: null, play: false,
    pend: null, rv: {}, rmode: 'recalc', rlive: false, scope: 'all', clip: null,
    rf: null, layout: null, lastShape: '', stale: new Set(), needFull: true, open: {},
    tool: { rand: 0.5, noise: 0.1, mul: 0.5, prune: 0.1, clamp: 2 },
  };
  const live = {};
  const reg = (k, fn) => { (live[k] = live[k] || []).push(fn); };
  const runLive = k => { for (const f of live[k] || []) f(); };
  const D = { panels: {} };
  const SUBS = [['shape', 'Forme'], ['weights', 'Poids'], ['rfx', 'Réflexes'], ['body', 'Corps'], ['test', 'Essai à la main'], ['stats', 'Statistiques et notes']];
  const BUILD = {}, LIGHT = {};

  function det(key, title, ...kids) {
    const d = el('details', { class: 'group' }, el('summary', { text: title }), el('div', { class: 'group-body' }, kids));
    d.open = key in UI.open ? UI.open[key] : true;
    d.addEventListener('toggle', () => { UI.open[key] = d.open; });
    return d;
  }
  // garde la position de défilement de l'onglet et du panneau ouvert pendant un redessin
  function keepScroll(fn) {
    const ws = [$('lw-design'), D.panels[UI.sub]].filter(Boolean), t = ws.map(w => w.scrollTop);
    fn(); ws.forEach((w, i) => { w.scrollTop = t[i]; });
  }

  /* ---------- squelette ---------- */
  function buildDesign() {
    const host = $('lw-design'); if (!host) return;
    host.textContent = '';
    D.cv = el('canvas', { class: 'ld-cv', tabindex: '0', 'aria-label': 'Schéma du réseau : les neurones par couches, reliés par des poids verts (positifs) ou fuchsia (négatifs). Clique un neurone ou un lien pour le choisir.' });
    D.tip = el('div', { class: 'ld-tip', role: 'status', hidden: 'hidden' });
    D.cvWrap = el('div', { class: 'ld-cvwrap' }, D.cv, D.tip);
    D.selbar = el('div', { class: 'ld-selbar', 'aria-live': 'polite' });
    const thr = el('output', { text: fmt(UI.minW) });
    const thrIn = el('input', { type: 'range', min: 0, max: 1, step: 0.01, value: UI.minW, 'aria-label': 'Seuil des liens affichés',
      oninput: () => { UI.minW = +thrIn.value; thr.textContent = fmt(UI.minW); paintSchema(); } });
    const lab = el('input', { type: 'checkbox', checked: UI.labels, onchange: () => { UI.labels = lab.checked; paintSchema(); } });
    D.schema = el('section', { class: 'ld-schema', 'aria-label': 'Schéma' },
      el('h3', { class: 'ld-h2', text: 'Schéma' }),
      el('div', { class: 'ld-schopts' },
        el('label', { class: 'chk' }, lab, 'Montrer les noms'),
        el('label', { class: 'sl' }, el('span', { text: 'Cacher les liens plus faibles que' }), thr, thrIn)),
      D.cvWrap,
      el('div', { class: 'ld-legend' }, el('span', { class: 'ld-pos', text: 'poids positif' }), el('span', { class: 'ld-neg', text: 'poids négatif' }),
        el('span', { text: 'Les neurones s\'allument d\'après l\'essai à la main.' })),
      D.selbar);
    D.nav = el('div', { class: 'seg ld-nav', role: 'group', 'aria-label': 'Sections de l\'éditeur' },
      SUBS.map(([k, t]) => el('button', { type: 'button', 'data-sub': k, 'aria-pressed': String(UI.sub === k), text: t, onclick: () => showSub(k) })));
    const side = el('div', { class: 'ld-side' }, D.nav);
    for (const [k] of SUBS) { const p = el('section', { class: 'ld-panel', 'data-panel': k, hidden: UI.sub === k ? null : 'hidden' }); D.panels[k] = p; add(side, p); }
    add(host, el('div', { class: 'ld-design' }, D.schema, side));

    // interactions du schéma
    D.cv.addEventListener('click', e => { const h = hitSchema(e); setSel(h && h.kind !== 'none' ? h : null); });
    D.cv.addEventListener('mousemove', e => {
      const h = hitSchema(e);
      D.cv.style.cursor = h ? 'pointer' : 'default';
      if (!h) { D.tip.hidden = true; return; }
      const r = D.cvWrap.getBoundingClientRect();
      D.tip.textContent = h.tip; D.tip.hidden = false;
      D.tip.style.left = clamp(e.clientX - r.left + 12, 0, Math.max(0, r.width - 180)) + 'px'; D.tip.style.top = (e.clientY - r.top + D.cvWrap.scrollTop + 14) + 'px';
    });
    D.cv.addEventListener('mouseleave', () => { D.tip.hidden = true; });
    D.cv.addEventListener('keydown', e => {
      if (e.key === 'Escape') setSel(null);
    });
    let lastW = 0, lastH = 0;
    if (window.ResizeObserver) new ResizeObserver(() => {
      const w = D.cvWrap.clientWidth, h = D.cvWrap.clientHeight;
      if (w !== lastW || h !== lastH) { lastW = w; lastH = h; if (active()) paintSchema(); }
    }).observe(D.cvWrap);
  }

  function showSub(k) {
    UI.sub = k;
    D.nav.querySelectorAll('[data-sub]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sub === k)));
    for (const [n] of SUBS) D.panels[n].hidden = n !== k;
    if (active()) renderSub();
  }
  function renderSub() {
    const k = UI.sub;
    if (UI.stale.has(k)) { UI.stale.delete(k); keepScroll(() => BUILD[k]()); }
    else if (LIGHT[k]) LIGHT[k]();
  }

  /* ---------- rafraîchissements ---------- */
  function validSel() {
    const s = UI.sel; if (!s) return;
    const net = S.compile(shp()), ok = p => p && p.layer >= 0 && p.layer < net.sizes.length && p.idx >= 0 && p.idx < net.sizes[p.layer];
    if (s.kind === 'node' ? !ok(s) : !(ok(s.a) && ok(s.b) && s.b.layer === s.a.layer + 1)) UI.sel = null;
  }
  function fullRefresh() {
    UI.needFull = false;
    UI.stale = new Set(SUBS.map(s => s[0]));
    validSel(); UI.lastShape = S.shapeKey(shp());
    compute(); paintSchema(); renderSelBar(); renderSub();
  }
  function lightRefresh() {
    compute(); paintSchema(); runLive('bar'); renderSub();
  }
  let queued = false;
  function refresh(full) {
    if (full) UI.needFull = true;
    if (!active()) return;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (!active()) return; if (UI.needFull) fullRefresh(); else lightRefresh(); });
  }
  function onDraft(e) {
    const reason = (e && e.reason) || '';
    updateBanner();
    if (reason === 'saved' || reason === 'detach') { renderCards(); return; }
    if (reason === 'open' || reason === 'new') renderCards();
    if (reason === 'meta') {
      if (D.notes) setVal(D.notes, LS.draft.notes || '');
      if (UI.sub === 'body' && active()) paintPreview();
      return;
    }
    const key = S.shapeKey(shp());
    const structural = key !== UI.lastShape || reason === 'open' || reason === 'new';
    if (structural) { UI.sel = null; UI.lk = null; UI.pend = null; UI.state = null; syncRv(); }
    else if (reason === 'undo' || reason === 'redo') { syncRv(); runLive('rfx'); }
    if (D.notes) setVal(D.notes, LS.draft.notes || '');
    refresh(structural);
  }

  /* ---------- essai à la main : calcul ---------- */
  const TYPICAL = { tgtDir: 0.4, tgtNear: 0.7, tgtAhead: 0.9, bias: 1, energy: 0.5, plantNear: 0.6, plantDir: 0.4, foodCount: 0.3, posX: 0.2, season: 0.5 };
  const valOf = k => (k in UI.vals ? UI.vals[k] : (k === 'bias' ? 1 : 0));
  function compute() {
    const d = LS.draft.brain, sh = d.shape, key = S.shapeKey(sh), ins = sh.inputs.map(valOf);
    if (UI.keep) {
      if (UI.stateKey !== key) { UI.state = null; UI.stateKey = key; }
      UI.state = S.evalBrain(d, ins, UI.state); UI.lay = UI.state;
    } else { UI.lay = S.evalBrain(d, ins, null); UI.state = null; }
  }
  function afterTest() { compute(); paintSchema(); runLive('test'); runLive('bar'); }
  function stepOnce() {   // un pas de plus : les mémoires reviennent en entrée
    const sh = shp();
    if (UI.keep && UI.state) {
      const out = UI.state[UI.state.length - 1];
      for (const k of sh.inputs) {
        const m = /^mem([A-H])$/.exec(k);
        if (m) { const o = sh.outputs.indexOf(k); if (o >= 0) UI.vals[k] = clamp(out[o], -1, 1); }
        else if (k === 'turnPrev') { const o = sh.outputs.indexOf('turn'); if (o >= 0) UI.vals[k] = clamp(out[o], -1, 1); }
      }
    }
    afterTest();
  }
  function playLoop(ts) {
    if (!UI.play) return;
    requestAnimationFrame(playLoop);
    if (!active() || UI.sub !== 'test') return;
    if (ts - (playLoop.last || 0) < 160) return;
    playLoop.last = ts; stepOnce();
  }

  /* ---------- schéma ---------- */
  function paintSchema() {
    const cv = D.cv; if (!cv) return;
    const d = LS.draft.brain, net = S.compile(d.shape), nmax = Math.max(...net.sizes);
    let hgt = clamp(nmax * 17 + 34, 300, 900);
    // tableau de bord : le schéma remplit au moins la hauteur de sa zone (qui défile si le réseau est plus haut)
    if (getComputedStyle(D.cvWrap).overflowY === 'auto') hgt = Math.max(hgt, D.cvWrap.clientHeight - 2);
    if (cv._hh !== hgt) { cv.style.height = hgt + 'px'; cv._hh = hgt; }
    const o = { labels: UI.labels, minW: UI.minW, radius: nmax > 30 ? 4.5 : 5.5, selected: [], link: null }, s = UI.sel;
    if (s && s.kind === 'node') o.selected = [{ layer: s.layer, idx: s.idx }];
    else if (s && s.kind === 'link') { o.selected = [s.a, s.b]; o.link = { a: s.a, b: s.b }; }
    UI.layout = P.drawNet(cv, net, d.w, UI.lay, o);
  }
  function hitSchema(e) {
    const L = UI.layout; if (!L) return null;
    const rc = D.cv.getBoundingClientRect(), x = e.clientX - rc.left, y = e.clientY - rc.top;
    const d = LS.draft.brain, sh = d.shape, net = S.compile(sh), sizes = net.sizes;
    let best = null, bd = 1e9;
    for (let l = 0; l < sizes.length; l++) {
      if (Math.abs(x - L.xs[l]) > L.r + 8) continue;
      for (let i = 0; i < sizes[l]; i++) {
        const dd = Math.hypot(x - L.xs[l], y - L.ys[l][i]);
        if (dd <= L.r + 4 && dd < bd) { bd = dd; best = { kind: 'node', layer: l, idx: i }; }
      }
    }
    if (best) {
      const act = UI.lay && UI.lay[best.layer] ? UI.lay[best.layer][best.idx] : 0;
      best.tip = S.nodeLabel(sh, best) + ' (valeur ' + fmt(act) + ')'; return best;
    }
    bd = 6;
    for (let l = 0; l < net.nL; l++) {
      const x1 = L.xs[l], x2 = L.xs[l + 1];
      if (x < x1 - 2 || x > x2 + 2 || x2 === x1) continue;
      const t = (x - x1) / (x2 - x1);
      for (let j = 0; j < sizes[l + 1]; j++) for (let i = 0; i < sizes[l]; i++) {
        const w = d.w[net.wOff[l] + j * sizes[l] + i];
        if (Math.abs(w) < UI.minW) continue;
        const ya = L.ys[l][i], yb = L.ys[l + 1][j], yy = ya + (yb - ya) * t;
        const perp = Math.abs(y - yy) * (x2 - x1) / Math.hypot(x2 - x1, yb - ya);
        if (perp < bd) { bd = perp; best = { kind: 'link', a: { layer: l, idx: i }, b: { layer: l + 1, idx: j }, w }; }
      }
    }
    if (best) best.tip = S.nodeLabel(sh, best.a) + ' → ' + S.nodeLabel(sh, best.b) + ' : ' + fmt(best.w);
    return best;
  }
  function setSel(s) {
    UI.sel = s;
    if (s && s.kind === 'link') UI.lk = { a: Object.assign({}, s.a), b: Object.assign({}, s.b) };
    if (s) { delete s.tip; delete s.w; }
    paintSchema(); renderSelBar();
    if (!UI.stale.has('weights')) { renderSelEditors(); paintMats(); }
  }
  const linkIdx = (net, a, b) => net.wOff[a.layer] + b.idx * net.sizes[a.layer] + a.idx;

  /* Un poids : étiquette, curseur, champ numérique. */
  function wRow(idx, label, onPick, key) {
    const w0 = () => LS.draft.brain.w[idx];
    const rng = el('input', { type: 'range', min: -4, max: 4, step: 0.01, value: w0(), 'aria-label': label, oninput: () => LS.setWeight(idx, +rng.value, 'poids') });
    const num = el('input', { type: 'number', class: 'ld-num', min: -4, max: 4, step: 0.01, value: r2(w0()), 'aria-label': label + ' (valeur)',
      onchange: () => LS.setWeight(idx, clamp(+num.value || 0, -4, 4), 'poids') });
    reg(key || 'sel', () => { const v = w0(); if (document.activeElement !== rng) rng.value = v; if (document.activeElement !== num) num.value = r2(v); });
    const lab = onPick ? el('button', { type: 'button', class: 'link', text: label, onclick: onPick }) : el('span', { text: label });
    return el('div', { class: 'ld-wrow' }, lab, rng, num);
  }
  function renderSelBar() {
    const box = D.selbar; if (!box) return;
    box.textContent = ''; live.bar = [];
    const s = UI.sel, sh = shp(), net = S.compile(sh);
    if (!s) { add(box, el('span', { class: 'ld-dim', text: 'Clique un neurone ou un lien du schéma pour le choisir.' })); return; }
    if (s.kind === 'node') {
      add(box, el('div', { class: 'ld-selhead' }, el('b', { text: 'Neurone : ' + S.nodeLabel(sh, s) }),
        el('button', { type: 'button', text: 'Régler ses poids', onclick: () => showSub('weights') }),
        el('button', { type: 'button', class: 'link', text: 'Choisir autre chose', onclick: () => setSel(null) })));
    } else {
      add(box, el('div', { class: 'ld-selhead' }, el('b', { text: S.nodeLabel(sh, s.a) + ' → ' + S.nodeLabel(sh, s.b) }),
        el('button', { type: 'button', text: 'Couper ce lien', onclick: () => LS.setWeight(linkIdx(net, s.a, s.b), 0, 'lien') }),
        el('button', { type: 'button', class: 'link', text: 'Choisir autre chose', onclick: () => setSel(null) })),
        wRow(linkIdx(net, s.a, s.b), 'Poids', null, 'bar'));
    }
  }

  /* ================================================================
     FORME
     ================================================================ */
  BUILD.shape = function () {
    const box = D.panels.shape; box.textContent = ''; live.shape = [];
    if (!UI.pend) UI.pend = clone(shp());
    const p = UI.pend, groups = {};
    for (const s of S.SENSORS) (groups[s.group] = groups[s.group] || []).push(s);
    const rebuild = () => keepScroll(() => BUILD.shape());

    const sensCount = el('span', { class: 'ld-n', text: String(p.inputs.length) });
    const gEl = el('div', { class: 'ld-groups' });
    for (const g of Object.keys(groups)) {
      const f = el('fieldset', { class: 'ld-fs' }, el('legend', { text: g }));
      for (const s of groups[g]) {
        add(f, el('label', { class: 'ld-opt', title: s.hint },
          el('input', { type: 'checkbox', checked: p.inputs.includes(s.key), onchange: ev => {
            if (ev.target.checked) { if (!p.inputs.includes(s.key)) p.inputs.push(s.key); }
            else if (p.inputs.length <= 1) { ev.target.checked = true; toast('Garde au moins un capteur.', 'warn'); return; }
            else p.inputs = p.inputs.filter(k => k !== s.key);
            sensCount.textContent = String(p.inputs.length); updateCounts();
          } }), el('span', {}, el('b', { text: s.label }), el('small', { text: s.hint }))));
      }
      add(gEl, f);
    }
    const sensBox = det('f-sens', 'Capteurs d\'entrée',
      el('p', { class: 'note' }, 'Choisis ce que le cerveau perçoit. ', sensCount, ' capteurs sur ' + S.SENSORS.length + '. L\'ordre est gardé ; un capteur ajouté va à la fin.'),
      el('div', { class: 'row tight' }, el('button', { type: 'button', text: 'Trier selon le catalogue', onclick: () => {
        const order = S.SENSORS.map(s => s.key); p.inputs.sort((a, b) => order.indexOf(a) - order.indexOf(b)); updateCounts(); toast('Capteurs triés.'); } })),
      gEl);

    // couches cachées
    const lay = el('div', { class: 'ld-layers' });
    p.layers.forEach((n, i) => {
      const num = el('input', { type: 'number', class: 'ld-num', min: 1, max: S.MAX_N, step: 1, value: n, 'aria-label': 'Neurones de la couche cachée ' + (i + 1) });
      const rng = el('input', { type: 'range', min: 1, max: S.MAX_N, step: 1, value: n, 'aria-label': 'Curseur : neurones de la couche cachée ' + (i + 1) });
      const set = v => { v = clamp(Math.round(+v) || 1, 1, S.MAX_N); p.layers[i] = v; num.value = v; rng.value = v; updateCounts(); };
      num.addEventListener('change', () => set(num.value)); rng.addEventListener('input', () => set(rng.value));
      add(lay, el('div', { class: 'ld-layer' },
        el('b', { text: 'Couche cachée ' + (i + 1) }),
        el('div', { class: 'row tight' }, el('button', { type: 'button', text: '−', 'aria-label': 'Un neurone de moins', onclick: () => set(p.layers[i] - 1) }), num,
          el('button', { type: 'button', text: '+', 'aria-label': 'Un neurone de plus', onclick: () => set(p.layers[i] + 1) }), rng,
          el('span', { class: 'ld-dim', text: 'neurones' })),
        el('label', { class: 'row tight' }, 'Activation',
          el('select', { 'aria-label': 'Activation de la couche cachée ' + (i + 1), onchange: ev => { p.acts[i] = ev.target.value; updateCounts(); } },
            S.ACTS.map(a => el('option', { value: a.key, text: a.label, selected: p.acts[i] === a.key })))),
        el('button', { type: 'button', class: 'danger', text: 'Retirer cette couche', onclick: () => { p.layers.splice(i, 1); p.acts.splice(i, 1); if (!p.layers.length) p.rec = false; rebuild(); } })));
    });
    const outAct = el('select', { 'aria-label': 'Activation de la sortie', onchange: ev => { p.acts[p.acts.length - 1] = ev.target.value; updateCounts(); } },
      S.ACTS.map(a => el('option', { value: a.key, text: a.label, selected: p.acts[p.acts.length - 1] === a.key })));
    const layBox = det('f-lay', 'Couches cachées',
      el('p', { class: 'note', text: 'De 0 à ' + S.MAX_LAYERS + ' couches, de 1 à ' + S.MAX_N + ' neurones chacune. Sans couche cachée, les entrées touchent directement les sorties.' }),
      lay,
      el('div', { class: 'row' }, el('button', { type: 'button', text: 'Ajouter une couche cachée', disabled: p.layers.length >= S.MAX_LAYERS,
        onclick: () => { p.acts.splice(p.layers.length, 0, 'tanh'); p.layers.push(14); rebuild(); } })),
      el('label', { class: 'row tight ld-outact' }, 'Activation de la sortie', outAct));

    // sorties
    const outCount = el('span', { class: 'ld-n', text: String(p.outputs.length) });
    const oEl = el('div', { class: 'ld-groups' });
    const fo = el('fieldset', { class: 'ld-fs' }, el('legend', { text: 'Sorties' }));
    for (const o of S.OUTPUTS) {
      add(fo, el('label', { class: 'ld-opt', title: o.hint }, el('input', { type: 'checkbox', checked: p.outputs.includes(o.key), onchange: ev => {
        if (ev.target.checked) { if (!p.outputs.includes(o.key)) p.outputs.push(o.key); }
        else if (p.outputs.length <= 1) { ev.target.checked = true; toast('Garde au moins une sortie.', 'warn'); return; }
        else p.outputs = p.outputs.filter(k => k !== o.key);
        outCount.textContent = String(p.outputs.length); updateCounts();
      } }), el('span', {}, el('b', { text: o.label }), el('small', { text: o.hint }))));
    }
    add(oEl, fo);
    const outBox = det('f-out', 'Sorties',
      el('p', { class: 'note' }, 'Ce que le cerveau commande. ', outCount, ' sorties sur ' + S.OUTPUTS.length + '. Une sortie absente vaut 0.'), oEl);

    const optBox = det('f-opt', 'Biais et rebouclage',
      el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: p.bias, onchange: ev => { p.bias = ev.target.checked; updateCounts(); } }), 'Un biais par neurone (un poids qui s\'ajoute toujours)'),
      el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: p.rec, disabled: !p.layers.length, onchange: ev => { p.rec = ev.target.checked; updateCounts(); } }),
        'Rebouclage des neurones cachés (chacun reçoit sa propre valeur du pas précédent)'));

    D.fCounts = el('div', { class: 'ld-counts' });
    D.applyBtn = el('button', { type: 'button', class: 'primary', text: 'Appliquer la nouvelle forme', onclick: () => {
      const nb = S.reshapeBrain(LS.draft.brain, p);
      if (!nb) { toast('Cette forme est invalide : il faut au moins un capteur et une sortie.', 'err'); return; }
      LS.setBrain(nb, 'forme'); toast('Forme appliquée. Les poids qui se correspondent sont gardés, les autres sont à zéro. Ctrl+Z annule.');
    } });
    add(box, 
      el('div', { class: 'ld-applybar' }, D.applyBtn,
        el('button', { type: 'button', text: 'Défaire mes changements ici', onclick: () => { UI.pend = clone(shp()); rebuild(); } }),
        el('button', { type: 'button', text: 'Revenir à la forme d\'origine', title: '18 entrées, 14 neurones cachés, 6 sorties', onclick: () => {
          const nb = S.reshapeBrain(LS.draft.brain, S.LEGACY_SHAPE);
          if (nb) { LS.setBrain(nb, 'forme'); toast('Forme d\'origine rétablie (18 → 14 → 6). Les poids qui se correspondent sont gardés.'); } } })),
      D.fCounts, sensBox, layBox, outBox, optBox);
    updateCounts();
  };
  function updateCounts() {
    const box = D.fCounts; if (!box || !UI.pend) return;
    box.textContent = '';
    const ns = S.normShape(UI.pend), cur = shp();
    const same = ns && S.shapeKey(ns) === S.shapeKey(cur);
    D.applyBtn.disabled = !ns || !!same;
    if (!ns) { add(box, el('p', { class: 'ld-warn', text: 'Cette forme n\'est pas valide : il faut au moins un capteur et une sortie.' })); return; }
    add(box, el('dl', { class: 'facts ld-facts' },
      el('dt', { text: 'Poids actuels' }), el('dd', { text: String(S.weightCount(cur)) + ' (' + shortShape(cur) + ')' }),
      el('dt', { text: 'Poids après' }), el('dd', { text: String(S.weightCount(ns)) + ' (' + shortShape(ns) + ')' })),
      el('p', { class: 'note', text: same ? 'Rien ne change : c\'est la forme actuelle.' : 'Pour appliquer : les poids qui se correspondent sont gardés (capteurs et sorties par nom, neurones cachés par numéro), les autres partent à zéro.' }));
    const ul = el('ul', { class: 'ld-rstat' });
    for (const f of LS.listReflexes()) {
      const st = linkStatus(ns, f.links);
      add(ul, el('li', {}, el('span', { text: f.label }), el('span', { class: 'ld-chip ' + st.kind, text: chipText(st) })));
    }
    add(box, el('details', { class: 'ld-rdet' }, el('summary', { text: 'Réflexes possibles dans cette forme' }), ul));
  }

  /* ================================================================
     POIDS
     ================================================================ */
  function scopeIdx(net, scope) {
    const ids = [];
    if (scope === 'all') { for (let i = 0; i < net.nw; i++) ids.push(i); return ids; }
    const L = +scope, nI = net.sizes[L], nO = net.sizes[L + 1];
    for (let i = 0; i < nI * nO; i++) ids.push(net.wOff[L] + i);
    if (net.bOff[L] >= 0) for (let j = 0; j < nO; j++) ids.push(net.bOff[L] + j);
    if (net.rOff[L] >= 0) for (let j = 0; j < nO; j++) ids.push(net.rOff[L] + j);
    return ids;
  }
  function bulk(kind) {
    const d = LS.draft.brain, net = S.compile(d.shape), w = Float32Array.from(d.w);
    if (UI.scope !== 'all' && +UI.scope >= net.nL) UI.scope = 'all';
    const ids = scopeIdx(net, UI.scope), t = UI.tool;
    for (const i of ids) {
      const v = w[i];
      switch (kind) {
        case 'zero': w[i] = 0; break;
        case 'rand': w[i] = gauss() * t.rand; break;
        case 'noise': w[i] = v + gauss() * t.noise; break;
        case 'mul': w[i] = v * t.mul; break;
        case 'inv': w[i] = -v; break;
        case 'prune': if (Math.abs(v) < t.prune) w[i] = 0; break;
        case 'clamp': w[i] = clamp(v, -t.clamp, t.clamp); break;
      }
      w[i] = clamp(w[i], -4, 4);
    }
    const extra = LS.draft.origin === 'reflexes' ? { origin: 'weights' } : null;
    LS.setBrain({ shape: d.shape, w, body: d.body }, 'outil ' + kind, extra);
    toast(plural(ids.length, 'poids modifié', 'poids concernés') + '. Ctrl+Z annule.');
  }

  BUILD.weights = function () {
    const box = D.panels.weights; box.textContent = '';
    const net = S.compile(shp());
    D.wSel = el('div', { class: 'ld-wsel' });
    D.mats = [];
    const matBox = el('div', { class: 'ld-mats' });
    for (let L = 0; L < net.nL; L++) {
      const g = matGeo(L);
      const cv = el('canvas', { class: 'ld-matcv', tabindex: '0', style: 'width:' + g.w + 'px;height:' + g.h + 'px',
        'aria-label': 'Matrice des poids de la couche ' + (L + 1) + ' : ' + g.nI + ' entrées vers ' + g.nO + ' neurones. Clic pour choisir un lien, molette pour ajuster.' });
      const m = { L, cv, g };
      cv.addEventListener('click', ev => { const c = cellAt(m, ev); if (!c) return; selectCell(m, c); });
      cv.addEventListener('mousemove', ev => { const c = cellAt(m, ev); cv.title = c ? cellText(m, c) : ''; cv.style.cursor = c ? 'pointer' : 'default'; });
      cv.addEventListener('wheel', ev => {
        const c = cellAt(m, ev); if (!c) return;
        ev.preventDefault();
        const idx = cellIdx(m, c); if (idx < 0) return;
        LS.setWeight(idx, r2(LS.draft.brain.w[idx] + (ev.deltaY < 0 ? 0.05 : -0.05)), 'matrice');
      }, { passive: false });
      D.mats.push(m);
      add(matBox, el('div', { class: 'ld-mat' }, el('h4', { class: 'ld-h3', text: 'Couche ' + (L + 1) + ' : ' + net.sizes[L] + ' → ' + net.sizes[L + 1] }), el('div', { class: 'ld-matscroll' }, cv)));
    }
    if (UI.scope !== 'all' && +UI.scope >= net.nL) UI.scope = 'all';
    const scopeSel = el('select', { 'aria-label': 'Portée des outils', onchange: () => { UI.scope = scopeSel.value; countTxt(); } },
      el('option', { value: 'all', text: 'Tout le cerveau', selected: UI.scope === 'all' }),
      Array.from({ length: net.nL }, (_, L) => el('option', { value: String(L), text: 'Couche ' + (L + 1) + ' (' + net.sizes[L] + ' → ' + net.sizes[L + 1] + ')', selected: UI.scope === String(L) })));
    const cnt = el('span', { class: 'ld-dim' });
    const countTxt = () => { cnt.textContent = plural(scopeIdx(net, UI.scope).length, 'poids concerné', 'poids concernés') + '.'; };
    countTxt();
    const tool = (label, kind, key, min, max, step, btn) => {
      const out = el('output', { text: key ? fmt(UI.tool[key]) : '' });
      const inp = key ? el('input', { type: 'range', min, max, step, value: UI.tool[key], 'aria-label': label, oninput: () => { UI.tool[key] = +inp.value; out.textContent = fmt(UI.tool[key]); } }) : null;
      return el('div', { class: 'ld-tool' }, el('span', { class: 'ld-tl', text: label }), inp, out, el('button', { type: 'button', text: btn, onclick: () => bulk(kind) }));
    };
    const tools = det('w-tools', 'Outils sur beaucoup de poids',
      el('div', { class: 'row' }, el('label', { class: 'row tight' }, 'Portée', scopeSel), cnt),
      el('div', { class: 'ld-tools' },
        tool('Tout à zéro', 'zero', null, 0, 0, 0, 'Mettre à zéro'),
        tool('Au hasard (écart)', 'rand', 'rand', 0.05, 2, 0.05, 'Tirer au hasard'),
        tool('Bruit (écart)', 'noise', 'noise', 0.01, 1, 0.01, 'Ajouter du bruit'),
        tool('Facteur', 'mul', 'mul', -3, 3, 0.05, 'Multiplier'),
        tool('Inverser le signe', 'inv', null, 0, 0, 0, 'Inverser les signes'),
        tool('Seuil d\'élagage', 'prune', 'prune', 0, 1, 0.01, 'Élaguer'),
        tool('Limite', 'clamp', 'clamp', 0.1, 4, 0.1, 'Borner')),
      el('p', { class: 'note', text: 'Chaque outil agit sur la portée choisie, biais et rebouclages compris. Ctrl+Z défait l\'outil.' }));
    add(box, el('p', { class: 'note', text: 'Choisis un lien ou un neurone dans le schéma ou dans les matrices, puis règle ses poids ici. Chaque réglage passe par l\'historique : Ctrl+Z marche.' }),
      D.wSel, det('w-mats', 'Matrices de poids', el('p', { class: 'note', text: 'Chaque case est un poids : vert s\'il est positif, fuchsia s\'il est négatif, plus foncé quand il est fort. Clique une case pour la choisir, tourne la molette dessus pour ajuster de 0,05.' }), matBox), tools);
    renderSelEditors(); paintMats();
  };
  LIGHT.weights = function () { runLive('sel'); paintMats(); };

  function nodeSelect(sh, layers, cur, onch, aria) {
    const net = S.compile(sh), s = el('select', { 'aria-label': aria });
    for (const L of layers) {
      const g = el('optgroup', { label: L === 0 ? 'Entrées' : L === net.nL ? 'Sorties' : 'Couche cachée ' + L });
      for (let i = 0; i < net.sizes[L]; i++) add(g, el('option', { value: L + ':' + i, text: S.nodeLabel(sh, { layer: L, idx: i }), selected: !!cur && cur.layer === L && cur.idx === i }));
      add(s, g);
    }
    s.addEventListener('change', () => { const [l, i] = s.value.split(':').map(Number); onch({ layer: l, idx: i }); });
    return s;
  }
  function renderSelEditors() {
    const box = D.wSel; if (!box) return;
    box.textContent = ''; live.sel = [];
    const sh = shp(), net = S.compile(sh), w = LS.draft.brain.w;
    // --- lien ---
    let lk = UI.lk;
    const ok = k => k && k.a.layer < net.nL && k.b.layer === k.a.layer + 1 && k.a.idx < net.sizes[k.a.layer] && k.b.idx < net.sizes[k.b.layer];
    if (!ok(lk)) lk = UI.lk = { a: { layer: 0, idx: 0 }, b: { layer: 1, idx: 0 } };
    const pick = () => setSel({ kind: 'link', a: Object.assign({}, UI.lk.a), b: Object.assign({}, UI.lk.b) });
    const isSel = UI.sel && UI.sel.kind === 'link';
    const selA = nodeSelect(sh, Array.from({ length: net.nL }, (_, i) => i), lk.a, p => {
      UI.lk.a = p; if (UI.lk.b.layer !== p.layer + 1) UI.lk.b = { layer: p.layer + 1, idx: 0 }; pick(); }, 'De');
    const selB = nodeSelect(sh, [lk.a.layer + 1], lk.b, p => { UI.lk.b = p; pick(); }, 'Vers');
    const li = linkIdx(net, lk.a, lk.b);
    add(box, el('div', { class: 'ld-card2' },
      el('h4', { class: 'ld-h3', text: 'Un lien' }),
      isSel ? null : el('p', { class: 'note', text: 'Aucun lien n\'est choisi dans le schéma : choisis-en un avec les listes.' }),
      el('div', { class: 'ld-fromto' }, el('label', {}, 'De', selA), el('span', { class: 'ld-arrow', text: '→', 'aria-hidden': 'true' }), el('label', {}, 'Vers', selB)),
      wRow(li, 'Poids du lien', null),
      el('div', { class: 'row tight' }, el('button', { type: 'button', text: 'Couper le lien', onclick: () => LS.setWeight(li, 0, 'lien') }),
        el('button', { type: 'button', text: 'Le choisir dans le schéma', onclick: pick }))));

    // --- neurone ---
    const s = UI.sel && UI.sel.kind === 'node' ? UI.sel : null;
    const nb = el('div', { class: 'ld-card2' }, el('h4', { class: 'ld-h3', text: 'Un neurone' }));
    if (!s) add(nb, el('p', { class: 'note', text: 'Clique un neurone dans le schéma pour régler tous ses poids d\'un coup.' }));
    else {
      const l = s.layer, i = s.idx, rows = el('div', { class: 'ld-wlist' }), outRows = el('div', { class: 'ld-wlist' });
      const inIdx = [];
      if (l > 0) {
        for (let k = 0; k < net.sizes[l - 1]; k++) {
          const idx = net.wOff[l - 1] + i * net.sizes[l - 1] + k; inIdx.push(idx);
          add(rows, wRow(idx, S.nodeLabel(sh, { layer: l - 1, idx: k }), () => setSel({ kind: 'link', a: { layer: l - 1, idx: k }, b: { layer: l, idx: i } })));
        }
        if (net.bOff[l - 1] >= 0) { inIdx.push(net.bOff[l - 1] + i); add(rows, wRow(net.bOff[l - 1] + i, 'biais', null)); }
        if (net.rOff[l - 1] >= 0) { inIdx.push(net.rOff[l - 1] + i); add(rows, wRow(net.rOff[l - 1] + i, 'rebouclage', null)); }
      }
      const outIdx = [];
      if (l < net.nL) for (let j = 0; j < net.sizes[l + 1]; j++) {
        const idx = net.wOff[l] + j * net.sizes[l] + i; outIdx.push(idx);
        add(outRows, wRow(idx, S.nodeLabel(sh, { layer: l + 1, idx: j }), () => setSel({ kind: 'link', a: { layer: l, idx: i }, b: { layer: l + 1, idx: j } })));
      }
      const setMany = (ids, vals, reason) => {
        const d = LS.draft.brain, nw = Float32Array.from(d.w); ids.forEach((id, k) => { nw[id] = clamp(vals[k], -4, 4); });
        LS.setBrain({ shape: d.shape, w: nw, body: d.body }, reason, LS.draft.origin === 'reflexes' ? { origin: 'weights' } : null);
      };
      const canPaste = !!UI.clip && UI.clip.layer === l && UI.clip.vals.length === inIdx.length;
      add(nb, el('p', { class: 'ld-selname', text: S.nodeLabel(sh, s) }),
        l > 0 ? el('div', { class: 'ld-sub' }, el('h5', { text: 'Ce qui arrive dans ce neurone' }), rows) : null,
        l < net.nL ? el('div', { class: 'ld-sub' }, el('h5', { text: 'Ce qui part de ce neurone' }), outRows) : null,
        el('div', { class: 'row tight' },
          l > 0 ? el('button', { type: 'button', text: 'Copier ses poids', onclick: () => { UI.clip = { layer: l, vals: inIdx.map(id => LS.draft.brain.w[id]) }; toast('Poids copiés. Choisis un autre neurone de la même couche, puis colle.'); renderSelEditors(); } }) : null,
          l > 0 ? el('button', { type: 'button', text: 'Coller les poids copiés', disabled: !canPaste, title: canPaste ? '' : 'Copie d\'abord un neurone de la même couche', onclick: () => setMany(inIdx, UI.clip.vals, 'neurone') }) : null,
          el('button', { type: 'button', class: 'danger', text: 'Mettre ce neurone à zéro', onclick: () => { const ids = inIdx.concat(outIdx); setMany(ids, ids.map(() => 0), 'neurone'); } })));
    }
    add(box, nb);
  }

  /* ---------- matrices en cartes de chaleur ---------- */
  function matGeo(L) {
    const sh = shp(), net = S.compile(sh), nI = net.sizes[L], nO = net.sizes[L + 1], extra = [];
    if (net.bOff[L] >= 0) extra.push('b');
    if (net.rOff[L] >= 0) extra.push('r');
    const cols = nI + extra.length, cs = (cols > 36 || nO > 36) ? 12 : 15;
    let lw = 0, tw = 0;
    for (let j = 0; j < nO; j++) lw = Math.max(lw, measure(S.nodeLabel(sh, { layer: L + 1, idx: j }), FONT));
    for (let i = 0; i < nI; i++) tw = Math.max(tw, measure(S.nodeLabel(sh, { layer: L, idx: i }), FONT));
    for (const x of extra) tw = Math.max(tw, measure(x === 'b' ? 'biais' : 'rebouclage', FONT));
    const lm = Math.ceil(lw) + 12, tm = Math.ceil(tw) + 10;
    return { nI, nO, extra, cols, cs, lm, tm, w: lm + cols * cs + 6, h: tm + nO * cs + 6 };
  }
  function cellAt(m, ev) {
    const r = m.cv.getBoundingClientRect(), g = m.g, x = ev.clientX - r.left - g.lm, y = ev.clientY - r.top - g.tm;
    const col = Math.floor(x / g.cs), row = Math.floor(y / g.cs);
    if (x < 0 || y < 0 || col >= g.cols || row >= g.nO) return null;
    return { col, row };
  }
  function cellIdx(m, c) {
    const net = S.compile(shp()), g = m.g, L = m.L;
    if (c.col < g.nI) return net.wOff[L] + c.row * g.nI + c.col;
    return (g.extra[c.col - g.nI] === 'b' ? net.bOff[L] : net.rOff[L]) + c.row;
  }
  function cellText(m, c) {
    const sh = shp(), idx = cellIdx(m, c), v = LS.draft.brain.w[idx], to = S.nodeLabel(sh, { layer: m.L + 1, idx: c.row });
    if (c.col < m.g.nI) return S.nodeLabel(sh, { layer: m.L, idx: c.col }) + ' → ' + to + ' : ' + fmt(v);
    return (m.g.extra[c.col - m.g.nI] === 'b' ? 'Biais de ' : 'Rebouclage de ') + to + ' : ' + fmt(v);
  }
  function selectCell(m, c) {
    if (c.col < m.g.nI) setSel({ kind: 'link', a: { layer: m.L, idx: c.col }, b: { layer: m.L + 1, idx: c.row } });
    else setSel({ kind: 'node', layer: m.L + 1, idx: c.row });
  }
  function paintMats() { if (D.mats) D.mats.forEach(paintMat); }
  function paintMat(m) {
    const s = P.prep(m.cv); if (!s) return;
    const g = s.g, G = m.g, w = LS.draft.brain.w, net = S.compile(shp()), sh = shp(), L = m.L, sel = UI.sel;
    g.font = FONT; g.textBaseline = 'middle';
    // libellés
    for (let j = 0; j < G.nO; j++) {
      const on = sel && sel.kind === 'node' && sel.layer === L + 1 && sel.idx === j;
      g.fillStyle = on ? '#1b2a3a' : '#5b6b76'; g.font = (on ? '600 ' : '') + FONT; g.textAlign = 'right';
      g.fillText(S.nodeLabel(sh, { layer: L + 1, idx: j }), G.lm - 5, G.tm + j * G.cs + G.cs / 2);
    }
    for (let c = 0; c < G.cols; c++) {
      const txt = c < G.nI ? S.nodeLabel(sh, { layer: L, idx: c }) : (G.extra[c - G.nI] === 'b' ? 'biais' : 'rebouclage');
      const on = sel && sel.kind === 'node' && sel.layer === L && sel.idx === c;
      g.save(); g.translate(G.lm + c * G.cs + G.cs / 2, G.tm - 4); g.rotate(-Math.PI / 2);
      g.fillStyle = on ? '#1b2a3a' : '#5b6b76'; g.font = (on ? '600 ' : '') + FONT; g.textAlign = 'left'; g.fillText(txt, 0, 0); g.restore();
    }
    // cases
    for (let j = 0; j < G.nO; j++) for (let c = 0; c < G.cols; c++) {
      const idx = c < G.nI ? net.wOff[L] + j * G.nI + c : (G.extra[c - G.nI] === 'b' ? net.bOff[L] : net.rOff[L]) + j, v = w[idx];
      const x = G.lm + c * G.cs, y = G.tm + j * G.cs;
      g.fillStyle = '#eef1ef'; g.fillRect(x, y, G.cs - 1, G.cs - 1);
      const a = Math.abs(v);
      if (a >= 0.005) {
        const al = clamp(a / 4, 0, 1), e = Math.max(al, 0.1);
        g.fillStyle = v > 0 ? 'rgba(15,127,98,' + e + ')' : 'rgba(200,23,93,' + e + ')'; g.fillRect(x, y, G.cs - 1, G.cs - 1);
      }
    }
    if (G.extra.length) { g.strokeStyle = '#b8c2c0'; g.lineWidth = 1; g.beginPath(); g.moveTo(G.lm + G.nI * G.cs - 0.5, G.tm); g.lineTo(G.lm + G.nI * G.cs - 0.5, G.tm + G.nO * G.cs); g.stroke(); }
    if (sel && sel.kind === 'link' && sel.a.layer === L) {
      g.strokeStyle = '#1b2a3a'; g.lineWidth = 2; g.strokeRect(G.lm + sel.a.idx * G.cs, G.tm + sel.b.idx * G.cs, G.cs - 1, G.cs - 1);
    } else if (sel && sel.kind === 'node' && sel.layer === L + 1) {
      g.strokeStyle = '#1b2a3a'; g.lineWidth = 1.5; g.strokeRect(G.lm - 0.5, G.tm + sel.idx * G.cs - 0.5, G.cols * G.cs, G.cs);
    }
  }

  /* ================================================================
     RÉFLEXES
     ================================================================ */
  const freshRf = () => ({ key: '', label: 'Mon réflexe', hint: '', min: 0, max: 2, step: 0.1, def: 1, links: [] });
  function syncRv() {
    const v = {};
    for (const f of LS.listReflexes()) v[f.key] = f.def;
    Object.assign(v, LS.draft.reflexes || {});
    UI.rv = v;
  }
  function applyRfx(mode) {
    const d = LS.draft.brain, m = mode || UI.rmode;
    const w = LS.brainFromAllReflexes(UI.rv, d.shape, m === 'add' ? d.w : null);
    LS.setBrain({ shape: d.shape, w, body: d.body }, 'réflexes', { reflexes: Object.assign({}, UI.rv), origin: 'reflexes' });
  }
  BUILD.rfx = function () {
    const box = D.panels.rfx; box.textContent = ''; live.rfx = [];
    if (!UI.rf) UI.rf = freshRf();
    syncRv();
    const sh = shp(), list = LS.listReflexes(), rebuild = () => keepScroll(() => BUILD.rfx());
    const rows = el('div', { class: 'ld-rfxlist' });
    for (const f of list) {
      const st = linkStatus(sh, f.links);
      const out = el('output', { text: fmt(UI.rv[f.key], 2) });
      const rng = el('input', { type: 'range', min: f.min, max: f.max, step: f.step, value: UI.rv[f.key], 'aria-label': f.label,
        oninput: () => { UI.rv[f.key] = +rng.value; out.textContent = fmt(+rng.value); if (UI.rlive && UI.rmode === 'recalc') applyRfx('recalc'); } });
      reg('rfx', () => { const v = UI.rv[f.key]; if (document.activeElement !== rng) rng.value = v; out.textContent = fmt(v); });
      const row = el('div', { class: 'ld-rfx' + (st.kind === 'none' ? ' is-off' : '') },
        el('label', { class: 'sl' }, el('span', { text: f.label + (f.custom ? ' (perso)' : '') }), out, rng),
        f.hint ? el('p', { class: 'note', text: f.hint }) : null,
        el('div', { class: 'row tight' }, el('span', { class: 'ld-chip ' + st.kind, text: chipText(st) }),
          st.why.length ? el('span', { class: 'ld-dim', text: 'Il manque : ' + st.why.slice(0, 3).join(', ') + (st.why.length > 3 ? '…' : '') + '.' }) : null));
      if (f.custom) {
        const del = el('button', { type: 'button', class: 'danger', text: 'Supprimer' });
        armButton(del, 'Supprimer', () => LS.removeReflex(f.key));
        add(row, el('div', { class: 'row tight' }, el('button', { type: 'button', text: 'Modifier', onclick: () => { UI.rf = clone(f); delete UI.rf.custom; rebuild(); } }), del));
      }
      add(rows, row);
    }
    const modeSeg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Manière d\'appliquer' },
      [['recalc', 'Recalculer tous les poids'], ['add', 'Ajouter aux poids actuels']].map(([k, t]) =>
        el('button', { type: 'button', 'aria-pressed': String(UI.rmode === k), text: t, onclick: () => { UI.rmode = k; rebuild(); } })));
    const liveChk = el('input', { type: 'checkbox', checked: UI.rlive, onchange: () => { UI.rlive = liveChk.checked; } });
    add(box, 
      el('p', { class: 'note', text: 'Un réflexe écrit quelques liens dans le cerveau, à la force du curseur. Règle les curseurs, puis applique. « Recalculer » part de zéro et efface les poids faits à la main ; « Ajouter » garde les poids actuels et n\'écrase que les liens des réflexes.' }),
      el('div', { class: 'row' }, modeSeg,
        el('button', { type: 'button', class: 'primary', text: 'Appliquer les réflexes', onclick: () => { applyRfx(); toast(UI.rmode === 'add' ? 'Réflexes ajoutés aux poids actuels.' : 'Poids recalculés depuis les réflexes. Ctrl+Z annule.'); } })),
      UI.rmode === 'recalc' ? el('label', { class: 'chk' }, liveChk, 'Appliquer pendant que je glisse un curseur') : null,
      rows, buildCreator(rebuild));
  };
  LIGHT.rfx = function () { runLive('rfx'); };

  function buildCreator(rebuild) {
    const rf = UI.rf, sh = shp(), net = S.compile(sh);
    const dl = el('datalist', { id: 'ld-addr' });
    for (let L = 0; L < net.sizes.length; L++) for (let i = 0; i < net.sizes[L]; i++) {
      const ref = S.posRef(sh, L, i); add(dl, el('option', { value: ref, label: S.nodeLabel(sh, { layer: L, idx: i }) }));
    }
    const txt = (label, key, ph) => el('label', { class: 'ld-fld' }, label, el('input', { type: 'text', value: rf[key], placeholder: ph || '', maxlength: key === 'hint' ? 200 : 40, oninput: ev => { rf[key] = ev.target.value; } }));
    const numf = (label, key, step) => el('label', { class: 'ld-fld ld-fld-n' }, label, el('input', { type: 'number', step, value: rf[key], onchange: ev => { rf[key] = +ev.target.value; } }));
    const linksBox = el('div', { class: 'ld-rlinks' });
    const renderLinks = () => {
      linksBox.textContent = '';
      if (!rf.links.length) add(linksBox, el('p', { class: 'note', text: 'Aucun lien pour l\'instant. Ajoute-en : chaque lien écrit un poids quand on applique le réflexe.' }));
      rf.links.forEach((l, i) => {
        const kind = l[0] === 'b' ? 'b' : l[0] === 'r' ? 'r' : 'l', miss = linkMissing(sh, l);
        const kindSel = el('select', { 'aria-label': 'Type du lien', onchange: ev => {
          const k = ev.target.value;
          if (k === 'l') l[0] = S.posRef(sh, 0, 0); else l[0] = k;
          renderLinks();
        } }, [['l', 'Lien'], ['b', 'Biais de'], ['r', 'Rebouclage de']].map(([v, t]) => el('option', { value: v, text: t, selected: kind === v })));
        const inp = (key, aria) => el('input', { type: 'text', list: 'ld-addr', class: 'ld-addr', value: l[key], 'aria-label': aria, placeholder: 'i:tgtDir, h0:3, o:turn',
          onchange: ev => { l[key] = ev.target.value.trim(); renderLinks(); } });
        add(linksBox, el('div', { class: 'ld-rlink' + (miss ? ' is-miss' : '') },
          kindSel, kind === 'l' ? inp(0, 'De') : null, kind === 'l' ? el('span', { class: 'ld-arrow', text: '→', 'aria-hidden': 'true' }) : null, inp(1, kind === 'l' ? 'Vers' : 'Neurone'),
          el('input', { type: 'number', class: 'ld-num', step: 0.05, min: -4, max: 4, value: l[2], 'aria-label': 'Poids', onchange: ev => { l[2] = clamp(+ev.target.value || 0, -4, 4); } }),
          el('label', { class: 'chk', title: 'Si coché, le poids est multiplié par la force du curseur' }, el('input', { type: 'checkbox', checked: l[3] !== false, onchange: ev => { l[3] = ev.target.checked; } }), 'proportionnel'),
          miss ? el('span', { class: 'ld-chip none', text: 'absent de la forme actuelle' }) : null,
          el('button', { type: 'button', text: 'Retirer', onclick: () => { rf.links.splice(i, 1); renderLinks(); } })));
      });
    };
    renderLinks();
    const addSel = () => {
      const s = UI.sel;
      if (!s || s.kind !== 'link') { toast('Choisis d\'abord un lien dans le schéma.', 'warn'); return; }
      const idx = linkIdx(net, s.a, s.b);
      rf.links.push([S.posRef(sh, s.a.layer, s.a.idx), S.posRef(sh, s.b.layer, s.b.idx), r2(LS.draft.brain.w[idx]), true]); renderLinks();
    };
    return det('r-creator', rf.key ? 'Modifier un réflexe perso' : 'Créer un réflexe perso',
      dl,
      el('p', { class: 'note', text: 'Un réflexe perso est une liste de liens avec un curseur de force. Il apparaît ensuite parmi les curseurs ci-dessus. Les adresses sont celles de la forme actuelle : « i:tgtDir » (un capteur), « h0:3 » (le 4e neurone de la 1re couche cachée), « o:turn » (une sortie).' }),
      el('div', { class: 'ld-form' }, txt('Nom', 'label', 'Mon réflexe'), txt('Description', 'hint', 'Ce que fait ce réflexe'),
        el('div', { class: 'row' }, numf('Minimum', 'min', 0.1), numf('Maximum', 'max', 0.1), numf('Pas', 'step', 0.01), numf('Valeur par défaut', 'def', 0.1))),
      el('h4', { class: 'ld-h3', text: 'Liens' }), linksBox,
      el('div', { class: 'row tight' },
        el('button', { type: 'button', text: 'Ajouter un lien', onclick: () => { rf.links.push([S.posRef(sh, 0, 0), S.posRef(sh, 1, 0), 1, true]); renderLinks(); } }),
        el('button', { type: 'button', text: 'Ajouter le lien choisi dans le schéma', onclick: addSel })),
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'primary', text: rf.key ? 'Enregistrer les changements' : 'Enregistrer le réflexe', onclick: () => {
          if (!rf.links.length) { toast('Ajoute au moins un lien avant d\'enregistrer.', 'warn'); return; }
          const copy = Object.assign({}, rf); UI.rf = freshRf();
          const n = LS.saveReflex(copy);
          if (n) toast('Réflexe « ' + n.label + ' » enregistré.'); else { UI.rf = copy; toast('Ce réflexe est invalide.', 'err'); }
        } }),
        el('button', { type: 'button', text: rf.key ? 'Abandonner la modification' : 'Vider le formulaire', onclick: () => { UI.rf = freshRf(); rebuild(); } })));
  }

  /* ================================================================
     CORPS
     ================================================================ */
  function commitBody(body) {
    const d = LS.draft.brain; let n = 0; for (const k in body) n++;
    LS.setBrain({ shape: d.shape, w: d.w, body: n ? body : null }, 'corps');
  }
  BUILD.body = function () {
    const box = D.panels.body; box.textContent = ''; live.body = [];
    const rows = el('div', { class: 'ld-bodyrows' });
    for (const g of S.BODY) {
      const cur = () => (LS.draft.brain.body || {});
      const dflt = S.BODY_DEF[g.key] !== undefined ? S.BODY_DEF[g.key] : (g.lo + g.hi) / 2;
      const has = () => cur()[g.key] !== undefined;
      const val = () => has() ? cur()[g.key] : dflt;
      const out = el('output'), chk = el('input', { type: 'checkbox', checked: has(), 'aria-label': 'Imposer : ' + g.label });
      const rng = el('input', { type: 'range', min: g.lo, max: g.hi, step: g.step, value: val(), 'aria-label': g.label });
      const showOut = () => { out.textContent = has() ? fmt(val(), g.digits) : 'au hasard'; };
      rng.addEventListener('input', () => { const b = Object.assign({}, cur()); b[g.key] = +rng.value; commitBody(b); });
      chk.addEventListener('change', () => { const b = Object.assign({}, cur()); if (chk.checked) b[g.key] = +rng.value; else delete b[g.key]; commitBody(b); });
      reg('body', () => { chk.checked = has(); rng.disabled = !has(); if (document.activeElement !== rng) rng.value = val(); showOut(); });
      add(rows, el('div', { class: 'ld-bodyrow' },
        el('label', { class: 'chk ld-impose' }, chk, 'imposer'),
        el('label', { class: 'sl' }, el('span', { text: g.label }), out, rng),
        el('p', { class: 'note', text: g.hint })));
    }
    D.prev = el('canvas', { class: 'ld-prev', 'aria-label': 'Aperçu du corps : silhouette de l\'espèce, portée et champ de vision, arc d\'agilité' });
    add(box, 
      el('p', { class: 'note', text: 'Coche « imposer » pour fixer un gène du corps. Un gène non coché est tiré au hasard, comme pour un fondateur. L\'agilité et le champ de vision n\'évoluent ensuite que si le réglage du monde « L\'agilité et le champ de vision évoluent aussi » est actif.' }),
      el('div', { class: 'ld-bodygrid' }, el('div', {}, rows,
        el('div', { class: 'row' }, el('button', { type: 'button', text: 'Tout laisser au hasard', onclick: () => { const d = LS.draft.brain; LS.setBrain({ shape: d.shape, w: d.w, body: null }, 'corps'); } }))),
        el('div', { class: 'ld-prevbox' }, el('h4', { class: 'ld-h3', text: 'Aperçu' }), D.prev, el('p', { class: 'note ld-prevnote' }))));
    LIGHT.body();
  };
  LIGHT.body = function () { runLive('body'); paintPreview(); };
  function paintPreview() {
    const cv = D.prev; if (!cv) return;
    const s = P.prep(cv); if (!s) return;
    const { g, w, h } = s, body = LS.draft.brain.body || {}, sp = clamp(LS.draft.sp, 0, 2), spec = SPC[sp];
    const val = k => { const gn = S.BODY.find(b => b.key === k); return body[k] !== undefined ? body[k] : (S.BODY_DEF[k] !== undefined ? S.BODY_DEF[k] : (gn.lo + gn.hi) / 2); };
    const imposed = k => body[k] !== undefined;
    const cx = w / 2, cy = h / 2, k = Math.min(w, h) / 2 / 250, vis = val('vision') * k, fov = val('fov') * Math.PI / 180, R = val('size') * 3 * Math.min(1.4, k * 4 + 0.4);
    g.save(); g.translate(cx, cy);
    // vision
    g.beginPath();
    if (fov < 6.2) { g.moveTo(0, 0); g.arc(0, 0, vis, -fov / 2, fov / 2); g.closePath(); } else g.arc(0, 0, vis, 0, Math.PI * 2);
    g.fillStyle = 'rgba(47,85,176,.07)'; g.fill();
    g.setLineDash(imposed('vision') || imposed('fov') ? [] : [5, 4]); g.strokeStyle = 'rgba(47,85,176,.7)'; g.lineWidth = 1.3; g.stroke(); g.setLineDash([]);
    // agilité : angle maximal de virage par pas
    const tr = val('turn'), ar = R + 16;
    g.strokeStyle = 'rgba(27,42,58,.75)'; g.lineWidth = 2.5; g.setLineDash(imposed('turn') ? [] : [4, 3]);
    g.beginPath(); g.arc(0, 0, ar, -tr, tr); g.stroke(); g.setLineDash([]);
    g.lineWidth = 1; g.beginPath(); g.moveTo(ar - 4, 0); g.lineTo(ar + 12, 0); g.stroke();
    for (const sgn of [-1, 1]) { g.beginPath(); g.moveTo(Math.cos(sgn * tr) * (ar - 4), Math.sin(sgn * tr) * (ar - 4)); g.lineTo(Math.cos(sgn * tr) * (ar + 6), Math.sin(sgn * tr) * (ar + 6)); g.stroke(); }
    // silhouette
    g.globalAlpha = imposed('size') && imposed('hue') ? 1 : 0.85;
    g.fillStyle = 'hsl(' + (spec.baseHue + val('hue')) + ',62%,38%)'; g.strokeStyle = '#1b2a3a'; g.lineWidth = 1.2;
    g.beginPath();
    if (sp === 0) { g.moveTo(R * 1.9, 0); g.quadraticCurveTo(R, -R, 0, -R); g.arc(0, 0, R, -Math.PI / 2, Math.PI / 2, true); g.quadraticCurveTo(R, R, R * 1.9, 0); }
    else if (sp === 1) { g.moveTo(R * 2, 0); g.lineTo(-R, -R * 0.9); g.lineTo(-R * 0.4, 0); g.lineTo(-R, R * 0.9); }
    else { g.moveTo(R * 1.4, 0); g.lineTo(0, -R); g.lineTo(-R * 1.4, 0); g.lineTo(0, R); }
    g.closePath(); g.fill(); g.stroke(); g.globalAlpha = 1;
    g.restore();
    const note = D.panels.body.querySelector('.ld-prevnote');
    if (note) note.textContent = 'Silhouette : ' + spec.name + ' (l\'espèce conseillée). Portée ' + fmt(val('vision'), 0) + ' px, champ de ' + fmt(val('fov'), 0) + ' degrés, virage de ' + fmt(tr * 180 / Math.PI, 0) + ' degrés au plus par pas. Trait pointillé : valeur tirée au hasard (valeur du milieu montrée).';
  }

  /* ================================================================
     ESSAI À LA MAIN
     ================================================================ */
  function outMeaning(key, v) {
    if (key === 'turn') return v < -0.05 ? 'tourne à gauche' : v > 0.05 ? 'tourne à droite' : 'va tout droit';
    if (key === 'move') return 'avance à ' + fmt(clamp((v + 1) / 2, 0, 1) * 100, 0) + ' % de sa vitesse';
    if (key === 'sprint') return v > 0 ? 'sprinte' : 'ne sprinte pas';
    if (key === 'signal') return v > 0.05 ? 'envoie un signal fort' : v < -0.05 ? 'envoie un signal négatif' : 'reste silencieux';
    return 'garde ' + fmt(v) + ' en mémoire';
  }
  BUILD.test = function () {
    const box = D.panels.test; box.textContent = ''; live.test = [];
    const sh = shp(), net = S.compile(sh), sliders = el('div', { class: 'ld-ins' }), outs = el('div', { class: 'ld-outs' });
    sh.inputs.forEach(key => {
      const s = SENS[key], out = el('output');
      const rng = el('input', { type: 'range', min: -1, max: 1, step: 0.01, value: valOf(key), 'aria-label': s.label, oninput: () => { UI.vals[key] = +rng.value; afterTest(); } });
      reg('test', () => { const v = valOf(key); if (document.activeElement !== rng) rng.value = v; out.textContent = fmt(v); });
      add(sliders, el('label', { class: 'sl', title: s.hint }, el('span', { text: s.label }), out, rng));
    });
    sh.outputs.forEach((key, k) => {
      const bar = el('i'), val = el('output'), mean = el('span', { class: 'ld-mean' });
      reg('test', () => {
        const lay = UI.lay && UI.lay[UI.lay.length - 1], v = lay ? lay[k] : 0;
        const c = clamp(v, -1, 1);
        bar.style.left = (c >= 0 ? 50 : 50 + c * 50) + '%'; bar.style.width = Math.abs(c) * 50 + '%';
        bar.className = c >= 0 ? 'pos' : 'neg'; val.textContent = fmt(v); mean.textContent = outMeaning(key, v);
      });
      add(outs, el('div', { class: 'ld-out', title: OUTS[key].hint }, el('span', { class: 'ld-outl', text: OUTS[key].label }), el('span', { class: 'ld-bar', role: 'img', 'aria-label': 'Valeur de la sortie ' + OUTS[key].label }, bar), val, mean));
    });
    const setAll = fn => { sh.inputs.forEach(k => { UI.vals[k] = fn(k); }); afterTest(); };
    const keepChk = el('input', { type: 'checkbox', checked: UI.keep, onchange: () => { UI.keep = keepChk.checked; if (!UI.keep) { UI.play = false; playChk.checked = false; } UI.state = null; afterTest(); } });
    const playChk = el('input', { type: 'checkbox', checked: UI.play, onchange: () => {
      UI.play = playChk.checked;
      if (UI.play) { UI.keep = true; keepChk.checked = true; requestAnimationFrame(playLoop); }
    } });
    add(box, 
      el('p', { class: 'note', text: 'Donne des valeurs aux capteurs et regarde ce que le cerveau décide, sans lancer de simulation. Le schéma s\'allume avec ces valeurs.' }),
      el('div', { class: 'row' },
        el('button', { type: 'button', text: 'Tout à zéro', onclick: () => setAll(() => 0) }),
        el('button', { type: 'button', text: 'Valeurs typiques', title: 'Cible devant et proche, biais à 1', onclick: () => setAll(k => TYPICAL[k] || 0) }),
        el('button', { type: 'button', text: 'Au hasard', onclick: () => setAll(k => k === 'bias' ? 1 : r2(Math.random() * 2 - 1)) })),
      el('h4', { class: 'ld-h3', text: 'Ce que le cerveau décide' }), outs,
      el('div', { class: 'ld-keep' },
        el('label', { class: 'chk' }, keepChk, 'Garder l\'état (rebouclage et mémoires) entre deux calculs'),
        el('div', { class: 'row tight' },
          el('button', { type: 'button', text: 'Un pas de plus', title: 'Recalcule en renvoyant les mémoires en entrée', onclick: () => { if (!UI.keep) { keepChk.checked = true; UI.keep = true; compute(); } stepOnce(); } }),
          el('label', { class: 'chk' }, playChk, 'Lecture automatique'),
          el('button', { type: 'button', text: 'Vider l\'état', onclick: () => { UI.state = null; afterTest(); } })),
        el('p', { class: 'note', text: net.shape.rec ? 'Ce cerveau a des neurones qui se rebouclent : garde l\'état pour les voir agir.' : 'Les mémoires A à H sortent du cerveau et reviennent en entrée à chaque « pas de plus ».' })),
      el('h4', { class: 'ld-h3', text: 'Capteurs' }), sliders);
    runLive('test');
  };
  LIGHT.test = function () { runLive('test'); };

  /* ================================================================
     STATISTIQUES ET NOTES
     ================================================================ */
  BUILD.stats = function () {
    const box = D.panels.stats; box.textContent = '';
    D.notes = el('textarea', { class: 'ld-notes', rows: 5, maxlength: 2000, 'aria-label': 'Notes sur ce cerveau', placeholder: 'Ce que tu as essayé, ce qui marche, ce qu\'il faut tester…',
      oninput: () => LS.setMeta({ notes: D.notes.value }) });
    D.notes.value = LS.draft.notes || '';
    D.hist = el('canvas', { class: 'ld-hist', 'aria-label': 'Histogramme des poids de -4 à +4 (les poids nuls ne sont pas dessinés)' });
    D.statBody = el('div', { class: 'ld-statbody' });
    add(box, el('h4', { class: 'ld-h3', text: 'Notes' }), D.notes, el('h4', { class: 'ld-h3', text: 'Répartition des poids' }), D.hist, D.statBody);
    LIGHT.stats();
  };
  LIGHT.stats = function () {
    if (!D.statBody) return;
    const d = LS.draft.brain, sh = d.shape, net = S.compile(sh), w = d.w, sizes = net.sizes, T = 0.02;
    let zeros = 0, sum = 0, mx = 0;
    for (let i = 0; i < w.length; i++) { const a = Math.abs(w[i]); if (a === 0) zeros++; sum += a; if (a > mx) mx = a; }
    // histogramme
    const s = P.prep(D.hist);
    if (s) {
      const { g, w: cw, h: ch } = s, NB = 40, bins = new Array(NB).fill(0);
      for (let i = 0; i < w.length; i++) if (w[i] !== 0) bins[clamp(Math.floor((w[i] + 4) / 8 * NB), 0, NB - 1)]++;
      const top = Math.max(1, ...bins), bw = (cw - 20) / NB;
      g.fillStyle = '#5b6b76'; g.font = '10.5px Bahnschrift,"Segoe UI",sans-serif'; g.textBaseline = 'alphabetic';
      for (let b = 0; b < NB; b++) {
        const c = (b + 0.5) / NB * 8 - 4, hh = Math.sqrt(bins[b] / top) * (ch - 24);
        g.fillStyle = c >= 0 ? '#0f7f62' : '#c8175d'; g.fillRect(10 + b * bw + 0.5, ch - 16 - hh, Math.max(1, bw - 1), hh);
      }
      g.fillStyle = '#5b6b76'; g.textAlign = 'left'; g.fillText('-4', 10, ch - 3); g.textAlign = 'center'; g.fillText('0', cw / 2, ch - 3); g.textAlign = 'right'; g.fillText('+4', cw - 10, ch - 3);
      g.strokeStyle = '#1b2a3a'; g.lineWidth = 1; g.beginPath(); g.moveTo(10, ch - 15.5); g.lineTo(cw - 10, ch - 15.5); g.stroke();
    }
    // liens les plus forts, neurones morts, capteurs inutiles
    const links = [];
    for (let L = 0; L < net.nL; L++) for (let j = 0; j < sizes[L + 1]; j++) for (let i = 0; i < sizes[L]; i++) links.push({ L, i, j, v: w[net.wOff[L] + j * sizes[L] + i] });
    links.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const outMax = (L, i) => { let m = 0; for (let j = 0; j < sizes[L + 1]; j++) m = Math.max(m, Math.abs(w[net.wOff[L] + j * sizes[L] + i])); return m; };
    const inMax = (L, j) => { let m = net.bOff[L - 1] >= 0 ? Math.abs(w[net.bOff[L - 1] + j]) : 0; for (let i = 0; i < sizes[L - 1]; i++) m = Math.max(m, Math.abs(w[net.wOff[L - 1] + j * sizes[L - 1] + i])); return m; };
    const dead = [], unused = [], mute = [];
    for (let L = 1; L < net.nL; L++) for (let i = 0; i < sizes[L]; i++) if (outMax(L, i) < T) dead.push({ layer: L, idx: i });
    for (let i = 0; i < sizes[0]; i++) if (outMax(0, i) < T) unused.push({ layer: 0, idx: i });
    for (let j = 0; j < sizes[net.nL]; j++) if (inMax(net.nL, j) < T) mute.push({ layer: net.nL, idx: j });
    const nodeBtn = p => el('button', { type: 'button', class: 'link', text: S.nodeLabel(sh, p), onclick: () => setSel({ kind: 'node', layer: p.layer, idx: p.idx }) });
    const lst = (arr, empty) => arr.length ? el('ul', { class: 'ld-chips' }, arr.map(p => el('li', {}, nodeBtn(p)))) : el('p', { class: 'note', text: empty });
    const box = D.statBody; box.textContent = '';
    add(box, 
      el('dl', { class: 'facts ld-facts' },
        el('dt', { text: 'Poids' }), el('dd', { text: String(w.length) }),
        el('dt', { text: 'Poids nuls' }), el('dd', { text: zeros + ' (' + fmt(zeros / w.length * 100, 0) + ' %)' }),
        el('dt', { text: 'Moyenne des |poids|' }), el('dd', { text: fmt(sum / w.length, 3) }),
        el('dt', { text: 'Plus fort |poids|' }), el('dd', { text: fmt(mx, 2) })),
      el('h4', { class: 'ld-h3', text: 'Les 12 liens les plus forts' }),
      el('ol', { class: 'ld-top' }, links.slice(0, 12).filter(l => Math.abs(l.v) > 0).map(l => el('li', {},
        el('button', { type: 'button', class: 'link', text: S.nodeLabel(sh, { layer: l.L, idx: l.i }) + ' → ' + S.nodeLabel(sh, { layer: l.L + 1, idx: l.j }), onclick: () => setSel({ kind: 'link', a: { layer: l.L, idx: l.i }, b: { layer: l.L + 1, idx: l.j } }) }),
        el('span', { class: l.v > 0 ? 'ld-pos' : 'ld-neg', text: fmt(l.v) })))),
      el('h4', { class: 'ld-h3', text: 'Neurones cachés morts (aucun poids sortant notable)' }), lst(dead, 'Aucun : tous les neurones cachés servent à quelque chose.'),
      el('h4', { class: 'ld-h3', text: 'Capteurs non utilisés' }), lst(unused, 'Tous les capteurs choisis ont au moins un lien notable.'),
      el('h4', { class: 'ld-h3', text: 'Sorties sans effet (rien n\'y arrive)' }), lst(mute, 'Toutes les sorties reçoivent quelque chose.'));
  };

  /* ================================================================
     DÉMARRAGE
     ================================================================ */
  function init() {
    buildBanner(); buildLib(); buildDesign();
    updateBanner(); renderCards();
    syncRv();
    LS.on('draft', onDraft);
    LS.on('lib', () => { renderCards(); updateBanner(); });
    LS.on('pick', renderCards);
    LS.on('reflexes', () => { UI.stale.add('rfx'); UI.stale.add('shape'); if (active()) renderSub(); });
    const onShow = () => { if (active()) { if (UI.needFull) fullRefresh(); else lightRefresh(); } };
    LS.on('view', onShow); LS.on('tab', onShow);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('resize', () => { if (active()) { paintSchema(); paintMats(); } });
    if (active()) fullRefresh();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
