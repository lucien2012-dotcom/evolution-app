/* Tests du moteur sous Node : node tests/test_sim.js [pas] [graine] */
const assert = require('assert');
const path = require('path');
const { Sim, SPECIES } = require(path.join(__dirname, '..', 'static', 'sim.js'));

const steps = +(process.argv[2] || 30000), seed = +(process.argv[3] || 42);

// 1. Reproductibilité : même graine => même monde
const a = new Sim(7), b = new Sim(7);
for (let i = 0; i < 2000; i++) { a.tick(); b.tick(); }
assert.strictEqual(a.cs.length, b.cs.length, 'même graine, même population');
assert.strictEqual(a.cs[0].x, b.cs[0].x, 'même graine, mêmes positions');
console.log('ok reproductibilité');

// 2. Sauvegarde / chargement aller-retour
const json = JSON.stringify(a.serialize());
const c = new Sim(1); c.load(JSON.parse(json));
assert.strictEqual(c.cs.length, a.cs.length);
assert.strictEqual(c.t, a.t);
for (let i = 0; i < 500; i++) { a.tick(); c.tick(); }
// valeurs arrondies à 4 décimales dans la sauvegarde : on demande seulement une évolution proche
assert.ok(Math.abs(c.cs.length - a.cs.length) <= a.cs.length * 0.15, 'le monde chargé continue de façon proche');
assert.throws(() => c.load({ app: 'autre' }));
console.log('ok sauvegarde (' + Math.round(json.length / 1024) + ' Ko)');

// 2b. Ancienne sauvegarde (cerveau 12-8-4) : chargée et convertie, le monde tourne sans valeur invalide
{
  const old = JSON.parse(json);
  for (const k of old.cs) {
    const nw = [];
    for (let j = 0; j < 8; j++) for (let i = 0; i < 12; i++) nw.push(k.w[j * 18 + i]);
    for (let q = 0; q < 4; q++) for (let j = 0; j < 8; j++) nw.push(k.w[14 * 18 + q * 14 + j]);
    k.w = nw; k.m = k.m.slice(0, 2);
  }
  const o = new Sim(1); o.load(old);
  for (let i = 0; i < 300; i++) o.tick();
  assert.ok(o.cs.every(k => k.w.length === 14 * 18 + 14 * 6 && Number.isFinite(k.x) && Number.isFinite(k.energy)), 'ancienne sauvegarde migrée');
  console.log('ok ancienne sauvegarde 12-8-4');
}

// 3. API diverse
const x = c.cs[0];
assert.ok(c.ancestors(x).length >= 0);
assert.ok(c.lineages(3).length > 0);
const cl = c.clone(x); assert.strictEqual(cl.lin, x.lin);
c.kill(cl); assert.ok(!c.cs.includes(cl));
assert.ok(c.exportCSV().split('\n').length > 2);
console.log('ok API');

// 3b. Cerveaux fabriqués à la main (réflexes, import, dépôt)
{
  const B = require(path.join(__dirname, '..', 'static', 'sim.js'));
  const lab = (brain) => {
    const w = new B.Sim(3); Object.assign(w.params, { immigration: false, seasons: false, foodRate: 0, scavengers: false, maxPop: 1 });   // maxPop 1 : plus de naissances
    w.cs = []; w.food = []; w.meat = []; w.obs = []; w.zones = [];
    const k = w.spawn(0, 800, 500, brain); k.energy = 1e6; return { w, k };
  };
  assert.strictEqual(B.brainFromReflexes({}).length, B.NW);
  assert.strictEqual(B.sanitizeBrain([1, 2, 3]), null, 'taille invalide refusée');
  assert.strictEqual(B.sanitizeBrain(new Array(B.NW).fill(9))[0], 4, 'poids bornés à 4');
  assert.strictEqual(B.sanitizeBrain(new Array(B.NW).fill(NaN)), null, 'NaN refusé');
  const mine = B.brainFromReflexes({ chase: 1.5 });
  assert.ok(lab(mine).k.w.every((v, i) => v === mine[i]), 'la créature déposée a bien ce cerveau');
  // errance : la sortie « tourner » change de sens régulièrement
  { const { w, k } = lab(B.brainFromReflexes({ chase: 0, flee: 0, walls: 0, drive: 0, wander: 1 }));
    let ch = 0, prev = 0; for (let i = 0; i < 1500; i++) { w.tick(); if (k.out[0] * prev < 0) ch++; if (k.out[0]) prev = k.out[0]; }
    assert.ok(ch >= 20, 'l\'errance oscille (' + ch + ' changements de sens)'); }
  // poursuite : un cerveau qui poursuit mange, un cerveau vide non
  const eat = brain => { const { w, k } = lab(brain); for (let i = 0; i < 1500; i++) { if (i % 10 === 0) w.addFood(); w.tick(); } return k.eaten; };
  assert.ok(eat(B.brainFromReflexes({})) > 5 && eat(new Float32Array(B.NW)) === 0, 'poursuivre la cible fait manger');
  console.log('ok cerveaux fabriqués');
}

