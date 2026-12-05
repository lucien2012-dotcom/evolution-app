/* lab-core.js : cœur de l'atelier des cerveaux (sans interface).
   Scénarios de test, arène (un essai), banc d'essai (plusieurs essais, score), duel (plusieurs cerveaux dans la même arène)
   et entraînement par algorithme génétique. Fonctionne dans le navigateur (window.PetriLab) et sous Node (tests).
   Dépend de sim.js. L'API est décrite dans CONTRAT_SIM.md (section « Atelier »). */
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' && module.exports ? require('./sim.js') : root.PetriSim;
  const { Sim, W, H, sanitizeSpec, compile, BODY } = S;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const CX = W / 2, CY = H / 2;

  /* ---------- outils pour dessiner des murs ---------- */
  // une ligne de murs ronds de (x1,y1) à (x2,y2)
  function wallLine(x1, y1, x2, y2, r) {
    const d = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.round(d / (r * 1.5)));
    const out = [];
    for (let i = 0; i <= n; i++) out.push([Math.round(x1 + (x2 - x1) * i / n), Math.round(y1 + (y2 - y1) * i / n), r]);
    return out;
  }
  function wallRing(x, y, R, r, gapFrom, gapTo) {
    const n = Math.round(2 * Math.PI * R / (r * 1.5)), out = [];
    for (let i = 0; i < n; i++) {
      const a = i / n * 2 * Math.PI;
      if (gapFrom !== undefined && a >= gapFrom && a <= gapTo) continue;
      out.push([Math.round(x + Math.cos(a) * R), Math.round(y + Math.sin(a) * R), r]);
    }
    return out;
  }
  const flat = arrs => [].concat(...arrs);

  /* ---------- scénario : valeurs par défaut et validation ----------
     Un scénario décrit l'arène d'un essai :
     { id, name, desc, sp (espèce testée 0/1/2), duration (pas max), startEnergy,
       start: { x, y, a (angle, null = au hasard) },
       walls: [[x,y,r]], zones: [[x,y,r]] (zones fertiles, utiles aux capteurs « zone »),
       food:  { n, keep, where: 'around'|'everywhere'|'zones'|'points', spread, points: [[x,y]] },
       meat:  { n, keep, where, spread, points, e },
       prey:  { n, keep, spread }               // herbivores fondateurs (proies des prédateurs testés)
       enemies: { n, keep, energy, spread, brain }  // prédateurs ; brain = cerveau (facultatif), sinon fondateurs
       allies: { n }                             // congénères avec le même cerveau (comptent dans le score d'équipe)
       goal: [x,y,r] | null                      // zone à atteindre (score « goal »)
       score: 'meals'|'survival'|'rate'|'mixed'|'distance'|'goal'|'energy',
       seasons: bool, foodRate: plantes par pas qui poussent en plus (0 = aucune) }
     keep = on remet la quantité à n toutes les 10 étapes. */
  const SCORES = [
    { key: 'meals', label: 'Repas', hint: 'Nombre de repas pendant l\'essai.' },
    { key: 'survival', label: 'Survie', hint: 'Secondes vécues (60 pas = 1 s).' },
    { key: 'rate', label: 'Repas par minute', hint: 'Efficacité : repas rapportés au temps vécu.' },
    { key: 'mixed', label: 'Mixte', hint: '10 points par repas + 1 point par seconde vécue.' },
    { key: 'distance', label: 'Distance parcourue', hint: 'Centaines de pixels parcourus.' },
    { key: 'goal', label: 'Atteindre le but', hint: 'Plus le but est atteint tôt, plus le score est haut ; sinon, moins on en est loin, mieux c\'est.' },
    { key: 'energy', label: 'Énergie finale', hint: 'Énergie restante à la fin de l\'essai (0 si morte).' },
  ];
  const WHERE = [
    { key: 'around', label: 'Autour de la créature' },
    { key: 'everywhere', label: 'Partout' },
    { key: 'zones', label: 'Dans les zones fertiles' },
    { key: 'points', label: 'Aux points dessinés' },
  ];
  function defaults() {
    return {
      id: '', name: 'Nouveau scénario', desc: '', sp: 0, duration: 3600, startEnergy: 100,
      start: { x: CX, y: CY, a: null },
      walls: [], zones: [],
      food: { n: 30, keep: true, where: 'around', spread: 300, points: [] },
      meat: { n: 0, keep: true, where: 'around', spread: 300, points: [], e: 45 },
      prey: { n: 0, keep: true, spread: 260 },
      enemies: { n: 0, keep: true, energy: 150, spread: 240, brain: null },
      allies: { n: 0 },
      goal: null, score: 'meals', seasons: false, foodRate: 0,
    };
  }
  const num = (v, d, a, b) => { v = +v; return Number.isFinite(v) ? clamp(v, a, b) : d; };
  const pts = (arr, max, withR) => (Array.isArray(arr) ? arr : []).slice(0, max).filter(p => Array.isArray(p) && p.length >= (withR ? 3 : 2))
    .map(p => withR ? [num(p[0], 0, -W, 2 * W), num(p[1], 0, -H, 2 * H), num(p[2], 20, 4, 400)] : [num(p[0], 0, -W, 2 * W), num(p[1], 0, -H, 2 * H)]);
  function normScenario(o) {
    const d = defaults();
    if (!o || typeof o !== 'object') return d;
    const s = d;
    s.id = String(o.id || ''); s.name = String(o.name || d.name).slice(0, 50); s.desc = String(o.desc || '').slice(0, 300);
    s.sp = [0, 1, 2].includes(+o.sp) ? +o.sp : 0;
    s.duration = Math.round(num(o.duration, d.duration, 120, 60 * 600));
    s.startEnergy = num(o.startEnergy, d.startEnergy, 10, 300);
    if (o.start) s.start = { x: num(o.start.x, CX, 0, W), y: num(o.start.y, CY, 0, H), a: o.start.a === null || o.start.a === undefined ? null : num(o.start.a, 0, -10, 10) };
    s.walls = pts(o.walls, 600, true); s.zones = pts(o.zones, 12, true);
    const res = (src, def, extra) => {
      const r = Object.assign({}, def);
      if (src && typeof src === 'object') {
        r.n = Math.round(num(src.n, def.n, 0, 300)); r.keep = src.keep === undefined ? def.keep : !!src.keep;
        if ('where' in def) r.where = WHERE.some(w => w.key === src.where) ? src.where : def.where;
        if ('spread' in def) r.spread = num(src.spread, def.spread, 30, 1600);
        if ('points' in def) r.points = pts(src.points, 300, false);
        if (extra) extra(r, src);
      }
      return r;
    };
    s.food = res(o.food, d.food);
    s.meat = res(o.meat, d.meat, (r, src) => { r.e = num(src.e, 45, 5, 200); });
    s.prey = res(o.prey, d.prey);
    s.enemies = res(o.enemies, d.enemies, (r, src) => { r.energy = num(src.energy, 150, 20, 300); r.brain = src.brain ? sanitizeSpec(src.brain) : null; });
    s.allies = { n: Math.round(num(o.allies && o.allies.n, 0, 0, 30)) };
    s.goal = Array.isArray(o.goal) && o.goal.length >= 3 ? [num(o.goal[0], CX, 0, W), num(o.goal[1], CY, 0, H), num(o.goal[2], 40, 10, 300)] : null;
    s.score = SCORES.some(k => k.key === o.score) ? o.score : 'meals';
    if (s.score === 'goal' && !s.goal) s.score = 'meals';
    s.seasons = !!o.seasons; s.foodRate = num(o.foodRate, 0, 0, 2);
    return s;
  }
  /* Copie JSON d'un scénario (pour l'enregistrer ou l'exporter). */
  function scenarioToJSON(s) {
    const o = JSON.parse(JSON.stringify(Object.assign({}, s, { enemies: Object.assign({}, s.enemies, { brain: null }) })));
    if (s.enemies.brain) o.enemies.brain = { shape: s.enemies.brain.shape, w: Array.from(s.enemies.brain.w), body: s.enemies.brain.body };
    return o;
  }

  /* ---------- scénarios tout faits ---------- */
  const MAZE = flat([
    wallLine(300, 150, 1300, 150, 22), wallLine(300, 850, 1300, 850, 22), wallLine(300, 150, 300, 850, 22), wallLine(1300, 150, 1300, 850, 22),
    wallLine(500, 150, 500, 650, 20), wallLine(700, 350, 700, 850, 20), wallLine(900, 150, 900, 650, 20), wallLine(1100, 350, 1100, 850, 20),
  ]);
  const ISLAND = wallRing(CX, CY, 330, 24);
  const CORRIDOR = flat([wallLine(150, 420, 1450, 420, 22), wallLine(150, 580, 1450, 580, 22), wallLine(560, 420, 560, 480, 18), wallLine(1000, 520, 1000, 580, 18)]);
  const BUILTIN = [
    { id: 'meadow', name: 'Prairie', desc: 'De la nourriture partout autour, aucun danger. Le test de base : sait-elle manger ?',
      sp: 0, food: { n: 30, keep: true, where: 'around', spread: 300 }, score: 'meals' },
    { id: 'guarded', name: 'Prairie gardée', desc: 'La même prairie, avec un prédateur qui rôde. Manger sans se faire manger.',
      sp: 0, food: { n: 30, keep: true, where: 'around', spread: 300 }, enemies: { n: 1, keep: true, energy: 150, spread: 240 }, score: 'mixed' },
    { id: 'horde', name: 'Horde', desc: 'Trois prédateurs, peu de nourriture : il faut surtout survivre.',
      sp: 0, food: { n: 12, keep: true, where: 'around', spread: 350 }, enemies: { n: 3, keep: true, energy: 150, spread: 300 }, score: 'survival' },
    { id: 'desert', name: 'Désert', desc: 'Quelques plantes très éloignées les unes des autres. Explorer sans gaspiller son énergie.',
      sp: 0, food: { n: 6, keep: true, where: 'everywhere' }, score: 'survival', duration: 7200 },
    { id: 'maze', name: 'Labyrinthe', desc: 'Des couloirs de murs. La nourriture est éparpillée dans tout le labyrinthe.',
      sp: 0, walls: MAZE, start: { x: 400, y: 250, a: 0 }, food: { n: 25, keep: true, where: 'everywhere' }, score: 'meals', duration: 5400 },
    { id: 'island', name: 'Île', desc: 'Un anneau de murs. La nourriture ne pousse qu\'à l\'intérieur : ne pas s\'y cogner.',
      sp: 0, walls: ISLAND, food: { n: 20, keep: true, where: 'around', spread: 260 }, score: 'meals' },
    { id: 'oasis', name: 'Oasis', desc: 'La nourriture ne pousse que dans deux zones fertiles éloignées. Les capteurs « zone fertile » aident.',
      sp: 0, zones: [[350, 300, 120], [1250, 700, 120]], food: { n: 24, keep: true, where: 'zones' }, score: 'meals', duration: 5400 },
    { id: 'corridor', name: 'Couloir', desc: 'Atteindre le cercle au bout d\'un couloir encombré, le plus vite possible.',
      sp: 0, walls: CORRIDOR, start: { x: 220, y: 500, a: 0 }, goal: [1400, 500, 50], food: { n: 0 }, score: 'goal', duration: 3600 },
    { id: 'herd', name: 'Troupeau', desc: 'Cinq congénères avec le même cerveau et un prédateur. Le score compte toute l\'équipe.',
      sp: 0, allies: { n: 5 }, food: { n: 40, keep: true, where: 'around', spread: 400 }, enemies: { n: 1, keep: true, energy: 150, spread: 300 }, score: 'mixed' },
    { id: 'hunt', name: 'Chasse', desc: 'Pour les prédateurs : huit herbivores fondateurs à attraper.',
      sp: 1, prey: { n: 8, keep: true, spread: 260 }, food: { n: 20, keep: true, where: 'around', spread: 400 }, score: 'meals' },
    { id: 'chase-maze', name: 'Chasse au labyrinthe', desc: 'Des proies cachées dans le labyrinthe.',
      sp: 1, walls: MAZE, start: { x: 400, y: 250, a: 0 }, prey: { n: 6, keep: true, spread: 600 }, food: { n: 15, keep: true, where: 'everywhere' }, score: 'meals', duration: 5400 },
    { id: 'charnel', name: 'Charnier', desc: 'Pour les charognards : des carcasses éparpillées, et un prédateur qui passe.',
      sp: 2, meat: { n: 10, keep: true, where: 'around', spread: 300, e: 45 }, enemies: { n: 1, keep: true, energy: 150, spread: 260 }, score: 'meals' },
    { id: 'scraps', name: 'Restes rares', desc: 'Pour les charognards : trois carcasses seulement, loin les unes des autres.',
      sp: 2, meat: { n: 3, keep: true, where: 'everywhere', e: 60 }, score: 'survival', duration: 7200 },
  ].map(o => { const s = normScenario(o); s.builtin = true; return Object.freeze(s); });
  const scenarioById = id => BUILTIN.find(s => s.id === id) || null;

  /* ---------- arène : un essai ---------- */
  /* brains : un cerveau, ou un tableau de cerveaux (duel : une équipe par cerveau, chacune avec ses alliés).
     opts : { seed, force (Float32Array d'entrées forcées pour la créature suivie, NaN = libre) } */
  class Arena {
    constructor(scn, brains, opts) {
      this.scn = normScenario(scn);
      this.brains = (Array.isArray(brains) ? brains : [brains]).map(b => sanitizeSpec(b));
      if (this.brains.some(b => !b)) throw new Error('Cerveau invalide pour l\'arène.');
      this.opts = Object.assign({ seed: 1 }, opts || {});
      this.build();
    }
    build() {
      const s = new Sim(this.opts.seed >>> 0), sc = this.scn;
      Object.assign(s.params, { immigration: false, seasons: sc.seasons, fertile: sc.food.where === 'zones', foodRate: sc.foodRate,
        scavengers: true, maxPop: 1, mut: 0, maxFood: 1500, bodyEvo: false });
      s.cs = []; s.food = []; s.meat = []; s.obs = []; s.zones = []; s.events = []; s.lins = new Map(); s.archive = new Map();
      for (const [x, y, r] of sc.walls) s.addObstacle(x, y, r);
      for (const [x, y, r] of sc.zones) { s.addZone(x, y, r); const z = s.zones[s.zones.length - 1]; z.vx = 0; z.vy = 0; }
      this.sim = s;
      this.teams = [];
      const n = this.brains.length;
      this.brains.forEach((b, ti) => {
        // en duel, les équipes partent à égale distance du point de départ
        const off = n > 1 ? { x: Math.cos(ti / n * 6.2832) * 90, y: Math.sin(ti / n * 6.2832) * 90 } : { x: 0, y: 0 };
        const members = [];
        for (let k = 0; k <= sc.allies.n; k++) {
          const jx = k ? (s.rand() * 2 - 1) * 60 : 0, jy = k ? (s.rand() * 2 - 1) * 60 : 0;
          const c = s.spawn(sc.sp, sc.start.x + off.x + jx, sc.start.y + off.y + jy, b);
          c.energy = sc.startEnergy; c.prevE = c.energy;
          if (sc.start.a !== null && !k) c.a = sc.start.a;
          c.team = ti; c.dist = 0; c.px = c.x; c.py = c.y; c.reached = -1; c.diedAt = -1;
          members.push(c);
        }
        this.teams.push({ brain: b, members, lead: members[0] });
      });
      this.focus = this.teams[0].lead;
      if (this.opts.force) this.focus.force = this.opts.force;
      this.t0 = s.t;
      this.refill(true);
    }
    get creatures() { return this.teams.reduce((a, t) => a.concat(t.members), []); }
    alive() { return this.teams.some(t => t.members.some(c => !c.dead)); }
    // point de dépôt selon la règle « where »
    place(where, spread, points) {
      const s = this.sim, sc = this.scn;
      if (where === 'everywhere') return [s.rand() * W, s.rand() * H];
      if (where === 'zones' && sc.zones.length) {
        const z = sc.zones[Math.floor(s.rand() * sc.zones.length)], a = s.rand() * 6.2832, d = Math.sqrt(s.rand()) * z[2];
        return [z[0] + Math.cos(a) * d, z[1] + Math.sin(a) * d];
      }
      if (where === 'points' && points.length) { const p = points[Math.floor(s.rand() * points.length)]; return [p[0] + (s.rand() - .5) * 16, p[1] + (s.rand() - .5) * 16]; }
      // autour de la créature suivie (ou du départ si elle est morte)
      const c = this.focus && !this.focus.dead ? this.focus : { x: sc.start.x, y: sc.start.y };
      return [c.x + (s.rand() * 2 - 1) * spread, c.y + (s.rand() * 2 - 1) * spread * 0.7];
    }
    // dépose sans mettre dans un mur
    placeFree(where, spread, points) {
      for (let k = 0; k < 8; k++) {
        const p = this.place(where, spread, points);
        if (!this.sim.obs.some(o => Math.hypot(S.wrap(o.x - p[0], W), S.wrap(o.y - p[1], H)) < o.r + 8)) return p;
      }
      return this.place(where, spread, points);
    }
    refill(first) {
      const s = this.sim, sc = this.scn;
      if (sc.food.n && (first || sc.food.keep)) {
        if (first && sc.food.where === 'points' && sc.food.points.length) { for (const p of sc.food.points) s.addFood(p[0], p[1]); }
        while (s.food.length < sc.food.n) { const p = this.placeFree(sc.food.where, sc.food.spread, sc.food.points); s.addFood(p[0], p[1]); }
      }
      if (sc.meat.n && (first || sc.meat.keep)) {
        let n = 0; for (const m of s.meat) if (!m.dead) n++;
        while (n++ < sc.meat.n) { const p = this.placeFree(sc.meat.where, sc.meat.spread, sc.meat.points); s.addMeat(p[0], p[1], sc.meat.e); }
      }
      const keepSp = (sp, cfg, brain, energy) => {
        if (!cfg.n || !(first || cfg.keep)) return;
        let n = 0;
        for (const o of s.cs) if (o.sp === sp && o.team === undefined && !o.dead) { n++; if (energy) o.energy = energy; }
        while (n++ < cfg.n) {
          const p = this.placeFree('around', cfg.spread, []);
          // jamais collé à la créature suivie au départ
          const c = this.focus || { x: sc.start.x, y: sc.start.y };
          if (first && Math.hypot(p[0] - c.x, p[1] - c.y) < 120) { const a = s.rand() * 6.2832; p[0] = c.x + Math.cos(a) * cfg.spread; p[1] = c.y + Math.sin(a) * cfg.spread; }
          const o = s.spawn(sp, p[0], p[1], brain || undefined);
          if (energy) o.energy = energy;
        }
      };
      if (sc.sp !== 0 || sc.prey.n) keepSp(0, sc.prey, null, sc.prey.keep ? 150 : 0);
      if (sc.sp !== 1) keepSp(1, sc.enemies, sc.enemies.brain, sc.enemies.keep ? sc.enemies.energy : 0);
    }
    /* Avance d'un pas. Renvoie false quand l'essai est fini. */
    tick() {
      if (this.done) return false;
      const s = this.sim, sc = this.scn;
      s.tick();
      const t = s.t - this.t0;
      for (const tm of this.teams) for (const c of tm.members) {
        if (c.dead) { if (c.diedAt < 0) c.diedAt = t; continue; }
        c.dist += Math.hypot(S.wrap(c.x - c.px, W), S.wrap(c.y - c.py, H)); c.px = c.x; c.py = c.y;
        if (sc.goal && c.reached < 0 && Math.hypot(S.wrap(c.x - sc.goal[0], W), S.wrap(c.y - sc.goal[1], H)) < sc.goal[2]) c.reached = t;
      }
      if (t % 10 === 0) this.refill(false);
      const goalDone = sc.score === 'goal' && this.teams.every(tm => tm.lead.reached >= 0 || tm.lead.dead);
      if (!this.alive() || t >= sc.duration || goalDone) { this.done = true; return false; }
      return true;
    }
    /* Résultat d'une créature, et score selon la règle du scénario. */
    statOf(c) {
      const sc = this.scn, t = this.sim.t - this.t0, life = c.diedAt >= 0 ? c.diedAt : t;
      const r = { ticks: life, meals: c.eaten, dist: c.dist, energy: c.dead ? 0 : c.energy, dead: c.dead, reached: c.reached };
      if (sc.goal) r.goalDist = Math.hypot(S.wrap(c.x - sc.goal[0], W), S.wrap(c.y - sc.goal[1], H));
      return r;
    }
    result() {
      const teams = this.teams.map(tm => {
        const ms = tm.members.map(c => this.statOf(c));
        const lead = ms[0];
        const agg = ms.length === 1 ? lead : {
          ticks: ms.reduce((a, m) => a + m.ticks, 0) / ms.length, meals: ms.reduce((a, m) => a + m.meals, 0),
          dist: ms.reduce((a, m) => a + m.dist, 0) / ms.length, energy: ms.reduce((a, m) => a + m.energy, 0) / ms.length,
          dead: ms.every(m => m.dead), reached: lead.reached, goalDist: lead.goalDist, alive: ms.filter(m => !m.dead).length,
        };
        return Object.assign({}, agg, { score: scoreOf(this.scn, agg), members: ms });
      });
      return { t: this.sim.t - this.t0, teams, score: teams[0].score };
    }
  }
  function scoreOf(sc, r) {
    switch (sc.score) {
      case 'survival': return r.ticks / 60;
      case 'rate': return r.meals / Math.max(1, r.ticks) * 3600;
      case 'mixed': return r.meals * 10 + r.ticks / 60;
      case 'distance': return r.dist / 100;
      case 'energy': return r.energy;
      case 'goal': return r.reached >= 0 ? 10 + (sc.duration - r.reached) / 60 : -(r.goalDist || 0) / 100;
      default: return r.meals;
    }
  }

  /* Un essai complet, sans affichage. */
  function runTrial(scn, brains, seed, maxTicks) {
    const a = new Arena(scn, brains, { seed });
    const lim = maxTicks || 1e9;
    let n = 0;
    while (a.tick() && ++n < lim);
    return a.result();
  }

  /* ---------- banc d'essai ----------
     Plusieurs essais (graines seed, seed+1, …) : moyenne, écart-type, meilleur, pire.
     En pas-à-pas avec Bench (pour garder l'interface fluide) ou d'un coup avec bench(). */
  function summarize(vals) {
    const n = vals.length; if (!n) return { n: 0, mean: 0, sd: 0, min: 0, max: 0, median: 0 };
    const mean = vals.reduce((a, v) => a + v, 0) / n;
    const sd = Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / n);
    const sorted = vals.slice().sort((a, b) => a - b);
    return { n, mean, sd, min: sorted[0], max: sorted[n - 1], median: sorted[Math.floor(n / 2)] };
  }
  class Bench {
    /* entries : [{ brain, label }] ; mode 'solo' (chaque cerveau seul, mêmes graines) ou 'duel' (tous dans la même arène). */
    constructor(scn, entries, opts) {
      this.scn = normScenario(scn);
      this.entries = entries.map(e => ({ label: e.label || 'Cerveau', brain: sanitizeSpec(e.brain) }));
      if (this.entries.some(e => !e.brain)) throw new Error('Cerveau invalide pour le banc d\'essai.');
      this.opts = Object.assign({ trials: 10, seed: 1, mode: 'solo' }, opts || {});
      this.results = this.entries.map(() => []);   // un tableau de résultats d'essai par cerveau
      this.k = 0; this.cur = null; this.done = false;
      this.total = this.opts.mode === 'duel' ? this.opts.trials : this.opts.trials * this.entries.length;
    }
    get progress() { return this.k / this.total; }
    /* Travaille au plus ms millisecondes. Renvoie true tant qu'il reste du travail. */
    step(ms) {
      const t0 = Date.now();
      while (!this.done && Date.now() - t0 < (ms || 15)) {
        if (!this.cur) {
          if (this.k >= this.total) { this.done = true; break; }
          const duel = this.opts.mode === 'duel';
          const trial = duel ? this.k : this.k % this.opts.trials, who = duel ? -1 : Math.floor(this.k / this.opts.trials);
          // en duel, l'ordre des équipes tourne pour ne favoriser personne
          const order = duel ? this.entries.map((_, i) => (i + trial) % this.entries.length) : [who];
          this.cur = { arena: new Arena(this.scn, order.map(i => this.entries[i].brain), { seed: this.opts.seed + trial }), order };
        }
        for (let i = 0; i < 400; i++) if (!this.cur.arena.tick()) break;
        if (this.cur.arena.done) {
          const r = this.cur.arena.result();
          this.cur.order.forEach((ei, ti) => this.results[ei].push(r.teams[ti]));
          this.cur = null; this.k++;
        }
      }
      return !this.done;
    }
    run() { while (this.step(1e9)); return this.summary(); }
    summary() {
      return this.entries.map((e, i) => {
        const rs = this.results[i];
        return {
          label: e.label, trials: rs.length,
          score: summarize(rs.map(r => r.score)), meals: summarize(rs.map(r => r.meals)), survival: summarize(rs.map(r => r.ticks / 60)),
          dist: summarize(rs.map(r => r.dist)), deaths: rs.filter(r => r.dead).length, scores: rs.map(r => r.score),
          wins: this.opts.mode === 'duel' ? this.wins(i) : 0,
        };
      });
    }
    wins(i) {
      let w = 0;
      for (let t = 0; t < this.results[i].length; t++) {
        const mine = this.results[i][t].score;
        if (this.results.every((rs, j) => j === i || !rs[t] || rs[t].score < mine)) w++;
      }
      return w;
    }
  }
  function bench(scn, brain, trials, seed) { return new Bench(scn, [{ brain }], { trials, seed }).run()[0]; }

  /* ---------- entraînement : algorithme génétique ----------
     Une population de variantes du cerveau de départ est notée dans le scénario ; les meilleures sont gardées (élite),
     les autres naissent de parents choisis par tournoi, avec croisement par neurone et mutation.
     opts : { pop, elite, trials (essais par individu), mutRate (part des poids touchés), mutSize (écart-type),
              bigJump (part des mutations qui sont de grands sauts), cross (probabilité de croisement), body (le corps évolue aussi),
              seed, freshSeeds (nouvelles graines à chaque génération), maxTicks (durée max par essai, 0 = celle du scénario) } */
  class Trainer {
    constructor(scn, base, opts) {
      this.scn = normScenario(scn);
      this.base = sanitizeSpec(base);
      if (!this.base) throw new Error('Cerveau de départ invalide.');
      this.o = Object.assign({ pop: 24, elite: 3, trials: 2, mutRate: 0.15, mutSize: 0.3, bigJump: 0.1, cross: 0.6, body: false,
        seed: 1, freshSeeds: true, maxTicks: 0, keepStart: true }, opts || {});
      this.o.pop = clamp(Math.round(this.o.pop), 4, 200); this.o.elite = clamp(Math.round(this.o.elite), 0, this.o.pop - 1);
      this.o.trials = clamp(Math.round(this.o.trials), 1, 20);
      this.net = compile(this.base.shape);
      this.rs = (this.o.seed * 2654435761) >>> 0 || 1;
      this.gen = 0; this.history = []; this.best = null; this.bestEver = null;
      this.pop = [];
      for (let i = 0; i < this.o.pop; i++) {
        const ind = { w: Float32Array.from(this.base.w), body: this.base.body ? Object.assign({}, this.base.body) : null, score: null, trials: [] };
        if (i > 0 || !this.o.keepStart) this.mutate(ind);
        this.pop.push(ind);
      }
      this.i = 0; this.t = 0; this.arena = null; this.paused = false;
    }
    rand() { let t = (this.rs = (this.rs + 0x6D2B79F5) | 0); t = Math.imul(t ^ (t >>> 15), 1 | t); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
    gauss() { let u = 0; while (u === 0) u = this.rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.2832 * this.rand()); }
    mutate(ind) {
      const o = this.o, w = ind.w;
      for (let k = 0; k < w.length; k++) if (this.rand() < o.mutRate) w[k] = clamp(w[k] + this.gauss() * o.mutSize * (this.rand() < o.bigJump ? 4 : 1), -4, 4);
      if (o.body) {
        const b = ind.body || (ind.body = {});
        for (const g of BODY) {
          if (g.key === 'hue') continue;
          if (this.rand() < o.mutRate) {
            const cur = b[g.key] !== undefined ? b[g.key] : (g.key === 'turn' ? 0.28 : g.key === 'fov' ? 360 : (g.lo + g.hi) / 2);
            b[g.key] = clamp(cur + this.gauss() * (g.hi - g.lo) * 0.06, g.lo, g.hi);
          }
        }
      }
    }
    child(a, b) {
      const w = new Float32Array(a.w.length), nOf = this.net.neuronOf;
      const cross = b && this.rand() < this.o.cross, salt = Math.floor(this.rand() * 1e9);
      for (let k = 0; k < w.length; k++) w[k] = cross && ((nOf[k] * 2654435761 + salt) >>> 0) % 2 ? b.w[k] : a.w[k];
      let body = a.body ? Object.assign({}, a.body) : null;
      if (cross && b.body) { body = body || {}; for (const k in b.body) if (this.rand() < 0.5) body[k] = b.body[k]; }
      const ind = { w, body, score: null, trials: [] };
      this.mutate(ind);
      return ind;
    }
    pickParent() {
      let best = null;
      for (let k = 0; k < 3; k++) { const c = this.pop[Math.floor(this.rand() * this.pop.length)]; if (!best || c.score > best.score) best = c; }
      return best;
    }
    seedFor(trial) { return (this.o.freshSeeds ? this.gen * 101 : 0) + this.o.seed * 7 + trial; }
    brainOf(ind) { return { shape: this.base.shape, w: ind.w, body: ind.body }; }
    get progress() { return (this.i * this.o.trials + this.t) / (this.o.pop * this.o.trials); }
    /* Travaille au plus ms millisecondes. Renvoie le résumé de génération quand une génération vient de se terminer, sinon null. */
    step(ms) {
      const t0 = Date.now();
      let finished = null;
      while (Date.now() - t0 < (ms || 15)) {
        const ind = this.pop[this.i];
        if (!this.arena) this.arena = new Arena(this.scn, this.brainOf(ind), { seed: this.seedFor(this.t) });
        const lim = this.o.maxTicks || 1e9;
        for (let k = 0; k < 400; k++) if (!this.arena.tick() || this.arena.sim.t - this.arena.t0 >= lim) { this.arena.done = true; break; }
        if (!this.arena.done) continue;
        ind.trials.push(this.arena.result().score);
        this.arena = null; this.t++;
        if (this.t >= this.o.trials) {
          ind.score = ind.trials.reduce((a, v) => a + v, 0) / ind.trials.length;
          this.t = 0; this.i++;
          if (this.i >= this.pop.length) { finished = this.nextGen(); break; }
        }
      }
      return finished;
    }
    nextGen() {
      const pop = this.pop.slice().sort((a, b) => b.score - a.score);
      const scores = pop.map(p => p.score);
      const sum = { gen: this.gen, best: scores[0], mean: scores.reduce((a, v) => a + v, 0) / scores.length, worst: scores[scores.length - 1], median: scores[Math.floor(scores.length / 2)] };
      this.history.push(sum);
      this.best = { brain: this.brainOf(pop[0]), score: pop[0].score, gen: this.gen };
      if (!this.bestEver || pop[0].score >= this.bestEver.score) this.bestEver = { brain: { shape: this.base.shape, w: Float32Array.from(pop[0].w), body: pop[0].body ? Object.assign({}, pop[0].body) : null }, score: pop[0].score, gen: this.gen };
      this.pop = pop;
      const next = [];
      for (let k = 0; k < this.o.elite; k++) next.push({ w: Float32Array.from(pop[k].w), body: pop[k].body ? Object.assign({}, pop[k].body) : null, score: null, trials: [] });
      while (next.length < this.o.pop) next.push(this.child(this.pickParent(), this.pickParent()));
      this.pop = next; this.gen++; this.i = 0; this.t = 0;
      return sum;
    }
    /* Une génération entière d'un coup (tests, Node). */
    runGeneration() { let r = null; while (!(r = this.step(1e9))); return r; }
  }

  const api = { Arena, Bench, Trainer, runTrial, bench, scoreOf, summarize, normScenario, scenarioToJSON, defaults,
    BUILTIN, SCORES, WHERE, scenarioById, wallLine, wallRing };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PetriLab = api;
})(typeof window !== 'undefined' ? window : globalThis);
