# Contrat entre le moteur (`static/sim.js`) et l'interface

Ce fichier décrit l'API exposée par `sim.js` (version 2). L'interface ne doit utiliser que ce qui est décrit ici.

## Export global

`window.PetriSim` (ou `module.exports` sous Node) :

```js
{ Sim, VERSION, W, H, NI, NH, NO, NW, HERB, PRED, SCAV, SPECIES, GENES, PARAMS, IN_LABELS, OUT_LABELS, wrap,
  REFLEXES, reflexDefaults, brainFromReflexes, sanitizeBrain }
```

- `W = 1600`, `H = 1000` : taille du monde (torique : ce qui sort d'un côté rentre de l'autre).
- `HERB = 0`, `PRED = 1`, `SCAV = 2`.
- `NI = 18`, `NH = 14`, `NO = 6` : taille du cerveau (entrées, couche cachée, sorties). Avant le 2026-12-05 il était de 12-8-4 ; `load()` convertit encore les anciennes sauvegardes (nouveaux poids à 0).
- `wrap(d, L)` : ramène un écart `d` dans `[-L/2, L/2]`.
- `SPECIES` : tableau indexé par l'id d'espèce :
  ```js
  [{ id: 0, key: 'h', name: 'herbivore',  plural: 'Herbivores',  color: '#5df2c2', baseHue: 160 },
   { id: 1, key: 'p', name: 'prédateur',  plural: 'Prédateurs',  color: '#ff4f8b', baseHue: 338 },
   { id: 2, key: 's', name: 'charognard', plural: 'Charognards', color: '#b48cff', baseHue: 268 }]
  ```
  Couleur d'une créature : `hsl(baseHue + c.g.hue, ...)`.
- `GENES` : gènes évolutifs, pour graphiques et histogrammes :
  ```js
  [{ key: 'speed',  label: 'Vitesse',               lo: 0.6, hi: 3.6, digits: 2 },
   { key: 'vision', label: 'Vision',                lo: 35,  hi: 240, digits: 0 },
   { key: 'size',   label: 'Taille',                lo: 2.5, hi: 10,  digits: 1 },
   { key: 'repro',  label: 'Seuil de reproduction', lo: 0.7, hi: 1.4, digits: 2 },
   { key: 'hue',    label: 'Teinte',                lo: -40, hi: 40,  digits: 0 }]
  ```
- `PARAMS` : réglages exposés à l'utilisateur. L'interface génère ses contrôles à partir de cette liste et écrit dans `sim.params[key]` :
  ```js
  [{ key, label, type: 'range', min, max, step, unit }   // unit : 'perSec' (valeur ×60 « / s »), 'pct' (×100 « % »), 'int', 'x' (« ×1.2 »)
   { key, label, type: 'bool' }]
  ```
  Clés : `foodRate`, `mut`, `maxPop`, `maxFood`, `predCost`, `immigration`, `seasons`, `fertile`, `scavengers`.
- `IN_LABELS` (18) / `OUT_LABELS` (6) : noms des neurones d'entrée et de sortie, pour dessiner le cerveau.
  Entrées : cible direction, cible proximité, danger direction, danger proximité, mur direction, mur proximité, congénère direction, congénère proximité, énergie, mémoire A, mémoire B, biais, mémoire C, mémoire D, digestion, âge, saison, vitesse.
  Sorties : tourner, avancer, mémoire A, B, C, D (les 4 mémoires reviennent en entrées 9, 10, 12, 13).

## Classe `Sim`

```js
const sim = new Sim(seed?)   // seed : entier ; sans seed, une graine aléatoire est tirée
sim.reset(seed?)              // nouveau monde
sim.seed                      // graine du monde actuel (entier, à afficher / partager)
sim.params                    // objet des réglages (voir PARAMS)
sim.tick()                    // avance d'un pas (60 pas = 1 seconde « simulée »)
```

### État lisible
- `sim.t` : nombre de pas.
- `sim.cs` : créatures vivantes (tableau). Champs utiles :
  `id, pid` (parent, 0 pour un fondateur), `lin` (id de lignée), `name` (ex. « Kalo-17 »), `sp`, `x, y, a` (angle radians),
  `g = { speed, vision, size, repro, hue }`, `w` (Float32Array des poids), `gen, energy, age, born, kids, eaten, dead`,
  `inp` (Float32Array NI), `hid` (NH), `out` (NO),
  `hasT, tx, ty` (cible visée), `hasThr, thx, thy` (danger vu), `speedNow`.
  Les poids : `w[j*NI + i]` = entrée i → caché j ; `w[NH*NI + k*NH + j]` = caché j → sortie k.