// 3c. Cerveaux de forme libre
{
  const B = require(path.join(__dirname, '..', 'static', 'sim.js'));
  assert.strictEqual(B.SENSORS.findIndex(s => s.key === 'kids'), 42, 'ordre des capteurs (sense() utilise des numéros fixes)');
  assert.strictEqual(B.SENSORS.findIndex(s => s.key === 'tgtAhead'), 30);
  assert.strictEqual(B.compile(B.LEGACY_SHAPE).nw, B.NW, 'forme d\'origine = NW poids');
  // les réflexes appliqués à la forme d'origine donnent les mêmes poids qu'avant
  const r = B.brainFromReflexes({ chase: 1.5, wander: 1, thrift: 1 });
  assert.ok(Math.abs(r[0 * 18 + 0] - 3.3) < 1e-6 && Math.abs(r[14 * 18 + 0 * 14 + 0] - 3.0) < 1e-6, 'réflexe poursuite');
  assert.ok(Math.abs(r[14 * 18 + 4 * 14 + 10] - 1.5) < 1e-6, 'réflexe errance');
  // une forme libre : 2 couches, biais, rebouclage, nouveaux capteurs et sorties
  const shape = { inputs: ['tgtDir', 'tgtNear', 'noise', 'foodCount', 'zoneNear', 'allySignal', 'memE', 'clock', 'plantDir', 'meatNear', 'wallTouch', 'bias'],
    layers: [10, 6], acts: ['relu', 'sin', 'tanh'], outputs: ['turn', 'move', 'sprint', 'signal', 'memE'], bias: true, rec: true };
  const ns = B.normShape(shape);
  const net = B.compile(ns);
  assert.strictEqual(net.nw, 12 * 10 + 10 * 6 + 6 * 5 + (10 + 6 + 5) + (10 + 6), 'nombre de poids d\'une forme libre');
  const br = B.makeBrain(ns, 0.5, Math.random);
  const w = new B.Sim(5); w.params.immigration = false;
  for (let i = 0; i < 20; i++) w.spawn(i % 3, undefined, undefined, Object.assign({}, br, { body: { fov: 120, turn: 0.4, speed: 2 } })).energy = 250;
  for (let i = 0; i < 600; i++) w.tick();
  assert.ok(w.cs.some(k => !k.net.legacy), 'des créatures à forme libre vivent dans le monde');
  assert.ok(w.cs.every(k => Number.isFinite(k.x) && Number.isFinite(k.energy)), 'monde mixte sans valeur invalide');
  const mixed = w.cs.filter(k => !k.net.legacy);
  console.log('  créatures à forme libre encore en vie : ' + mixed.length);
  // sauvegarde aller-retour avec formes mixtes
  const js = JSON.parse(JSON.stringify(w.serialize()));
  const w2 = new B.Sim(1); w2.load(js);
  assert.strictEqual(w2.cs.filter(k => !k.net.legacy).length, mixed.length, 'formes libres conservées par la sauvegarde');
  if (mixed.length) assert.ok(w2.cs.find(k => !k.net.legacy).g.fov === 120, 'corps conservé');
  for (let i = 0; i < 300; i++) w2.tick();
  // changer de forme garde les poids qui se correspondent
  const leg = { shape: B.LEGACY_SHAPE, w: B.brainFromReflexes({}) };
  const re = B.reshapeBrain(leg, Object.assign({}, B.LEGACY_SHAPE, { layers: [20], bias: true }));
  assert.strictEqual(re.w[B.linkIndex(re.shape, 'i:tgtDir', 'h0:0')], leg.w[0], 'poids gardé après agrandissement');
  const back = B.reshapeBrain(re, B.LEGACY_SHAPE);
  assert.ok(back.w.every((v, i) => v === leg.w[i]), 'aller-retour de forme sans perte');
  const fewer = B.reshapeBrain(leg, Object.assign({}, B.LEGACY_SHAPE, { inputs: ['thrDir', 'tgtDir', 'bias'] }));
  assert.strictEqual(fewer.w[B.linkIndex(fewer.shape, 'i:tgtDir', 'h0:0')], leg.w[0], 'entrées retrouvées par leur clé');
  // un cerveau qui poursuit, en forme libre (sans couche cachée : direction de la cible → tourner)
  const direct = B.makeBrain({ inputs: ['tgtDir', 'bias'], layers: [], acts: ['tanh'], outputs: ['turn', 'move'] });
  direct.w[B.linkIndex(direct.shape, 'i:tgtDir', 'o:turn')] = 3; direct.w[B.linkIndex(direct.shape, 'i:bias', 'o:move')] = 1;
  const lab = new B.Sim(3); Object.assign(lab.params, { immigration: false, seasons: false, foodRate: 0, maxPop: 1 });
  lab.cs = []; lab.food = []; lab.obs = []; lab.zones = [];
  const k = lab.spawn(0, 800, 500, direct); k.energy = 1e6;
  for (let i = 0; i < 1500; i++) { if (i % 10 === 0) lab.addFood(); lab.tick(); }
  assert.ok(k.eaten > 5, 'cerveau sans couche cachée qui mange (' + k.eaten + ' repas)');
  // entrées forcées
  k.force = new Float32Array([NaN, 1]); lab.tick(); assert.strictEqual(k.inp[1], 1, 'entrée forcée');
  assert.strictEqual(B.sanitizeSpec({ shape: shape, w: [1, 2] }), null, 'mauvais nombre de poids refusé');
  console.log('ok cerveaux de forme libre');
}

