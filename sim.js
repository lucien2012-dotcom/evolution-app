/* Pétri — moteur de simulation (version 2).
   Trois espèces (herbivores, prédateurs, charognards) avec des cerveaux neuronaux
   à mémoire qui évoluent par sélection naturelle. Monde torique, saisons, zones fertiles,
   lignées, généalogie, sauvegarde. Fonctionne dans le navigateur et sous Node (tests).
   L'API publique est décrite dans CONTRAT_SIM.md. */
(function (root) {
  const VERSION = 2;
  const W = 1600, H = 1000, CELL = 100, COLS = 16, ROWS = 10;
  // Cerveau v3 : 18 entrées, 14 neurones cachés, 6 sorties (4 cases de mémoire rebouclées : sorties 2 à 5).
  // L'ancien cerveau 12-8-4 reste lisible : load() convertit ses poids (OLD_*).
  const NI = 18, NH = 14, NO = 6, NW = NI * NH + NH * NO;
  const OLD_NI = 12, OLD_NH = 8, OLD_NO = 4, OLD_NW = OLD_NI * OLD_NH + OLD_NH * OLD_NO;
  const HERB = 0, PRED = 1, SCAV = 2;

  const SPECIES = [
    { id: 0, key: 'h', name: 'herbivore', plural: 'Herbivores', color: '#0f7f62', baseHue: 163 },
    { id: 1, key: 'p', name: 'prédateur', plural: 'Prédateurs', color: '#c8175d', baseHue: 337 },
    { id: 2, key: 's', name: 'charognard', plural: 'Charognards', color: '#2f55b0', baseHue: 222 },
  ];
  const GENES = [
    { key: 'speed', label: 'Vitesse', lo: 0.6, hi: 3.6, digits: 2 },
    { key: 'vision', label: 'Vision', lo: 35, hi: 240, digits: 0 },
    { key: 'size', label: 'Taille', lo: 2.5, hi: 10, digits: 1 },
    { key: 'repro', label: 'Seuil de reproduction', lo: 0.7, hi: 1.4, digits: 2 },
    { key: 'hue', label: 'Teinte', lo: -40, hi: 40, digits: 0 },
  ];
  const PARAMS = [
    { key: 'foodRate', label: 'Nourriture par seconde', type: 'range', min: 0, max: 1.5, step: 0.05, unit: 'perSec' },
    { key: 'mut', label: 'Taux de mutation', type: 'range', min: 0, max: 0.5, step: 0.01, unit: 'pct' },
    { key: 'maxPop', label: 'Population maximale', type: 'range', min: 100, max: 1200, step: 50, unit: 'int' },
    { key: 'maxFood', label: 'Plantes maximum', type: 'range', min: 100, max: 1500, step: 50, unit: 'int' },
    { key: 'predCost', label: 'Coût de vie des prédateurs', type: 'range', min: 0.8, max: 1.8, step: 0.05, unit: 'x' },
    { key: 'immigration', label: "Réintroduire des fondateurs si une espèce s'éteint", type: 'bool' },
    { key: 'seasons', label: 'Saisons (la pousse varie au fil de l\'année)', type: 'bool' },
    { key: 'fertile', label: 'Zones fertiles (la nourriture y pousse plus)', type: 'bool' },
    { key: 'scavengers', label: 'Charognards', type: 'bool' },
    { key: 'bodyEvo', label: 'L\'agilité et le champ de vision évoluent aussi', type: 'bool' },
  ];
  const EMPTY = new Float32Array(0);
  const IN_LABELS = ['cible : direction', 'cible : proximité', 'danger : direction', 'danger : proximité',
    'mur : direction', 'mur : proximité', 'congénère : direction', 'congénère : proximité',
    'énergie', 'mémoire A', 'mémoire B', 'biais',
    'mémoire C', 'mémoire D', 'digestion', 'âge', 'saison', 'vitesse'];
  const OUT_LABELS = ['tourner', 'avancer', 'mémoire A', 'mémoire B', 'mémoire C', 'mémoire D'];

  // Réglages propres à chaque espèce
  const SP = [
    { cost: 1, reproAt: 165, maxAge: 4200, gain: 38, speedMul: 1 },
    { cost: 1.2, reproAt: 200, maxAge: 5200, gain: 70, speedMul: 1.05 },
    { cost: 0.6, reproAt: 135, maxAge: 4800, gain: 0, speedMul: 1 },
  ];
  const MAX_ENERGY = 300, DIGEST = 70, SEASON_LEN = 3600;
  const SYL = ['ka', 'lo', 'mi', 'ru', 'te', 'sa', 'no', 'vi', 'zo', 'pe', 'ba', 'du', 'fi', 'ga', 'ri', 'xu', 'mo', 'la', 'ne', 'tu'];
  const SEASON_NAMES = ['printemps', 'été', 'automne', 'hiver'];

  function wrap(d, L) { if (d > L / 2) return d - L; if (d < -L / 2) return d + L; return d; }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  const mod = (i, n) => ((i % n) + n) % n;
  const r4 = v => Math.round(v * 1e4) / 1e4;

  /* ---------- cerveaux de forme libre ----------
     Une « forme » (shape) décrit l'architecture d'un cerveau :
       { inputs: [clés de SENSORS], layers: [tailles des couches cachées, 0 à 3 couches], acts: [activation de chaque couche
         cachée puis de la couche de sortie], outputs: [clés de OUTPUTS], bias: bool, rec: bool }
     Les poids w sont rangés couche par couche, neurone d'arrivée par neurone d'arrivée :
       matrice de la couche L : w[off_L + j*nIn_L + i] relie le neurone i (couche L) au neurone j (couche L+1) ;
       puis, si bias : un biais par neurone (couches cachées puis sortie) ; puis, si rec : un poids de rebouclage par neurone caché
       (le neurone reçoit sa propre valeur du pas précédent).
     La forme d'origine (LEGACY_SHAPE, 18-14-6, sans biais ni rebouclage) garde exactement l'ancien rangement :
       w[j*NI + i] = entrée i → caché j ; w[NH*NI + k*NH + j] = caché j → sortie k. */
  const SENSORS = [
    { key: 'tgtDir', label: 'cible : direction', group: 'Cible', hint: 'Où est la nourriture, la proie ou la carcasse visée : -1 à gauche, +1 à droite.' },
    { key: 'tgtNear', label: 'cible : proximité', group: 'Cible', hint: '0 si rien en vue, proche de 1 quand la cible est tout près.' },
    { key: 'thrDir', label: 'danger : direction', group: 'Danger', hint: 'Direction du prédateur le plus proche.' },
    { key: 'thrNear', label: 'danger : proximité', group: 'Danger', hint: 'Proximité du prédateur le plus proche.' },
    { key: 'wallDir', label: 'mur : direction', group: 'Monde', hint: 'Direction du mur le plus proche.' },
    { key: 'wallNear', label: 'mur : proximité', group: 'Monde', hint: 'Proximité du mur le plus proche.' },
    { key: 'allyDir', label: 'congénère : direction', group: 'Congénères', hint: 'Direction du congénère le plus proche.' },
    { key: 'allyNear', label: 'congénère : proximité', group: 'Congénères', hint: 'Proximité du congénère le plus proche.' },
    { key: 'energy', label: 'énergie', group: 'Corps', hint: 'Réserve d\'énergie, de -0,5 (vide) à +1.' },
    { key: 'memA', label: 'mémoire A', group: 'Mémoire', hint: 'Valeur de la sortie « mémoire A » au pas précédent.' },
    { key: 'memB', label: 'mémoire B', group: 'Mémoire', hint: 'Valeur de la sortie « mémoire B » au pas précédent.' },
    { key: 'bias', label: 'biais', group: 'Interne', hint: 'Vaut toujours 1 : sert de point de départ constant.' },
    { key: 'memC', label: 'mémoire C', group: 'Mémoire', hint: 'Valeur de la sortie « mémoire C » au pas précédent.' },
    { key: 'memD', label: 'mémoire D', group: 'Mémoire', hint: 'Valeur de la sortie « mémoire D » au pas précédent.' },
    { key: 'digest', label: 'digestion', group: 'Corps', hint: '1 juste après un repas de prédateur, redescend à 0.' },
    { key: 'age', label: 'âge', group: 'Corps', hint: '-1 à la naissance, +1 en fin de vie.' },
    { key: 'season', label: 'saison', group: 'Monde', hint: 'Force de la pousse : négatif en hiver, positif en été.' },
    { key: 'speed', label: 'vitesse', group: 'Corps', hint: 'Vitesse du pas précédent, de -1 (arrêt) à +1 (pleine vitesse).' },
    // capteurs ajoutés avec l'atelier (calculés seulement si un cerveau les utilise)
    { key: 'memE', label: 'mémoire E', group: 'Mémoire', hint: 'Valeur de la sortie « mémoire E » au pas précédent.' },
    { key: 'memF', label: 'mémoire F', group: 'Mémoire', hint: 'Valeur de la sortie « mémoire F » au pas précédent.' },
    { key: 'memG', label: 'mémoire G', group: 'Mémoire', hint: 'Valeur de la sortie « mémoire G » au pas précédent.' },
    { key: 'memH', label: 'mémoire H', group: 'Mémoire', hint: 'Valeur de la sortie « mémoire H » au pas précédent.' },
    { key: 'noise', label: 'hasard', group: 'Interne', hint: 'Un nombre au hasard entre -1 et +1, nouveau à chaque pas.' },
    { key: 'clock', label: 'horloge lente', group: 'Interne', hint: 'Oscille entre -1 et +1 toutes les 4 secondes.' },
    { key: 'clockFast', label: 'horloge rapide', group: 'Interne', hint: 'Oscille entre -1 et +1 deux fois par seconde.' },
    { key: 'heading', label: 'cap', group: 'Corps', hint: 'Direction absolue du corps, de -1 à +1 (boussole).' },
    { key: 'posX', label: 'position x', group: 'Monde', hint: '-1 au bord gauche du monde, +1 au bord droit.' },
    { key: 'posY', label: 'position y', group: 'Monde', hint: '-1 en haut du monde, +1 en bas.' },
    { key: 'energyDelta', label: 'variation d\'énergie', group: 'Corps', hint: 'Positif juste après un repas, légèrement négatif sinon.' },
    { key: 'turnPrev', label: 'dernier virage', group: 'Corps', hint: 'Sortie « tourner » du pas précédent.' },
    { key: 'tgtAhead', label: 'cible droit devant', group: 'Cible', hint: '+1 si la cible est pile devant, -1 si elle est derrière, 0 sans cible.' },
    { key: 'foodCount', label: 'nourriture en vue', group: 'Cible', hint: 'Nombre de cibles dans le champ de vision (10 et plus = 1).' },
    { key: 'allyCount', label: 'congénères en vue', group: 'Congénères', hint: 'Nombre de congénères dans le champ de vision (8 et plus = 1).' },
    { key: 'thrCount', label: 'dangers en vue', group: 'Danger', hint: 'Nombre de prédateurs dans le champ de vision (4 et plus = 1).' },
    { key: 'allySignal', label: 'signal du congénère', group: 'Congénères', hint: 'Sortie « signal » du congénère le plus proche : pour communiquer.' },
    { key: 'zoneDir', label: 'zone fertile : direction', group: 'Monde', hint: 'Direction de la zone fertile la plus proche.' },
    { key: 'zoneNear', label: 'zone fertile : proximité', group: 'Monde', hint: '1 dans une zone fertile, baisse en s\'éloignant (0 à 400 px).' },
    { key: 'plantDir', label: 'plante : direction', group: 'Cible', hint: 'Direction de la plante la plus proche, quelle que soit l\'espèce.' },
    { key: 'plantNear', label: 'plante : proximité', group: 'Cible', hint: 'Proximité de la plante la plus proche.' },
    { key: 'meatDir', label: 'carcasse : direction', group: 'Cible', hint: 'Direction de la carcasse la plus proche, quelle que soit l\'espèce.' },
    { key: 'meatNear', label: 'carcasse : proximité', group: 'Cible', hint: 'Proximité de la carcasse la plus proche.' },
    { key: 'wallTouch', label: 'contact d\'un mur', group: 'Monde', hint: '1 quand le corps frotte un mur, sinon 0.' },
    { key: 'kids', label: 'descendants', group: 'Corps', hint: 'Nombre d\'enfants (10 et plus = 1).' },
  ];
  const OUTPUTS = [
    { key: 'turn', label: 'tourner', hint: 'Négatif : tourne à gauche. Positif : à droite.' },
    { key: 'move', label: 'avancer', hint: '-1 : s\'arrête. +1 : pleine vitesse.' },
    { key: 'memA', label: 'mémoire A', hint: 'Valeur gardée pour le pas suivant (capteur « mémoire A »).' },
    { key: 'memB', label: 'mémoire B', hint: 'Valeur gardée pour le pas suivant.' },
    { key: 'memC', label: 'mémoire C', hint: 'Valeur gardée pour le pas suivant.' },
    { key: 'memD', label: 'mémoire D', hint: 'Valeur gardée pour le pas suivant.' },
    { key: 'memE', label: 'mémoire E', hint: 'Valeur gardée pour le pas suivant.' },
    { key: 'memF', label: 'mémoire F', hint: 'Valeur gardée pour le pas suivant.' },
    { key: 'memG', label: 'mémoire G', hint: 'Valeur gardée pour le pas suivant.' },
    { key: 'memH', label: 'mémoire H', hint: 'Valeur gardée pour le pas suivant.' },
    { key: 'sprint', label: 'sprint', hint: 'Au-dessus de 0 : vitesse jusqu\'à ×1,8, mais l\'effort coûte beaucoup d\'énergie.' },
    { key: 'signal', label: 'signal', hint: 'Valeur que les congénères perçoivent (capteur « signal du congénère »).' },
  ];
  const ACTS = [
    { key: 'tanh', label: 'Tangente (douce, -1 à 1)' },
    { key: 'sigmoid', label: 'Sigmoïde (0 à 1)' },
    { key: 'relu', label: 'ReLU (0 ou plus, max 4)' },
    { key: 'leaky', label: 'ReLU qui fuit' },
    { key: 'sin', label: 'Sinus (oscillante)' },
    { key: 'step', label: 'Marche (tout ou rien)' },
    { key: 'gauss', label: 'Cloche (forte près de 0)' },
    { key: 'linear', label: 'Linéaire (bornée à ±4)' },
  ];
  // corps : gènes hérités (les 5 premiers sont aussi dans GENES) ; turn et fov sont ajoutés avec l'atelier
  const BODY = [
    { key: 'speed', label: 'Vitesse', lo: 0.6, hi: 3.6, step: 0.05, digits: 2, hint: 'Vitesse maximale. Plus rapide coûte plus d\'énergie.' },
    { key: 'vision', label: 'Vision', lo: 35, hi: 240, step: 1, digits: 0, hint: 'Portée de la vue en pixels. Voir loin coûte un peu d\'énergie.' },
    { key: 'size', label: 'Taille', lo: 2.5, hi: 10, step: 0.1, digits: 1, hint: 'Un grand corps attrape mieux mais coûte plus.' },
    { key: 'repro', label: 'Seuil de reproduction', lo: 0.7, hi: 1.4, step: 0.01, digits: 2, hint: 'Énergie à atteindre pour avoir un enfant (×).' },
    { key: 'hue', label: 'Teinte', lo: -40, hi: 40, step: 1, digits: 0, hint: 'Couleur, sans effet sur la survie.' },
    { key: 'turn', label: 'Agilité', lo: 0.08, hi: 0.6, step: 0.01, digits: 2, hint: 'Angle maximal d\'un virage par pas (0,28 d\'origine).' },
    { key: 'fov', label: 'Champ de vision', lo: 60, hi: 360, step: 5, digits: 0, hint: 'Angle de vue en degrés : 360 voit tout autour, 90 seulement devant.' },
  ];
  const BODY_DEF = { turn: 0.28, fov: 360 };
  const SKEY = {}; SENSORS.forEach((s, i) => { SKEY[s.key] = i; });
  const OKEY = {}; OUTPUTS.forEach((s, i) => { OKEY[s.key] = i; });
  const AKEY = {}; ACTS.forEach((s, i) => { AKEY[s.key] = i; });
  const NS = SENSORS.length;
  const SV = new Float32Array(NS);   // valeurs de tous les capteurs de la créature en cours (réutilisé)
  const LEGACY_SHAPE = Object.freeze({
    inputs: SENSORS.slice(0, NI).map(s => s.key), layers: [NH], acts: ['tanh', 'tanh'],
    outputs: ['turn', 'move', 'memA', 'memB', 'memC', 'memD'], bias: false, rec: false,
  });
  const MAX_IN = SENSORS.length, MAX_LAYERS = 3, MAX_N = 48;

  /* Forme valide et normalisée (ou null). */
  function normShape(s) {
    if (!s || typeof s !== 'object') return null;
    const uniq = (arr, dict) => { const out = []; for (const k of Array.isArray(arr) ? arr : []) if (k in dict && !out.includes(k)) out.push(k); return out; };
    const inputs = uniq(s.inputs, SKEY).slice(0, MAX_IN), outputs = uniq(s.outputs, OKEY);
    if (!inputs.length || !outputs.length) return null;
    const layers = (Array.isArray(s.layers) ? s.layers : []).slice(0, MAX_LAYERS).map(n => clamp(Math.round(+n) || 1, 1, MAX_N));
    const acts = [];
    for (let i = 0; i <= layers.length; i++) { const a = Array.isArray(s.acts) ? s.acts[i] : null; acts.push(a in AKEY ? a : 'tanh'); }
    return { inputs, layers, acts, outputs, bias: !!s.bias, rec: !!s.rec && layers.length > 0 };
  }
  const shapeKey = s => s.inputs.join(',') + '|' + s.layers.join(',') + '|' + s.acts.join(',') + '|' + s.outputs.join(',') + '|' + (s.bias ? 1 : 0) + (s.rec ? 1 : 0);
  const LEGACY_KEY = shapeKey(LEGACY_SHAPE);

  /* Forme « compilée » : tailles, décalages, rôles des sorties. Partagée entre toutes les créatures de même forme. */
  const NETS = new Map();
  function compile(shape) {
    const key = shapeKey(shape);
    let n = NETS.get(key);
    if (n) return n;
    const sizes = [shape.inputs.length, ...shape.layers, shape.outputs.length];
    const nL = sizes.length - 1, wOff = [], bOff = [], rOff = [];
    let o = 0;
    for (let L = 0; L < nL; L++) { wOff.push(o); o += sizes[L] * sizes[L + 1]; }
    const nMat = o;
    for (let L = 0; L < nL; L++) { bOff.push(shape.bias ? o : -1); if (shape.bias) o += sizes[L + 1]; }
    for (let L = 0; L < nL; L++) { const hidden = L < nL - 1; rOff.push(shape.rec && hidden ? o : -1); if (shape.rec && hidden) o += sizes[L + 1]; }
    // pour le croisement : numéro global du neurone d'arrivée de chaque poids
    const neuronOf = new Int32Array(o);
    let base = 0;
    for (let L = 0; L < nL; L++) {
      for (let j = 0; j < sizes[L + 1]; j++) {
        for (let i = 0; i < sizes[L]; i++) neuronOf[wOff[L] + j * sizes[L] + i] = base + j;
        if (bOff[L] >= 0) neuronOf[bOff[L] + j] = base + j;
        if (rOff[L] >= 0) neuronOf[rOff[L] + j] = base + j;
      }
      base += sizes[L + 1];
    }
    const oi = k => shape.outputs.indexOf(k);
    const mem = new Int16Array(8); for (let q = 0; q < 8; q++) mem[q] = oi('mem' + 'ABCDEFGH'[q]);
    const sIdx = Int16Array.from(shape.inputs, k => SKEY[k]);
    const has = k => shape.inputs.includes(k);
    n = {
      key, shape: Object.freeze(Object.assign({}, shape, { inputs: shape.inputs.slice(), layers: shape.layers.slice(), acts: shape.acts.slice(), outputs: shape.outputs.slice() })),
      legacy: key === LEGACY_KEY, sizes, nL, wOff, bOff, rOff, nMat, nw: o, neuronOf,
      acts: Int8Array.from(shape.acts, a => AKEY[a]), sIdx,
      oTurn: oi('turn'), oMove: oi('move'), oSprint: oi('sprint'), oSignal: oi('signal'), mem,
      need: {
        extra: shape.inputs.some(k => SKEY[k] >= NI),
        counts: has('foodCount') || has('allyCount') || has('thrCount'),
        zone: has('zoneDir') || has('zoneNear'), plant: has('plantDir') || has('plantNear'),
        meat: has('meatDir') || has('meatNear'), signal: has('allySignal'),
      },
    };
    NETS.set(key, n);
    return n;
  }
  const LEGACY_NET = compile(LEGACY_SHAPE);
  function weightCount(shape) { const s = normShape(shape); return s ? compile(s).nw : 0; }

  function activate(a, x) {
    switch (a) {
      case 0: return Math.tanh(x);
      case 1: return 1 / (1 + Math.exp(-x));
      case 2: return x <= 0 ? 0 : x > 4 ? 4 : x;
      case 3: return x <= 0 ? 0.05 * x : x > 4 ? 4 : x;
      case 4: return Math.sin(x);
      case 5: return x > 0 ? 1 : x < 0 ? -1 : 0;
      case 6: return Math.exp(-x * x);
      default: return x > 4 ? 4 : x < -4 ? -4 : x;
    }
  }
  /* Calcule le réseau : layers[0] (entrées) doit être rempli ; écrit les couches suivantes. */
  function forward(net, w, layers) {
    const sizes = net.sizes, nL = net.nL;
    for (let L = 0; L < nL; L++) {
      const src = layers[L], dst = layers[L + 1], nI = sizes[L], nO = sizes[L + 1], off = net.wOff[L], a = net.acts[L];
      const bo = net.bOff[L], ro = net.rOff[L];
      for (let j = 0; j < nO; j++) {
        let s = bo >= 0 ? w[bo + j] : 0;
        if (ro >= 0) s += w[ro + j] * dst[j];
        const b = off + j * nI;
        for (let i = 0; i < nI; i++) s += src[i] * w[b + i];
        dst[j] = a === 0 ? Math.tanh(s) : activate(a, s);
      }
    }
  }
  const newLayers = net => net.sizes.map(n => new Float32Array(n));

  /* ---------- adresses des neurones et des liens ----------
     Un neurone : 'i:<clé capteur>' (entrée), 'h<L>:<n°>' (couche cachée L, à partir de 0), 'o:<clé sortie>'.
     Un lien relie deux couches voisines. Le biais d'un neurone : 'b:<neurone>' ; son rebouclage : 'r:<neurone>'. */
  function refPos(shape, ref) {
    const m = /^(i|o|h(\d))\:(.+)$/.exec(String(ref));
    if (!m) return null;
    if (m[1] === 'i') { const k = shape.inputs.indexOf(m[3]); return k < 0 ? null : { layer: 0, idx: k }; }
    if (m[1] === 'o') { const k = shape.outputs.indexOf(m[3]); return k < 0 ? null : { layer: shape.layers.length + 1, idx: k }; }
    const L = +m[2], k = +m[3];
    if (L >= shape.layers.length || !(k >= 0 && k < shape.layers[L])) return null;
    return { layer: L + 1, idx: k };
  }
  function posRef(shape, layer, idx) {
    if (layer === 0) return 'i:' + shape.inputs[idx];
    if (layer === shape.layers.length + 1) return 'o:' + shape.outputs[idx];
    return 'h' + (layer - 1) + ':' + idx;
  }
  function linkIndex(shape, from, to) {
    const s = shape.sizes ? shape.shape : shape, net = compile(s);
    const a = typeof from === 'string' ? refPos(s, from) : from, b = typeof to === 'string' ? refPos(s, to) : to;
    if (!a || !b || b.layer !== a.layer + 1) return -1;
    return net.wOff[a.layer] + b.idx * net.sizes[a.layer] + a.idx;
  }
  function biasIndex(shape, ref) {
    const net = compile(shape), p = typeof ref === 'string' ? refPos(shape, ref) : ref;
    if (!p || p.layer === 0 || net.bOff[p.layer - 1] < 0) return -1;
    return net.bOff[p.layer - 1] + p.idx;
  }
  function recIndex(shape, ref) {
    const net = compile(shape), p = typeof ref === 'string' ? refPos(shape, ref) : ref;
    if (!p || p.layer === 0 || net.rOff[p.layer - 1] < 0) return -1;
    return net.rOff[p.layer - 1] + p.idx;
  }
  function nodeLabel(shape, ref) {
    const p = typeof ref === 'string' ? refPos(shape, ref) : ref;
    if (!p) return '?';
    if (p.layer === 0) return SENSORS[SKEY[shape.inputs[p.idx]]].label;
    if (p.layer === shape.layers.length + 1) return OUTPUTS[OKEY[shape.outputs[p.idx]]].label;
    return (shape.layers.length > 1 ? 'couche ' + p.layer + ', ' : 'caché ') + (p.idx + 1);
  }

  /* Écrit une liste de liens [de, vers, poids, proportionnel?] dans w (s = force du réglage).
     Les liens impossibles dans cette forme sont ignorés ; renvoie le nombre de liens écrits. */
  function applyLinks(shape, w, links, s) {
    let n = 0;
    for (const L of links) {
      const [f, t, val, scaled] = L;
      let idx;
      if (f === 'b') idx = biasIndex(shape, t);
      else if (f === 'r') idx = recIndex(shape, t);
      else idx = linkIndex(shape, f, t);
      if (idx < 0) continue;
      w[idx] = clamp(scaled === false ? val : val * s, -4, 4); n++;
    }
    return n;
  }

  /* Réflexes : chacun écrit quelques liens à travers ses propres neurones cachés (première couche cachée).
     [de, vers, poids, proportionnel à la force du réglage ?] */
  const REFLEXES = [
    { key: 'chase', label: 'Poursuivre la cible', min: 0, max: 2, step: 0.1, def: 1,
      hint: 'Tourne vers la nourriture, la proie ou la carcasse visée, et fonce quand elle est proche.',
      links: [['i:tgtDir', 'h0:0', 2.2], ['h0:0', 'o:turn', 2.0], ['i:tgtNear', 'h0:1', 2.0], ['h0:1', 'o:move', 1.6]] },
    { key: 'flee', label: 'Fuir le danger', min: 0, max: 2, step: 0.1, def: 1,
      hint: 'Se détourne de ce qui la chasse et accélère quand le danger est proche.',
      links: [['i:thrDir', 'h0:2', 2.0], ['h0:2', 'o:turn', -1.2], ['i:thrNear', 'h0:5', 1.5], ['h0:5', 'o:move', 1.0]] },
    { key: 'walls', label: 'Éviter les murs', min: 0, max: 2, step: 0.1, def: 1,
      hint: 'Tourne pour contourner les murs.',
      links: [['i:wallDir', 'h0:4', 2.0], ['h0:4', 'o:turn', -1.2]] },
    { key: 'drive', label: 'Élan', min: 0, max: 2, step: 0.1, def: 1,
      hint: 'Avance un peu même quand rien n\'est en vue.',
      links: [['i:bias', 'h0:3', 1.0], ['h0:3', 'o:move', 0.8]] },
    { key: 'hunger', label: 'Faim', min: 0, max: 2, step: 0.1, def: 0,
      hint: 'Bouge plus vite quand l\'énergie baisse.',
      links: [['i:energy', 'h0:6', -2.0], ['h0:6', 'o:move', 0.9]] },
    { key: 'thrift', label: 'Économie', min: 0, max: 2, step: 0.1, def: 0,
      hint: 'Ralentit quand elle est bien nourrie, pour garder son énergie.',
      links: [['i:bias', 'h0:7', -0.6, false], ['i:energy', 'h0:7', 1.2, false], ['h0:7', 'o:move', -0.8]] },
    { key: 'social', label: 'Sociabilité', min: -1.5, max: 1.5, step: 0.1, def: 0,
      hint: 'Au-dessus de 0, rejoint ses congénères. En dessous, les évite.',
      links: [['i:allyDir', 'h0:8', 2.0, false], ['h0:8', 'o:turn', 1.2], ['i:allyNear', 'h0:9', 2.0, false], ['h0:9', 'o:move', -0.8]] },
    { key: 'wander', label: 'Errance', min: 0, max: 2, step: 0.1, def: 0,
      hint: 'Zigzague au rythme d\'une horloge interne (utilise les mémoires C et D).',
      // oscillateur sur les mémoires C et D (période d'environ 55 pas, réglée par essais)
      links: [['i:memC', 'h0:10', 1.0, false], ['i:memD', 'h0:11', 1.0, false],
        ['h0:10', 'o:memC', 1.5, false], ['h0:11', 'o:memC', 0.3, false], ['h0:10', 'o:memD', -0.3, false], ['h0:11', 'o:memD', 1.5, false],
        ['i:bias', 'h0:13', 1.0, false], ['h0:13', 'o:memC', 0.02, false], ['h0:10', 'o:turn', 0.6]] },
    { key: 'spin', label: 'Virage permanent', min: -1, max: 1, step: 0.1, def: 0,
      hint: 'Courbe la trajectoire en continu : à gauche ou à droite selon le signe.',
      links: [['i:bias', 'h0:12', 1.0, false], ['h0:12', 'o:turn', 0.8]] },
  ];
  const FOUNDER_REFLEXES = { chase: 1, flee: 1, walls: 1, drive: 1 };
  const reflexDefaults = () => { const r = {}; for (const f of REFLEXES) r[f.key] = f.def; return r; };

  /* Écrit les réflexes dans w (forme d'origine par défaut). Les poids non concernés ne bougent pas.
     Renvoie w ; reflexReport(shape) dit quels réflexes sont possibles dans une forme. */
  function applyReflexes(w, r, shape) {
    const sh = shape || LEGACY_SHAPE;
    for (const f of REFLEXES) {
      const s = r[f.key] === undefined ? f.def : +r[f.key] || 0;
      if (s) applyLinks(sh, w, f.links, s);
    }
    return w;
  }
  function reflexReport(shape) {
    const out = {};
    for (const f of REFLEXES) {
      const missing = f.links.filter(L => (L[0] === 'b' ? biasIndex(shape, L[1]) : L[0] === 'r' ? recIndex(shape, L[1]) : linkIndex(shape, L[0], L[1])) < 0).length;
      out[f.key] = { ok: missing === 0, partial: missing > 0 && missing < f.links.length, missing };
    }
    return out;
  }
  function brainFromReflexes(r, shape) {
    const sh = shape ? normShape(shape) : LEGACY_SHAPE;
    return applyReflexes(new Float32Array(compile(sh).nw), r || {}, sh);
  }

  /* Convertit un ancien cerveau 12-8-4 vers le cerveau actuel (nouveaux poids à 0). */
  const hIn = (j, i) => j * NI + i, oOut = (k, j) => NH * NI + k * NH + j;
  function migrateBrain(a) {
    const w = new Float32Array(NW);
    for (let j = 0; j < OLD_NH; j++) for (let i = 0; i < OLD_NI; i++) w[hIn(j, i)] = a[j * OLD_NI + i];
    for (let k = 0; k < OLD_NO; k++) for (let j = 0; j < OLD_NH; j++) w[oOut(k, j)] = a[OLD_NH * OLD_NI + k * OLD_NH + j];
    return w;
  }
  /* Vérifie un tableau de poids de forme d'origine venu de l'extérieur : renvoie un Float32Array sûr, ou null. */
  function sanitizeBrain(a) {
    if (!a || typeof a.length !== 'number' || (a.length !== NW && a.length !== OLD_NW)) return null;
    const src = a.length === OLD_NW ? migrateBrain(a) : Float32Array.from(a);
    for (let i = 0; i < NW; i++) { if (!Number.isFinite(src[i])) return null; src[i] = clamp(src[i], -4, 4); }
    return src;
  }
  /* Corps venu de l'extérieur : seulement les clés connues, bornées. */
  function sanitizeBody(b) {
    if (!b || typeof b !== 'object') return null;
    const out = {}; let n = 0;
    for (const g of BODY) if (Number.isFinite(+b[g.key]) && b[g.key] !== null && b[g.key] !== '') { out[g.key] = clamp(+b[g.key], g.lo, g.hi); n++; }
    return n ? out : null;
  }
  /* Cerveau complet venu de l'extérieur. Accepte :
     - un tableau de poids de forme d'origine (ou 12-8-4) ;
     - un objet { shape?, w, body? } (shape absente = forme d'origine).
     Renvoie { shape, w: Float32Array, body } normalisé, ou null. */
  function sanitizeSpec(o) {
    if (!o) return null;
    if (typeof o.length === 'number') { const w = sanitizeBrain(o); return w ? { shape: LEGACY_SHAPE, w, body: null } : null; }
    if (typeof o !== 'object') return null;
    const shape = o.shape ? normShape(o.shape) : LEGACY_SHAPE;
    if (!shape) return null;
    const net = compile(shape);
    if (!o.w || typeof o.w.length !== 'number') return null;
    let w;
    if (net.legacy && o.w.length === OLD_NW) w = migrateBrain(o.w);
    else if (o.w.length === net.nw) w = Float32Array.from(o.w);
    else return null;
    for (let i = 0; i < w.length; i++) { if (!Number.isFinite(w[i])) return null; w[i] = clamp(w[i], -4, 4); }
    return { shape: net.shape, w, body: sanitizeBody(o.body) };
  }
  /* Nouveau cerveau d'une forme : poids à 0, ou tirés au hasard (sigma) avec rnd() dans [0,1). */
  function makeBrain(shape, sigma, rnd) {
    const sh = normShape(shape || LEGACY_SHAPE); if (!sh) return null;
    const net = compile(sh), w = new Float32Array(net.nw);
    if (sigma) { const r = rnd || Math.random; for (let i = 0; i < w.length; i++) { let u = 0; while (u === 0) u = r(); w[i] = clamp(Math.sqrt(-2 * Math.log(u)) * Math.cos(6.2832 * r()) * sigma, -4, 4); } }
    return { shape: net.shape, w, body: null };
  }
  /* Change la forme d'un cerveau en gardant tout ce qui peut l'être :
     entrées et sorties retrouvées par leur clé, neurones cachés par leur numéro dans chaque couche. */
  function reshapeBrain(brain, newShape) {
    const src = sanitizeSpec(brain), sh = normShape(newShape);
    if (!src || !sh) return null;
    const A = compile(src.shape), B = compile(sh), w = new Float32Array(B.nw);
    // correspondance des neurones de chaque couche de B vers A (-1 = nouveau)
    const map = [];
    for (let L = 0; L < B.sizes.length; L++) {
      const m = new Int32Array(B.sizes[L]).fill(-1);
      if (L === 0) sh.inputs.forEach((k, i) => { m[i] = src.shape.inputs.indexOf(k); });
      else if (L === B.sizes.length - 1) { if (A.sizes.length >= 2) sh.outputs.forEach((k, i) => { m[i] = src.shape.outputs.indexOf(k); }); }
      else if (L < A.sizes.length - 1) for (let i = 0; i < B.sizes[L]; i++) m[i] = i < A.sizes[L] ? i : -1;
      map.push(m);
    }
    // la couche de sortie de B correspond à celle de A ; les couches cachées par position
    const aLayerOf = L => (L === B.sizes.length - 1 ? A.sizes.length - 1 : L === 0 ? 0 : (L < A.sizes.length - 1 ? L : -1));
    for (let L = 0; L < B.nL; L++) {
      const la = aLayerOf(L), lb = aLayerOf(L + 1);
      const mapOut = map[L + 1];
      for (let j = 0; j < B.sizes[L + 1]; j++) {
        const ja = mapOut[j];
        if (ja >= 0 && lb > 0) {
          if (B.bOff[L] >= 0 && A.bOff[lb - 1] >= 0) w[B.bOff[L] + j] = src.w[A.bOff[lb - 1] + ja];
          if (B.rOff[L] >= 0 && A.rOff[lb - 1] >= 0) w[B.rOff[L] + j] = src.w[A.rOff[lb - 1] + ja];
        }
        if (la < 0 || lb !== la + 1 || ja < 0) continue;
        for (let i = 0; i < B.sizes[L]; i++) {
          const ia = map[L][i];
          if (ia >= 0) w[B.wOff[L] + j * B.sizes[L] + i] = src.w[A.wOff[la] + ja * A.sizes[la] + ia];
        }
      }
    }
    return { shape: B.shape, w, body: src.body };
  }
  /* Calcule un cerveau hors de toute simulation : inputs = valeurs des entrées (dans l'ordre de shape.inputs).
     state (facultatif) = couches précédentes, pour le rebouclage. Renvoie toutes les couches. */
  function evalBrain(brain, inputs, state) {
    const b = sanitizeSpec(brain); if (!b) return null;
    const net = compile(b.shape), layers = state && state.length === net.sizes.length ? state : newLayers(net);
    for (let i = 0; i < net.sizes[0]; i++) layers[0][i] = +inputs[i] || 0;
    forward(net, b.w, layers);
    return layers;
  }

  function lineName(lin) {
    const n = lin * 7919;
    const s = SYL[n % SYL.length] + SYL[Math.floor(n / SYL.length) % SYL.length];
    return s[0].toUpperCase() + s.slice(1);
  }

  class Sim {
    constructor(seed) {
      this.params = {
        foodRate: 0.6, mut: 0.12, maxPop: 650, maxFood: 700, predCost: 1.2,
        immigration: true, seasons: true, fertile: true, scavengers: true, bodyEvo: false,
      };
      this.reset(seed);
    }

    // ---------- hasard reproductible (mulberry32) ----------
    rand() {
      let t = (this.rs = (this.rs + 0x6D2B79F5) | 0);
      t = Math.imul(t ^ (t >>> 15), 1 | t);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    gauss() {
      let u = 0;
      while (u === 0) u = this.rand();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.rand());
    }

    reset(seed) {
      this.seed = Number.isFinite(+seed) && seed !== null && seed !== '' ? (Math.floor(+seed) >>> 0) : Math.floor(Math.random() * 1e9);
      this.rs = this.seed | 0;
      this.t = 0; this.nextId = 1; this.maxGen = 0;
      this.cs = []; this.food = []; this.meat = []; this.obs = []; this.zones = [];
      this.hist = []; this.histLong = []; this.events = [];
      this.births = 0; this.deaths = 0;
      this.archive = new Map(); this.lins = new Map();
      this.lastN = [0, 0, 0]; this.lastTop = 0; this.lastSeason = -1;
      this.makeGrids();
      for (let i = 0; i < 3; i++) this.addZone(this.rand() * W, this.rand() * H, 110 + this.rand() * 60);
      for (let i = 0; i < 90; i++) this.spawn(HERB);
      for (let i = 0; i < 7; i++) this.spawn(PRED);
      if (this.params.scavengers) for (let i = 0; i < 8; i++) this.spawn(SCAV);
      for (let i = 0; i < 300; i++) this.addFood();
      this.log('info', `Nouveau monde (graine ${this.seed}).`);
    }

    makeGrids() {
      const mk = () => { const g = new Array(COLS * ROWS); for (let i = 0; i < g.length; i++) g[i] = []; return g; };
      this.gS = [mk(), mk(), mk()]; this.gF = mk(); this.gM = mk();
    }

    log(kind, text) {
      this.events.push({ t: this.t, kind, text });
      if (this.events.length > 60) this.events.shift();
    }

    // ---------- monde ----------
    addFood(x, y) {
      if (this.food.length >= this.params.maxFood) return;
      if (x === undefined) {
        if (this.params.fertile && this.zones.length && this.rand() < 0.65) {
          const z = this.zones[Math.floor(this.rand() * this.zones.length)];
          const a = this.rand() * 6.2832, d = Math.sqrt(this.rand()) * z.r;
          x = z.x + Math.cos(a) * d; y = z.y + Math.sin(a) * d;
        } else { x = this.rand() * W; y = this.rand() * H; }
      }
      this.food.push({ x: mod(x, W), y: mod(y, H), dead: false });
    }
    addMeat(x, y, e) {
      if (this.meat.length >= 300) return;
      this.meat.push({ x: mod(x, W), y: mod(y, H), e, dead: false });
    }
    addObstacle(x, y, r) { this.obs.push({ x: mod(x, W), y: mod(y, H), r }); }
    addZone(x, y, r) {
      const a = this.rand() * 6.2832;
      this.zones.push({ x: mod(x, W), y: mod(y, H), r, vx: Math.cos(a) * 0.04, vy: Math.sin(a) * 0.04 });
      if (this.zones.length > 12) this.zones.shift();
    }
    erase(x, y, r) {
      const far = (o, m) => Math.hypot(wrap(o.x - x, W), wrap(o.y - y, H)) > m;
      this.obs = this.obs.filter(o => far(o, o.r + r * 0.4));
      this.food = this.food.filter(f => far(f, r));
      this.meat = this.meat.filter(f => far(f, r));
      this.zones = this.zones.filter(z => far(z, r + z.r * 0.3));
    }

    // ---------- créatures ----------
    /* Fondateur : cerveau aléatoire avec un léger instinct (viser, fuir, éviter les murs). */
    seedBrain() {
      const w = new Float32Array(NW);
      // les poids du cerveau d'origine (12-8-4) sont tirés comme avant ; les nouveaux, plus petits, pour ne pas brouiller l'instinct
      for (let j = 0; j < NH; j++) for (let i = 0; i < NI; i++) w[j * NI + i] = this.gauss() * (i < OLD_NI && j < OLD_NH ? 0.35 : 0.15);
      for (let k = 0; k < NO; k++) for (let j = 0; j < NH; j++) w[NH * NI + k * NH + j] = this.gauss() * (k < OLD_NO && j < OLD_NH ? 0.35 : 0.15);
      applyReflexes(w, FOUNDER_REFLEXES);   // l'instinct des fondateurs = les réflexes par défaut
      return w;
    }
    seedGenes(sp) {
      return {
        speed: (sp === SCAV ? 1.1 : 1.3) + this.rand() * 0.6,
        vision: (sp === SCAV ? 120 : 90) + this.rand() * 60,
        size: 4 + this.rand() * 2,
        repro: 0.9 + this.rand() * 0.2,
        hue: this.rand() * 40 - 20,
        turn: BODY_DEF.turn, fov: BODY_DEF.fov,
      };
    }

    /* net : forme compilée (LEGACY_NET par défaut). Couches de neurones : c.layers[0] = entrées … dernier = sorties. */
    make(sp, x, y, g, w, gen, energy, pid, lin, net) {
      const id = this.nextId++;
      if (!lin) lin = id;
      net = net || LEGACY_NET;
      if (g.turn === undefined) g.turn = BODY_DEF.turn;
      if (g.fov === undefined) g.fov = BODY_DEF.fov;
      let L = this.lins.get(lin);
      if (!L) { L = { lin, sp, name: lineName(lin), alive: 0, total: 0, hue: g.hue, since: this.t }; this.lins.set(lin, L); }
      L.alive++; L.total++;
      const layers = newLayers(net);
      const c = {
        id, pid, lin, name: L.name + '-' + id, sp, x: mod(x, W), y: mod(y, H), a: this.rand() * 6.2832, g, w, net, gen, energy,
        age: 0, born: this.t, dead: false, kids: 0, eaten: 0, digest: 0,
        layers, inp: layers[0], hid: net.nL > 1 ? layers[1] : EMPTY, out: layers[layers.length - 1],
        mem: new Float32Array(8), signal: 0, prevE: energy, turnNow: 0, touch: 0, force: null,
        tx: 0, ty: 0, hasT: false, thx: 0, thy: 0, hasThr: false, speedNow: 0,
      };
      if (gen > this.maxGen) {
        this.maxGen = gen;
        if (gen % 25 === 0) this.log('record', `Génération ${gen} atteinte (${SPECIES[sp].plural.toLowerCase()}).`);
      }
      this.archive.set(id, { id, pid, name: c.name, gen, kids: 0, born: this.t, died: null });
      if (this.archive.size > 30000) {
        let n = 0;
        for (const k of this.archive.keys()) { if (n++ > 2000) break; this.archive.delete(k); }
      }
      return c;
    }

    /* Dépose une créature. `brain` (facultatif) : tableau de poids de forme d'origine, ou cerveau { shape, w, body }
       (voir sanitizeSpec) ; sinon cerveau de fondateur. Un cerveau invalide est ignoré (cerveau de fondateur). */
    spawn(sp, x, y, brain) {
      const spec = brain ? sanitizeSpec(brain) : null;
      const g = this.seedGenes(sp);
      if (spec && spec.body) Object.assign(g, spec.body);
      const c = this.make(sp, x === undefined ? this.rand() * W : x, y === undefined ? this.rand() * H : y,
        g, spec ? spec.w : this.seedBrain(), 0, 100, 0, 0, spec ? compile(spec.shape) : LEGACY_NET);
      this.cs.push(c);
      return c;
    }

    clone(p, x, y) {
      const c = this.make(p.sp, x === undefined ? p.x + 10 : x, y === undefined ? p.y : y,
        Object.assign({}, p.g), new Float32Array(p.w), p.gen, 100, p.pid, p.lin, p.net);
      this.cs.push(c);
      return c;
    }
    /* Cerveau d'une créature au format échangeable { shape, w, body }. */
    brainOf(c) {
      const body = {}; for (const g of BODY) body[g.key] = r4(c.g[g.key]);
      return { shape: c.net.shape, w: Float32Array.from(c.w), body };
    }

    /* Mort : met à jour la lignée et l'archive, laisse une carcasse si demandé. */
    die(c, carcass) {
      if (c.dead) return;
      c.dead = true; this.deaths++;
      const L = this.lins.get(c.lin); if (L) L.alive--;
      const rec = this.archive.get(c.id); if (rec) { rec.died = this.t; rec.kids = c.kids; }
      if (carcass) {
        if (this.params.scavengers) this.addMeat(c.x, c.y, 25 + c.g.size * 4);
        else if (this.rand() < 0.6) this.addFood(c.x, c.y);
      }
    }
    kill(c) {
      this.die(c, true);
      this.cs = this.cs.filter(o => !o.dead);
    }

    /* Reproduction : sexuée si un partenaire proche existe (croisement), sinon clonale. Puis mutation. */
    reproduce(p, mate) {
      const m = this.params.mut, net = p.net, nw = net.nw, nOf = net.neuronOf;
      if (mate && mate.net !== net) mate = null;      // formes différentes : pas de croisement possible, reproduction clonale
      const w = new Float32Array(nw);
      for (let i = 0; i < nw; i++) {
        // croisement par neurone : les poids d'un même neurone viennent du même parent
        const neuron = nOf[i];
        const src = mate && ((neuron * 2654435761 + p.id + mate.id) >>> 0) % 2 ? mate.w : p.w;
        // mutation à deux échelles : surtout de petits réglages fins, parfois un grand saut
        let v = src[i];
        if (this.rand() < m) v += this.gauss() * (this.rand() < 0.75 ? 0.12 : 0.5);
        w[i] = v > 4 ? 4 : v < -4 ? -4 : v;
      }
      const pick = k => (mate && this.rand() < 0.5 ? mate.g[k] : p.g[k]);
      const mg = (k, lo, hi, s) => clamp(pick(k) * (1 + (this.rand() < m * 2 ? this.gauss() * s : 0)), lo, hi);
      const g = {
        speed: mg('speed', 0.6, 3.6, 0.12),
        vision: mg('vision', 35, 240, 0.12),
        size: mg('size', 2.5, 10, 0.1),
        repro: mg('repro', 0.7, 1.4, 0.08),
        hue: clamp(pick('hue') + (this.rand() < m * 2 ? this.gauss() * 8 : 0), -40, 40),
        turn: pick('turn'), fov: pick('fov'),
      };
      if (this.params.bodyEvo) { g.turn = mg('turn', 0.08, 0.6, 0.1); g.fov = mg('fov', 60, 360, 0.1); }
      const half = p.energy / 2;
      p.energy = half; p.kids++;
      const rec = this.archive.get(p.id); if (rec) rec.kids = p.kids;
      const a = this.rand() * 6.2832;
      this.births++;
      return this.make(p.sp, p.x + Math.cos(a) * 8, p.y + Math.sin(a) * 8, g, w, p.gen + 1, half, p.id, p.lin, net);
    }

    // ---------- perception ----------
    /* Objet le plus proche dans le rayon r. Si cone (cos du demi-angle de vue) est donné avec l'angle a,
       seuls les objets dans ce cône comptent (champ de vision réduit). */
    nearest(grid, x, y, r, self, a, cone) {
      const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
      const y0 = Math.floor((y - r) / CELL), y1 = Math.floor((y + r) / CELL);
      const useCone = cone !== undefined && cone > -1, ca = useCone ? Math.cos(a) : 0, sa = useCone ? Math.sin(a) : 0;
      let best = null, bd = r * r;
      for (let cy = y0; cy <= y1; cy++) {
        const row = mod(cy, ROWS) * COLS;
        for (let cx = x0; cx <= x1; cx++) {
          const cell = grid[row + mod(cx, COLS)];
          for (let k = 0; k < cell.length; k++) {
            const o = cell[k];
            if (o === self || o.dead) continue;
            const dx = wrap(o.x - x, W), dy = wrap(o.y - y, H);
            const d = dx * dx + dy * dy;
            if (d < bd) {
              if (useCone && d > 1e-6 && (dx * ca + dy * sa) / Math.sqrt(d) < cone) continue;
              bd = d; best = o;
            }
          }
        }
      }
      return best ? { o: best, d: Math.sqrt(bd) } : null;
    }
    /* Nombre d'objets dans le rayon (et le cône), plafonné à cap. */
    count(grid, x, y, r, self, a, cone, cap) {
      const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
      const y0 = Math.floor((y - r) / CELL), y1 = Math.floor((y + r) / CELL);
      const useCone = cone > -1, ca = Math.cos(a), sa = Math.sin(a), r2 = r * r;
      let n = 0;
      for (let cy = y0; cy <= y1; cy++) {
        const row = mod(cy, ROWS) * COLS;
        for (let cx = x0; cx <= x1; cx++) {
          const cell = grid[row + mod(cx, COLS)];
          for (let k = 0; k < cell.length; k++) {
            const o = cell[k];
            if (o === self || o.dead) continue;
            const dx = wrap(o.x - x, W), dy = wrap(o.y - y, H), d = dx * dx + dy * dy;
            if (d > r2) continue;
            if (useCone && d > 1e-6 && (dx * ca + dy * sa) / Math.sqrt(d) < cone) continue;
            if (++n >= cap) return n;
          }
        }
      }
      return n;
    }
    fill(grid, arr) {
      for (let i = 0; i < grid.length; i++) grid[i].length = 0;
      for (let i = 0; i < arr.length; i++) {
        const o = arr[i];
        if (o.dead) continue;
        grid[(Math.floor(o.y / CELL) % ROWS) * COLS + (Math.floor(o.x / CELL) % COLS)].push(o);
      }
    }

    /* Capteurs ajoutés avec l'atelier : calculés seulement pour les cerveaux qui en ont besoin. */
    sense(c, sv, need, tgt, ally, vis, ang, cone, rel) {
      const mem = c.mem;
      sv[18] = mem[4]; sv[19] = mem[5]; sv[20] = mem[6]; sv[21] = mem[7];
      sv[22] = this.rand() * 2 - 1;
      sv[23] = Math.sin(this.t * 6.2832 / 240);
      sv[24] = Math.sin(this.t * 6.2832 / 30);
      sv[25] = (c.a > Math.PI ? c.a - 6.2832 : c.a) / Math.PI;
      sv[26] = c.x / W * 2 - 1; sv[27] = c.y / H * 2 - 1;
      sv[28] = clamp((c.energy - c.prevE) / 10, -1, 1);
      sv[29] = c.turnNow;
      sv[30] = tgt ? Math.cos(sv[0] * Math.PI) : 0;
      if (need.counts) {
        const tg = c.sp === HERB ? this.gF : c.sp === SCAV ? this.gM : this.gS[HERB];
        sv[31] = this.count(tg, c.x, c.y, vis, c, ang, cone, 10) / 10;
        sv[32] = this.count(this.gS[c.sp], c.x, c.y, vis, c, ang, cone, 8) / 8;
        sv[33] = c.sp === PRED ? 0 : this.count(this.gS[PRED], c.x, c.y, vis, c, ang, cone, 4) / 4;
      }
      sv[34] = need.signal && ally ? ally.o.signal : 0;
      if (need.zone) {
        let bz = null, bd = 1e9;
        for (const z of this.zones) { const d = Math.hypot(wrap(z.x - c.x, W), wrap(z.y - c.y, H)) - z.r; if (d < bd) { bd = d; bz = z; } }
        sv[35] = bz && bd > 0 ? rel(bz.x, bz.y) : 0;
        sv[36] = bz ? (bd <= 0 ? 1 : Math.max(0, 1 - bd / 400)) : 0;
      }
      if (need.plant) {
        const p = c.sp === HERB ? tgt : this.nearest(this.gF, c.x, c.y, vis, c, ang, cone);
        sv[37] = p ? rel(p.o.x, p.o.y) : 0; sv[38] = p ? 1 - p.d / vis : 0;
      }
      if (need.meat) {
        const m = c.sp === SCAV ? tgt : this.nearest(this.gM, c.x, c.y, vis, c, ang, cone);
        sv[39] = m ? rel(m.o.x, m.o.y) : 0; sv[40] = m ? 1 - m.d / vis : 0;
      }
      sv[41] = c.touch;
      sv[42] = Math.min(c.kids / 10, 1);
    }

    season() {
      if (!this.params.seasons) return { phase: 0, factor: 1, name: null };
      const phase = (this.t % SEASON_LEN) / SEASON_LEN;
      return { phase, factor: 1 + 0.6 * Math.sin(2 * Math.PI * (phase - 0.125)), name: SEASON_NAMES[Math.floor(phase * 4)] };
    }

    // ---------- un pas de simulation ----------
    tick() {
      const P = this.params;
      this.t++;

      // saisons et pousse
      const se = this.season();
      if (se.name) {
        const q = Math.floor(se.phase * 4);
        if (q !== this.lastSeason) {
          if (this.lastSeason >= 0) this.log('info', ['Le printemps arrive.', "L'été arrive.", "L'automne arrive.", "L'hiver arrive."][q]);
          this.lastSeason = q;
        }
      }
      let fr = P.foodRate * se.factor;
      while (fr > 0) { if (this.rand() < fr) this.addFood(); fr -= 1; }
      for (const z of this.zones) { z.x = mod(z.x + z.vx, W); z.y = mod(z.y + z.vy, H); }

      // carcasses qui se décomposent (et nourrissent le sol)
      for (const m of this.meat) {
        m.e -= 0.03;
        if (m.e < 4 && !m.dead) { m.dead = true; if (this.rand() < 0.5) this.addFood(m.x, m.y); }
      }
      if (!P.scavengers) for (const c of this.cs) if (c.sp === SCAV) this.die(c, false);

      const bySp = [[], [], []];
      for (const c of this.cs) if (!c.dead) bySp[c.sp].push(c);
      for (let s = 0; s < 3; s++) this.fill(this.gS[s], bySp[s]);
      this.fill(this.gF, this.food); this.fill(this.gM, this.meat);

      const born = [];
      const crowd = this.cs.length >= P.maxPop;

      for (const c of this.cs) {
        if (c.dead) continue;
        const sp = c.sp, S = SP[sp], vis = c.g.vision, net = c.net, sv = SV;
        // champ de vision : cos du demi-angle (-2 = tout autour, pas de filtre)
        const cone = c.g.fov >= 359.5 ? -2 : Math.cos(c.g.fov * Math.PI / 360), ang = c.a;

        // --- perception ---
        let tgt;
        if (sp === HERB) tgt = this.nearest(this.gF, c.x, c.y, vis, c, ang, cone);
        else if (sp === SCAV) tgt = this.nearest(this.gM, c.x, c.y, vis, c, ang, cone);
        else {
          const a = this.nearest(this.gS[HERB], c.x, c.y, vis, c, ang, cone), b = this.nearest(this.gS[SCAV], c.x, c.y, vis, c, ang, cone);
          // les herbivores sont la proie préférée ; un charognard n'est visé que faute d'herbivore en vue
          tgt = a || b;
        }
        const thr = sp === PRED ? null : this.nearest(this.gS[PRED], c.x, c.y, vis, c, ang, cone);
        const ally = this.nearest(this.gS[sp], c.x, c.y, vis * 0.6, c, ang, cone);
        let oa = 0, op = 0, od = vis;
        for (const ob of this.obs) {
          const dx = wrap(ob.x - c.x, W), dy = wrap(ob.y - c.y, H);
          const d = Math.sqrt(dx * dx + dy * dy) - ob.r;
          if (d < od) { od = d; oa = Math.atan2(dy, dx); }
        }
        if (od < vis) op = 1 - Math.max(od, 0) / vis;

        const rel = (ox, oy) => {
          let r = Math.atan2(wrap(oy - c.y, H), wrap(ox - c.x, W)) - c.a;
          return Math.atan2(Math.sin(r), Math.cos(r)) / Math.PI;
        };
        sv[0] = tgt ? rel(tgt.o.x, tgt.o.y) : 0;
        sv[1] = tgt ? 1 - tgt.d / vis : 0;
        sv[2] = thr ? rel(thr.o.x, thr.o.y) : 0;
        sv[3] = thr ? 1 - thr.d / vis : 0;
        if (op > 0) { const r = oa - c.a; sv[4] = Math.atan2(Math.sin(r), Math.cos(r)) / Math.PI; } else sv[4] = 0;
        sv[5] = op;
        sv[6] = ally ? rel(ally.o.x, ally.o.y) : 0;
        sv[7] = ally ? 1 - ally.d / (vis * 0.6) : 0;
        sv[8] = clamp(c.energy / 150, 0, 1.5) - 0.5;
        const mem = c.mem;
        sv[9] = mem[0]; sv[10] = mem[1];
        sv[11] = 1;
        sv[12] = mem[2]; sv[13] = mem[3];
        sv[14] = c.digest / DIGEST;                                   // en train de digérer (0 à 1)
        sv[15] = c.age / S.maxAge * 2 - 1;                            // âge : -1 (jeune) à +1 (vieux)
        sv[16] = se.factor - 1;                                       // saison : pousse plus ou moins forte
        sv[17] = c.speedNow / (c.g.speed * S.speedMul) * 2 - 1;       // vitesse du pas précédent
        if (net.need.extra) this.sense(c, sv, net.need, tgt, ally, vis, ang, cone, rel);
        c.hasT = !!tgt; if (tgt) { c.tx = tgt.o.x; c.ty = tgt.o.y; }
        c.hasThr = !!thr; if (thr) { c.thx = thr.o.x; c.thy = thr.o.y; }

        // --- cerveau ---
        const layers = c.layers, inp = layers[0], sIdx = net.sIdx, nIn = sIdx.length;
        if (net.legacy) for (let i = 0; i < NI; i++) inp[i] = sv[i];
        else for (let i = 0; i < nIn; i++) inp[i] = sv[sIdx[i]];
        if (c.force) { const f = c.force; for (let i = 0; i < nIn && i < f.length; i++) if (f[i] === f[i]) inp[i] = f[i]; }   // entrées forcées (débogueur)
        forward(net, c.w, layers);
        const out = c.out;
        for (let q = 0; q < 8; q++) { const k = net.mem[q]; if (k >= 0) { const v = out[k]; mem[q] = v > 1 ? 1 : v < -1 ? -1 : v; } }
        if (net.oSignal >= 0) c.signal = clamp(out[net.oSignal], -1, 1);

        // --- mouvement ---
        const turn = net.oTurn >= 0 ? clamp(out[net.oTurn], -1, 1) : 0;
        c.turnNow = turn;
        c.a += turn * c.g.turn;
        if (c.a > 6.2832) c.a -= 6.2832; else if (c.a < 0) c.a += 6.2832;
        const mv = net.oMove >= 0 ? clamp(out[net.oMove], -1, 1) : 0;
        const sprint = net.oSprint >= 0 ? clamp(out[net.oSprint], 0, 1) : 0;
        const spd = (mv * 0.5 + 0.5) * c.g.speed * S.speedMul * (c.digest > 0 ? 0.7 : 1) * (1 + 0.8 * sprint);
        c.speedNow = spd;
        c.x = mod(c.x + Math.cos(c.a) * spd, W);
        c.y = mod(c.y + Math.sin(c.a) * spd, H);
        c.touch = 0;
        for (const ob of this.obs) {
          const dx = wrap(c.x - ob.x, W), dy = wrap(c.y - ob.y, H);
          const d = Math.sqrt(dx * dx + dy * dy), min = ob.r + c.g.size;
          if (d < min) {
            const k = d > 0.001 ? min / d : 1;
            c.x = mod(ob.x + (d > 0.001 ? dx * k : min), W);
            c.y = mod(ob.y + (d > 0.001 ? dy * k : 0), H);
            c.touch = 1;
          }
        }

        // --- métabolisme ---
        const mult = sp === PRED ? P.predCost : S.cost;
        c.prevE = c.energy;
        c.energy -= (0.03 + 0.012 * spd * spd * (c.g.size / 5) + 0.0006 * vis + 0.008 * c.g.size + 0.03 * sprint * sprint) * mult;
        c.age++;
        if (c.digest > 0) c.digest--;

        // --- manger ---
        if (tgt && !tgt.o.dead && tgt.d < c.g.size + 4) {
          if (sp === HERB) { tgt.o.dead = true; c.energy += S.gain; c.eaten++; }
          else if (sp === SCAV) { tgt.o.dead = true; c.energy += tgt.o.e; c.eaten++; }
          else if (c.digest === 0 && tgt.o.sp === SCAV && this.rand() > 0.25) {
            c.digest = 30;   // carapace : l'attaque échoue, le prédateur doit reprendre son souffle
          } else if (c.digest === 0) {
            this.die(tgt.o, false);
            c.energy += S.gain; c.eaten++; c.digest = DIGEST;
            if (P.scavengers) this.addMeat(tgt.o.x, tgt.o.y, 30);
          }
          if (c.energy > MAX_ENERGY) c.energy = MAX_ENERGY;
        }

        // --- mort / naissance ---
        if (c.energy <= 0 || c.age > S.maxAge) this.die(c, true);
        else if (c.energy > S.reproAt * c.g.repro && !crowd) {
          const mate = this.nearest(this.gS[sp], c.x, c.y, 50, c);
          born.push(this.reproduce(c, mate && mate.o.energy > 50 ? mate.o : null));
        }
      }

      // nettoyage
      this.cs = this.cs.filter(c => !c.dead).concat(born);
      this.food = this.food.filter(f => !f.dead);
      this.meat = this.meat.filter(f => !f.dead);

      const n = [0, 0, 0];
      for (const c of this.cs) n[c.sp]++;

      // immigration (évite l'extinction totale)
      if (P.immigration) {
        if (n[HERB] < 14) { for (let i = 0; i < 6; i++) this.spawn(HERB); n[HERB] += 6; }
        if (n[PRED] < 2 && n[HERB] > 60 && this.t % 500 === 0) { this.spawn(PRED); this.spawn(PRED); n[PRED] += 2; this.log('info', 'Deux prédateurs fondateurs arrivent.'); }
        if (P.scavengers && n[SCAV] < 2 && this.t % 700 === 0) { this.spawn(SCAV); this.spawn(SCAV); n[SCAV] += 2; this.log('info', 'Deux charognards fondateurs arrivent.'); }
      }

      // événements : extinctions, lignée dominante
      for (let s = 0; s < 3; s++) {
        if (this.lastN[s] > 0 && n[s] === 0) this.log('extinct', `Les ${SPECIES[s].plural.toLowerCase()} se sont éteints.`);
        this.lastN[s] = n[s];
      }
      if (this.t % 600 === 0) {
        const top = this.lineages(1)[0];
        if (top && top.lin !== this.lastTop && top.alive >= 20) {
          this.log('lineage', `La lignée ${top.name} (${SPECIES[top.sp].plural.toLowerCase()}) domine avec ${top.alive} vivants.`);
          this.lastTop = top.lin;
        }
      }
      if (this.t % 6000 === 0) for (const [k, L] of this.lins) if (L.alive <= 0) this.lins.delete(k);

      if (this.t % 20 === 0) this.record(this.hist, se);
      if (this.t % 400 === 0) this.record(this.histLong, se);
    }

    // ---------- statistiques ----------
    stats(sp) {
      let n = 0, s = 0, v = 0, z = 0, r = 0, h = 0, e = 0, a = 0, gen = 0;
      for (const c of this.cs) if (c.sp === sp) {
        n++; s += c.g.speed; v += c.g.vision; z += c.g.size; r += c.g.repro; h += c.g.hue; e += c.energy; a += c.age;
        if (c.gen > gen) gen = c.gen;
      }
      if (!n) return { n: 0, speed: 0, vision: 0, size: 0, repro: 0, hue: 0, energy: 0, age: 0, gen: 0 };
      return { n, speed: s / n, vision: v / n, size: z / n, repro: r / n, hue: h / n, energy: e / n, age: a / n, gen };
    }
    record(arr, se) {
      arr.push({ t: this.t, food: this.food.length, meat: this.meat.length, season: se.factor, sp: [this.stats(0), this.stats(1), this.stats(2)] });
      if (arr.length > 600) arr.shift();
    }
    geneValues(sp, key) { const r = []; for (const c of this.cs) if (c.sp === sp) r.push(c.g[key]); return r; }
    lineages(n = 6) {
      const r = [];
      for (const L of this.lins.values()) if (L.alive > 0) r.push(Object.assign({}, L));
      r.sort((a, b) => b.alive - a.alive || a.since - b.since);
      return r.slice(0, n);
    }
    champion(sp, lin) {
      let best = null;
      for (const c of this.cs) {
        if (c.sp !== sp || (lin && c.lin !== lin)) continue;
        if (!best || c.kids > best.kids || (c.kids === best.kids && c.age > best.age)) best = c;
      }
      return best;
    }
    byId(id) { for (const c of this.cs) if (c.id === id) return c; return null; }
    ancestors(c, max = 10) {
      const r = [];
      let pid = c.pid;
      while (pid && r.length < max) {
        const a = this.archive.get(pid);
        if (!a) break;
        r.push({ id: a.id, name: a.name, gen: a.gen, kids: a.kids, born: a.born, died: a.died, alive: a.died === null && !!this.byId(a.id) });
        pid = a.pid;
      }
      return r;
    }
    pick(x, y, r) {
      let best = null, bd = r * r;
      for (const c of this.cs) {
        const dx = wrap(c.x - x, W), dy = wrap(c.y - y, H), d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = c; }
      }
      return best;
    }

    // ---------- sauvegarde ----------
    serialize() {
      const cr = c => {
        const o = {
          id: c.id, pid: c.pid, lin: c.lin, sp: c.sp, x: r4(c.x), y: r4(c.y), a: r4(c.a), gen: c.gen, energy: r4(c.energy),
          age: c.age, born: c.born, kids: c.kids, eaten: c.eaten, digest: c.digest,
          g: { speed: r4(c.g.speed), vision: r4(c.g.vision), size: r4(c.g.size), repro: r4(c.g.repro), hue: r4(c.g.hue) },
          w: Array.from(c.w, r4), m: Array.from(c.mem, r4),
        };
        if (c.g.turn !== BODY_DEF.turn) o.g.turn = r4(c.g.turn);
        if (c.g.fov !== BODY_DEF.fov) o.g.fov = r4(c.g.fov);
        if (!c.net.legacy) o.bs = c.net.shape;      // forme du cerveau (absente = forme d'origine)
        return o;
      };
      const lins = [];
      for (const L of this.lins.values()) if (L.alive > 0) lins.push(L);
      const arch = [];
      // archive limitée aux ancêtres des vivants (pour garder la généalogie)
      const seen = new Set();
      for (const c of this.cs) {
        let pid = c.pid, k = 0;
        while (pid && !seen.has(pid) && k++ < 12) { const a = this.archive.get(pid); if (!a) break; seen.add(pid); arch.push(a); pid = a.pid; }
      }
      return {
        app: 'petri', version: VERSION, seed: this.seed, rs: this.rs, t: this.t, nextId: this.nextId, maxGen: this.maxGen,
        births: this.births, deaths: this.deaths, params: Object.assign({}, this.params),
        cs: this.cs.map(cr), food: this.food.map(f => [r4(f.x), r4(f.y)]), meat: this.meat.map(m => [r4(m.x), r4(m.y), r4(m.e)]),
        obs: this.obs.map(o => Object.assign({}, o)), zones: this.zones.map(z => Object.assign({}, z)),
        hist: this.hist, histLong: this.histLong, events: this.events, lins, archive: arch,
      };
    }
    load(o) {
      if (!o || o.app !== 'petri' || o.version !== VERSION || !Array.isArray(o.cs)) throw new Error('Fichier non reconnu : ce n\'est pas un monde Pétri version 2.');
      const num = v => { if (!Number.isFinite(v)) throw new Error('Monde corrompu : valeur numérique invalide.'); return v; };
      const cs = o.cs.map(c => {
        if (!Array.isArray(c.w) || ![0, 1, 2].includes(c.sp)) throw new Error('Monde corrompu : créature invalide.');
        // ancien cerveau 12-8-4 : sanitizeSpec recopie ses poids, les nouveaux neurones restent à 0 (comportement identique au départ)
        const spec = sanitizeSpec(c.bs ? { shape: c.bs, w: c.w } : c.w);
        if (!spec) throw new Error('Monde corrompu : cerveau invalide.');
        const net = compile(spec.shape), layers = newLayers(net);
        const mem = new Float32Array(8); if (Array.isArray(c.m)) for (let q = 0; q < 8 && q < c.m.length; q++) mem[q] = clamp(+c.m[q] || 0, -1, 1);
        const g = Object.assign({}, c.g);
        if (!Number.isFinite(g.turn)) g.turn = BODY_DEF.turn;
        if (!Number.isFinite(g.fov)) g.fov = BODY_DEF.fov;
        return {
          id: c.id, pid: c.pid || 0, lin: c.lin || c.id, name: lineName(c.lin || c.id) + '-' + c.id, sp: c.sp,
          x: mod(num(c.x), W), y: mod(num(c.y), H), a: num(c.a), g, w: spec.w, net,
          gen: c.gen | 0, energy: num(c.energy), age: c.age | 0, born: c.born | 0, dead: false, kids: c.kids | 0, eaten: c.eaten | 0,
          digest: c.digest | 0, layers, inp: layers[0], hid: net.nL > 1 ? layers[1] : EMPTY, out: layers[layers.length - 1],
          mem, signal: 0, prevE: num(c.energy), turnNow: 0, touch: 0, force: null,
          tx: 0, ty: 0, hasT: false, thx: 0, thy: 0, hasThr: false, speedNow: 0,
        };
      });
      this.seed = o.seed >>> 0; this.rs = o.rs | 0; this.t = o.t | 0; this.nextId = o.nextId | 0; this.maxGen = o.maxGen | 0;
      this.births = o.births | 0; this.deaths = o.deaths | 0;
      Object.assign(this.params, o.params || {});
      this.cs = cs;
      this.food = (o.food || []).map(f => ({ x: f[0], y: f[1], dead: false }));
      this.meat = (o.meat || []).map(m => ({ x: m[0], y: m[1], e: m[2], dead: false }));
      this.obs = (o.obs || []).map(b => ({ x: b.x, y: b.y, r: b.r }));
      this.zones = (o.zones || []).map(z => ({ x: z.x, y: z.y, r: z.r, vx: z.vx || 0, vy: z.vy || 0 }));
      this.hist = o.hist || []; this.histLong = o.histLong || []; this.events = o.events || [];
      this.lins = new Map();
      for (const L of o.lins || []) this.lins.set(L.lin, Object.assign({}, L, { alive: 0 }));
      this.archive = new Map();
      for (const a of o.archive || []) this.archive.set(a.id, a);
      for (const c of cs) {
        let L = this.lins.get(c.lin);
        if (!L) { L = { lin: c.lin, sp: c.sp, name: lineName(c.lin), alive: 0, total: 0, hue: c.g.hue, since: c.born }; this.lins.set(c.lin, L); }
        L.alive++; L.total = Math.max(L.total, L.alive);
        this.archive.set(c.id, { id: c.id, pid: c.pid, name: c.name, gen: c.gen, kids: c.kids, born: c.born, died: null });
      }
      this.lastN = [0, 0, 0]; for (const c of cs) this.lastN[c.sp]++;
      this.lastTop = 0; this.lastSeason = -1;
      this.makeGrids();
      this.log('info', 'Monde chargé.');
      return true;
    }

    exportCSV() {
      const head = ['pas', 'secondes', 'saison', 'plantes', 'carcasses'];
      for (const s of SPECIES) for (const k of ['nombre', 'vitesse', 'vision', 'taille', 'repro', 'generation_max']) head.push(s.key + '_' + k);
      const rows = [head.join(';')];
      for (const r of this.hist) {
        const line = [r.t, (r.t / 60).toFixed(1), r.season.toFixed(2), r.food, r.meat];
        for (const st of r.sp) line.push(st.n, st.speed.toFixed(3), st.vision.toFixed(1), st.size.toFixed(2), (st.repro || 0).toFixed(3), st.gen);
        rows.push(line.join(';'));
      }
      return rows.join('\n');
    }
  }

  const api = { Sim, VERSION, W, H, NI, NH, NO, NW, HERB, PRED, SCAV, SPECIES, GENES, PARAMS, IN_LABELS, OUT_LABELS, wrap,
    REFLEXES, reflexDefaults, brainFromReflexes, sanitizeBrain,
    // cerveaux de forme libre (atelier)
    SENSORS, OUTPUTS, ACTS, BODY, BODY_DEF, LEGACY_SHAPE, MAX_LAYERS, MAX_N, normShape, shapeKey, compile, weightCount,
    sanitizeSpec, sanitizeBody, makeBrain, reshapeBrain, evalBrain, applyLinks, applyReflexes, reflexReport,
    linkIndex, biasIndex, recIndex, refPos, posRef, nodeLabel, activate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PetriSim = api;
})(typeof window !== 'undefined' ? window : globalThis);