- `sim.food` : `[{ x, y }]` plantes.
- `sim.meat` : `[{ x, y, e }]` carcasses (e = énergie restante, diminue avec le temps).
- `sim.obs` : `[{ x, y, r }]` murs ronds.
- `sim.zones` : `[{ x, y, r }]` zones fertiles (la nourriture y pousse plus).
- `sim.events` : `[{ t, kind, text }]` journal, le plus récent en dernier (60 max). `kind` : 'info' | 'extinct' | 'record' | 'lineage'.
- `sim.hist` : relevé tous les 20 pas, 600 entrées max ; `sim.histLong` : tous les 400 pas, 600 max.
  Entrée : `{ t, food, meat, season, sp: [stats0, stats1, stats2] }` (`season` = facteur de pousse 0..1.6).
- `sim.maxGen, sim.births, sim.deaths`.

### Méthodes
- `sim.stats(sp)` → `{ n, speed, vision, size, repro, hue, energy, age, gen }` (moyennes ; `gen` = génération max).
- `sim.season()` → `{ phase (0..1), factor, name }` ; `name` = 'printemps' | 'été' | 'automne' | 'hiver', ou `null` si saisons désactivées.
- `sim.geneValues(sp, key)` → tableau des valeurs du gène pour l'espèce.
- `sim.lineages(n = 6)` → `[{ lin, sp, name, alive, total, hue, since }]` triées par nombre de vivants (vivantes seulement).
- `sim.champion(sp, lin?)` → créature vivante avec le plus de descendants (filtrée par lignée si donnée), ou `null`.
- `sim.ancestors(c, max = 10)` → `[{ id, name, gen, kids, born, died, alive }]` du parent vers les plus anciens (`died` = pas de mort ou `null`).
- `sim.byId(id)` → créature vivante ou `null`.
- `sim.addFood(x, y)`, `sim.addObstacle(x, y, r)`, `sim.addZone(x, y, r)`.
- `sim.erase(x, y, r)` : enlève murs, nourriture, carcasses et zones touchés.
- `sim.pick(x, y, r)` → créature la plus proche dans le rayon, ou `null`.
- `sim.spawn(sp, x, y, brain?)` → nouvelle créature fondatrice à cet endroit. `brain` (facultatif) : tableau de `NW` poids fait à la main, vérifié par `sanitizeBrain` ; sans lui, cerveau de fondateur.
- Cerveaux faits à la main : `NW` = nombre de poids ; `REFLEXES` = liste `{ key, label, hint, min, max, step, def }` des réglages d'instinct ; `reflexDefaults()` → `{ key: valeur }` ;
  `brainFromReflexes(r)` → `Float32Array(NW)` ; `sanitizeBrain(tableau)` → `Float32Array(NW)` borné à ±4, ou `null` si invalide (accepte aussi un ancien cerveau 12-8-4, converti).
  L'interface de création est l'atelier (`lab.js`, `lab-test.js`, état dans `lab-store.js`). `Petri.Brains.weightsFor()` donne le cerveau `{ shape, w, body }` choisi pour déposer.
- `sim.clone(c, x?, y?)` → copie exacte (gènes + cerveau), même lignée.
- `sim.kill(c)` : tue la créature (laisse une carcasse).
- `sim.serialize()` → objet JSON (monde complet, version 2). `sim.load(obj)` → charge, lève une erreur si invalide.
- `sim.exportCSV()` → texte CSV de `sim.hist`.

## Cerveaux de forme libre (`sim.js`, depuis le 2026-12-05)