// 3d. Atelier : scénarios, banc d'essai, entraînement
{
  const L = require(path.join(__dirname, '..', 'static', 'lab-core.js'));
  const B = require(path.join(__dirname, '..', 'static', 'sim.js'));
  const good = { shape: B.LEGACY_SHAPE, w: B.brainFromReflexes({}) }, empty = { shape: B.LEGACY_SHAPE, w: new Float32Array(B.NW) };
  for (const sc of L.BUILTIN) {
    const sp = sc.sp;
    const r = L.runTrial(sc, good, 1, 2000);
    assert.ok(Number.isFinite(r.score), 'scénario ' + sc.name);
  }
  const meadow = L.scenarioById('meadow');
  const a = L.bench(meadow, good, 3, 1), b = L.bench(meadow, empty, 3, 1);
  assert.ok(a.score.mean > b.score.mean, 'le banc d\'essai classe le bon cerveau devant (' + a.score.mean + ' > ' + b.score.mean + ')');
  const again = L.bench(meadow, good, 3, 1);
  assert.strictEqual(again.score.mean, a.score.mean, 'banc d\'essai reproductible');
  const duel = new L.Bench(meadow, [{ brain: good, label: 'bon' }, { brain: empty, label: 'vide' }], { trials: 2, mode: 'duel' }).run();
  assert.ok(duel[0].score.mean >= duel[1].score.mean, 'duel');
  const tr = new L.Trainer(Object.assign({}, meadow, { duration: 900 }), empty, { pop: 10, trials: 1, mutRate: 0.3, mutSize: 0.8, seed: 3 });
  let best = -1;
  for (let g = 0; g < 6; g++) { const s = tr.runGeneration(); best = Math.max(best, s.best); }
  assert.ok(tr.bestEver && best > 0, 'l\'entraînement trouve un cerveau qui mange (' + best.toFixed(1) + ' repas)');
  const sc2 = L.normScenario(JSON.parse(JSON.stringify(L.scenarioToJSON(L.scenarioById('maze')))));
  assert.strictEqual(sc2.walls.length, L.scenarioById('maze').walls.length, 'scénario exporté puis relu');
  console.log('ok atelier (meilleur entraîné : ' + tr.bestEver.score.toFixed(1) + ' repas)');
}

// 4. Dynamique longue
const s = new Sim(seed);
const t0 = Date.now();
let ext = [0, 0, 0], prev = [1, 1, 1];
for (let i = 1; i <= steps; i++) {
  s.tick();
  const n = [0, 0, 0]; for (const k of s.cs) n[k.sp]++;
  for (let j = 0; j < 3; j++) { if (prev[j] > 0 && n[j] === 0) ext[j]++; prev[j] = n[j]; }
  if (i % 3000 === 0) {
    const st = [0, 1, 2].map(j => s.stats(j));
    console.log(`t=${i}  ` + st.map((q, j) => `${SPECIES[j].key}=${q.n} v${q.speed.toFixed(2)} vis${q.vision.toFixed(0)} r${q.repro.toFixed(2)}`).join('  ') + `  plantes=${s.food.length} viande=${s.meat.length} gen=${s.maxGen}`);
  }
}
console.log(`extinctions h/p/s : ${ext.join('/')}  — ${((Date.now() - t0) / steps).toFixed(2)} ms/pas`);
console.log('lignées :', s.lineages(3).map(l => `${l.name}(${l.alive})`).join(', '));
console.log('événements :', s.events.slice(-5).map(e => e.text).join(' | '));
