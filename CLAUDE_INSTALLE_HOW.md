# CLAUDE_INSTALLE_HOW — arborescence du projet Pétri

Pétri est une app web locale : un laboratoire de vie artificielle.
- Un serveur Python sert la page et garde les sauvegardes.
- Tout le reste tourne dans le navigateur, en JavaScript et Canvas, sans dépendance.
- Rien à installer : Python 3 suffit, et Node seulement pour les tests.

## Lancer
```
python app.py                         # ouvre le navigateur sur le port 8000, ou le suivant s'il est pris
python app.py --port 8100 --no-browser
node tests/test_sim.js                # tests du moteur, sans navigateur
```

## Arborescence
```
local_app_challenge/
├── app.py                 serveur HTTP local (bibliothèque standard) + API JSON /api/saves
├── CONTRAT_SIM.md         contrat exact entre le moteur (sim.js, lab-core.js) et l'interface
├── PROGRESSION.md         état du projet, historique, prochaines étapes (à lire en premier)
├── CLAUDE_INSTALLE_HOW.md ce fichier
├── saves/                 (créé au premier enregistrement) sauvegardes des mondes en .json
├── tests/
│   └── test_sim.js        tests Node du moteur et de l'atelier (formes libres, scénarios, banc, entraînement)
└── static/                tout ce que sert le serveur
    ├── index.html         structure de la page : bascule Culture / Atelier, panneaux, onglets
    ├── style.css          thème « paillasse de labo » commun + mise en page de la Culture
    │
    ├── sim.js             MOTEUR : écosystème (3 espèces), cerveaux de forme libre, corps,
    │                      reproduction, saisons, carcasses, lignées, sauvegarde, export CSV
    ├── render.js          rendu du monde sur canvas + Petri.drawNet (schéma de n'importe quel réseau)
    ├── charts.js          petits graphiques canvas (courbes avec survol, histogrammes)
    ├── ui.js              la Culture : boucle, outils, caméra, panneaux, sauvegardes, raccourcis
    │
    ├── lab-core.js        ATELIER, cœur sans interface : 13 scénarios, Arena, Bench (banc/duel), Trainer
    ├── lab-store.js       état partagé de l'atelier : bibliothèque + versions, brouillon avec
    │                      annuler/rétablir, réflexes et scénarios perso, passage Culture/Atelier
    ├── lab.js / lab.css   bibliothèque, bandeau du cerveau en cours (repliable), onglet Concevoir
    ├── lab-test.js / lab-test.css   onglets Tester, Comparer, Entraîner, Scénarios
    │
    └── brains.js          ANCIEN onglet « Cerveaux », que la page ne charge plus
                           (à supprimer quand Lucien aura donné son accord)
```

## Ordre de chargement (index.html)
Styles : `style.css` → `lab.css` → `lab-test.css`.

Scripts, dans cet ordre (chaque fichier utilise les précédents) :
`sim.js` → `lab-core.js` → `charts.js` → `render.js` → `lab-store.js` → `lab.js` → `lab-test.js` → `ui.js`

Objets globaux :
- `PetriSim` : le moteur.
- `PetriLab` : le cœur de l'atelier.
- `Petri` : l'interface, avec `Petri.LabStore`, `Petri.Brains`, `Petri.drawNet`, etc.
- `sim.js` et `lab-core.js` marchent aussi sous Node, sans DOM.

## Données gardées
- **Mondes sauvegardés** : fichiers `saves/*.json`, via l'API `/api/saves`, gérée par `app.py`.
- **Atelier** : dans le `localStorage` du navigateur. On y trouve la bibliothèque de cerveaux, les versions, les scénarios et réflexes perso, et des préférences comme `petri.lab.bannerFolded`.
- **Échanges entre utilisateurs** : export et import de fichiers `.json` depuis l'atelier (cerveaux, scénarios, paquets).

## Conventions
- Interface et commentaires en français.
- Les classes CSS ont un préfixe par fichier : `ld-` pour `lab.css`, `lt-` pour `lab-test.css`.
- Thème clair :
  - encre : `#1b2a3a` ;
  - vert pour les valeurs positives : `#0f7f62` ;
  - fuchsia pour les valeurs négatives : `#c8175d` ;
  - police : Bahnschrift.
- Si l'API entre le moteur et l'interface change, mettre `CONTRAT_SIM.md` à jour.