Chaque créature a `c.net` (forme compilée), `c.w` (poids), `c.layers` (valeurs des neurones : `[entrées, caché 1, …, sorties]`),
`c.inp = layers[0]`, `c.hid = layers[1]` (vide sans couche cachée), `c.out` = dernière couche, `c.mem` (8 mémoires A à H),
`c.signal`, `c.force` (Float32Array d'entrées forcées, `NaN` = libre ; pour le débogueur), `c.g.turn` (agilité), `c.g.fov` (champ de vision en degrés).

- **Forme** (`shape`) : `{ inputs: [clés SENSORS], layers: [tailles, 0 à MAX_LAYERS=3 couches, 1 à MAX_N=48 neurones], acts: [une activation par couche cachée + 1 pour la sortie], outputs: [clés OUTPUTS], bias: bool, rec: bool }`.
  `normShape(s)` → forme valide ou `null`. `LEGACY_SHAPE` = forme d'origine 18-14-6. `compile(shape)` → `net` : `{ key, shape, legacy, sizes, nL, wOff, bOff, rOff, nw, neuronOf, oTurn, oMove, … }` (partagé, mis en cache).
- **Rangement des poids** : matrice de la couche L à `net.wOff[L] + j*sizes[L] + i` (neurone i de la couche L → neurone j de la couche L+1) ; puis les biais (`bOff[L] + j`, si `bias`) ; puis le rebouclage des neurones cachés (`rOff[L] + j`, si `rec`).
- **Cerveau échangeable** : `{ shape, w, body }` (body = gènes de corps facultatifs). `sanitizeSpec(o)` le valide (accepte aussi un tableau de poids de forme d'origine) → `{ shape, w: Float32Array, body }` ou `null`. `sim.spawn(sp, x, y, brain)` accepte ce format. `sim.brainOf(c)` → cerveau d'une créature.
- `SENSORS` (43) : `{ key, label, group, hint }`. Les 18 premiers = les anciennes entrées. Groupes : Cible, Danger, Monde, Congénères, Corps, Mémoire, Interne.
- `OUTPUTS` (12) : `turn, move, memA…memH, sprint, signal` (`{ key, label, hint }`). Sortie absente = 0.
- `ACTS` : `tanh, sigmoid, relu, leaky, sin, step, gauss, linear` (`{ key, label }`). `activate(numéro, x)`.
- `BODY` : `{ key, label, lo, hi, step, digits, hint }` pour `speed, vision, size, repro, hue, turn, fov`. `BODY_DEF = { turn: 0.28, fov: 360 }`. `sanitizeBody(b)`.
- `makeBrain(shape, sigma?, rnd?)` (poids à 0 ou tirés au hasard), `reshapeBrain(brain, newShape)` (garde les poids qui se correspondent : entrées et sorties par clé, cachés par numéro), `evalBrain(brain, inputs, state?)` → couches (calcul hors simulation), `weightCount(shape)`.
- **Adresses** : neurone `'i:<capteur>'`, `'h<L>:<n°>'` (couche cachée L à partir de 0), `'o:<sortie>'`. `refPos(shape, ref)` → `{ layer, idx }` ; `posRef(shape, layer, idx)` → adresse ; `nodeLabel(shape, ref)`.
  `linkIndex(shape, de, vers)` (couches voisines), `biasIndex(shape, ref)`, `recIndex(shape, ref)` → indice dans w, ou -1.
- **Réflexes** : `REFLEXES[k].links = [[de, vers, poids, proportionnel?]]` (`de = 'b'` → biais de `vers`, `'r'` → rebouclage). `applyLinks(shape, w, links, s)`, `applyReflexes(w, valeurs, shape?)`, `reflexReport(shape)` → `{ clé: { ok, partial, missing } }`, `brainFromReflexes(valeurs, shape?)`.
- Réglage du monde `params.bodyEvo` : l'agilité et le champ de vision mutent aussi (désactivé par défaut).
- Sauvegarde : une créature à forme libre garde sa forme dans `bs`, ses 8 mémoires dans `m` ; les anciennes sauvegardes se chargent toujours.

## Atelier (`lab-core.js`, `window.PetriLab`, aussi sous Node)

- **Scénario** : voir le commentaire en tête de `normScenario` dans `lab-core.js`. `defaults()`, `normScenario(o)`, `scenarioToJSON(s)`,
  `BUILTIN` (13 scénarios tout faits, `builtin: true`), `scenarioById(id)`, `SCORES` / `WHERE` (`{ key, label, hint? }`), `wallLine(x1,y1,x2,y2,r)`, `wallRing(x,y,R,r)` → `[[x,y,r]]`.
- `new Arena(scn, brain | [brains], { seed, force })` : un essai. `.sim` (un `Sim` à afficher avec `Petri.Renderer`), `.focus` (créature suivie),
  `.teams` (`[{ brain, members, lead }]`), `.tick()` → `false` quand c'est fini, `.done`, `.result()` → `{ t, score, teams: [{ score, meals, ticks, dist, energy, dead, members }] }`.
  Les créatures testées ont `c.team`, `c.dist`, `c.reached` (pas où le but est atteint, -1 sinon).
- `runTrial(scn, brains, seed, maxTicks?)`, `scoreOf(scn, résultat)`, `summarize(valeurs)` → `{ n, mean, sd, min, max, median }`.
- `new Bench(scn, [{ brain, label }], { trials, seed, mode: 'solo' | 'duel' })` : `.step(ms)` (true tant qu'il reste du travail), `.progress` (0 à 1), `.done`, `.run()`,
  `.summary()` → par cerveau `{ label, trials, score, meals, survival, dist (résumés), deaths, scores: [], wins }`. `bench(scn, brain, trials, seed)`.
- `new Trainer(scn, base, { pop, elite, trials, mutRate, mutSize, bigJump, cross, body, seed, freshSeeds, maxTicks, keepStart })` :
  `.step(ms)` → résumé `{ gen, best, mean, worst, median }` quand une génération se termine, sinon `null` ; `.progress`, `.gen`, `.history`, `.best` / `.bestEver` (`{ brain, score, gen }`), `.pop`, `.o` (options, modifiables entre deux générations), `.runGeneration()`.

## État partagé de l'atelier (`lab-store.js`, `window.Petri.LabStore`, navigateur)

- Événements : `on(nom, fn)` → fonction pour se désabonner. Noms : `'draft'` (`{ reason, idx? }`), `'lib'`, `'scenarios'`, `'reflexes'`, `'pick'`, `'view'` (`{ view: 'sim'|'lab' }`), `'tab'` (`{ tab }`).
- Bibliothèque : `list()`, `get(id)`, `specOf(fiche)` → cerveau, `save(fiche, libelléVersion?)`, `remove(id)`, `duplicate(id)`, `restoreVersion(id, k)`, `exportBrains(ids?)`, `exportAll()`, `importFile(file)` (Promise → `{ brains, scenarios, reflexes }`), `download(nom, objet, extension?)`, `ORIGINS`.
  Fiche : `{ id, name, notes, tags, color, sp, fav, origin, parent, shape, w, body, reflexes, created, at, versions: [{ at, label, shape, w, body }], bench }`.
- Brouillon : `draft` = `{ id, name, notes, tags, color, sp, origin, parent, reflexes, brain: { shape, w, body } }`, `dirty`.
  `setBrain(brain, raison, champsEnPlus?)`, `setWeight(indice, valeur, raison?)`, `setMeta({ name, notes, … })`, `newDraft(brain?, meta?)`, `openInDraft(id)`, `commitDraft(nouvelleFiche?, libellé?)`, `draftFromCreature(c)`, `undo()`, `redo()`, `canUndo()`, `canRedo()`.
  Raccourcis gérés par lab-store dans l'atelier : Ctrl+Z, Ctrl+Y, Ctrl+S.
- Réflexes : `listReflexes()` (moteur + perso, `custom: true`), `saveReflex(r)`, `removeReflex(clé)`, `brainFromAllReflexes(valeurs, shape, base?)`.
- Scénarios : `listScenarios()` (tout faits + perso), `getScenario(id)`, `saveScenario(s)` (renvoie le scénario avec son id), `removeScenario(id)`, `exportScenario(s)`.
- Monde : `picked()`, `setPick(id)`, `useForDrop(sp, id)` (choisit le cerveau et revient à la culture), `getSelected()`, `getSim()`.
- Affichage : `view`, `tab`, `showView('sim'|'lab')`, `showTab('design'|'test'|'bench'|'train'|'scn')`, `toast(message, 'info'|'warn'|'err', ms?)`.
- `Petri.drawNet(canvas, net, w, layers?, opts?)` (render.js) dessine n'importe quel réseau et renvoie la mise en page pour les clics.

## Serveur (`app.py`) — sauvegardes

Toutes les réponses sont en JSON. `name` : 1 à 60 caractères, lettres, chiffres, espaces, `-` et `_`.
- `GET /api/saves` → `[{ name, size, mtime }]` (mtime en secondes, plus récent d'abord).
- `GET /api/saves/<name>` → le monde sauvegardé.
- `PUT /api/saves/<name>` (corps = JSON de `sim.serialize()`) → `{ ok: true }`.
- `DELETE /api/saves/<name>` → `{ ok: true }`.
- Erreur → code 4xx/5xx et `{ error: "message" }`.
