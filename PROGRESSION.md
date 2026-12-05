# PROGRESSION — Pétri (laboratoire de vie artificielle)

## Le projet
App web locale lancée par `python app.py` (bibliothèque standard Python, aucune installation). Simulation d'un écosystème : herbivores, prédateurs et charognards avec un petit cerveau neuronal à mémoire qui évolue par sélection naturelle. Front en JS/Canvas sans dépendance.

## Fichiers clés
- `app.py` : serveur HTTP local (port 8000 ou suivant libre, `--port`, `--no-browser`) + API des sauvegardes `/api/saves` (dossier `saves/`).
- `CONTRAT_SIM.md` : API exacte entre le moteur et l'interface (à tenir à jour si on change l'un ou l'autre).
- `static/sim.js` : moteur v2 (3 espèces, cerveaux de **forme libre** : capteurs, couches, activations, sorties, biais, rebouclage ; corps avec agilité et champ de vision ; reproduction, saisons, zones, carcasses, lignées, sauvegarde, CSV). Utilisable sous Node.
- `static/lab-core.js` : cœur de l'atelier sans interface (13 scénarios, `Arena`, `Bench` banc/duel, `Trainer` génétique). Utilisable sous Node.
- `static/lab-store.js` : état partagé de l'atelier (bibliothèque + versions, brouillon avec annuler/refaire, réflexes perso, scénarios perso, bascule Culture/Atelier, `Petri.Brains` pour le monde).
- `static/lab.js` + `lab.css` : bibliothèque, bandeau du cerveau en cours, onglet Concevoir (schéma, forme, poids et matrices, réflexes + créateur, corps, essai à la main, statistiques).
- `static/lab-test.js` + `lab-test.css` : onglets Tester (arène + débogueur), Comparer, Entraîner, Scénarios (éditeur visuel).
- `static/ui.js` : la Culture (boucle, outils, caméra, panneaux, sauvegardes, raccourcis). `static/render.js` : rendu du monde + `Petri.drawNet` (tout réseau).
- `static/index.html` + `static/style.css` : structure (bascule Culture / Atelier des cerveaux) et thème « paillasse de labo ». `tests/test_sim.js` : tests Node.

## Où on en est
La Culture (écosystème v2) marche comme avant, et un bouton en haut de l'écran bascule vers l'**Atelier des cerveaux** (plein écran ; la culture se met en pause pendant ce temps).
L'atelier est vérifié dans Chrome headless (captures, aucune erreur console) : bibliothèque + modèles prêts, conception libre (forme, poids, matrices, réflexes perso, corps, essai à la main),
test en direct avec débogueur, banc d'essai / duel / tournée des scénarios, entraînement génétique, éditeur de scénarios, dépôt d'un cerveau de forme libre dans le monde, « Ouvrir ce cerveau dans l'atelier » depuis la fiche Spécimen.
Les 5 onglets de l'atelier sont des tableaux de bord qui tiennent sur un écran (chaque colonne défile seule) ; le bandeau du haut se replie sur une ligne.
Moteur : 0,47 ms/pas (0,4 avant), 0 extinction sur les graines testées.
Pas encore essayé à la main : tous les clics et glissés fins (matrices à la molette, éditeur de scénarios à la souris, points d'arrêt, entrées forcées).
Dernière mise à jour : 2026-12-05

## Prochaines étapes
- [ ] Lucien essaie l'atelier à la main (surtout l'éditeur de scénarios, les matrices, le débogueur) et dit ce qui manque ou gêne
- [ ] Supprimer `static/brains.js` (ancien onglet Cerveaux, plus chargé par la page : gardé en attendant l'accord de Lucien)
- [ ] Atelier : navigation au clavier dans le schéma et les matrices, réordonner les capteurs à la main, tableau des couches cachées dans le débogueur
- [ ] Relire le thème en détail sur mobile (l'atelier tient en une colonne mais n'a été vu qu'en capture 420 px)
- [ ] Équilibrage des charognards (s'éteignent encore sur certaines graines, l'immigration les rattrape)

## Historique récent (3 dernières entrées, du plus récent au plus ancien)
### 2026-12-05 (nuit, 3) — tous les onglets de l'atelier en tableau de bord
- Concevoir (`lab.js`, `lab.css`) : schéma à gauche sur toute la hauteur (il défile si le réseau est plus haut), sections à droite avec les boutons fixes en haut et le contenu qui défile. Le schéma se redessine aussi quand la hauteur change ; l'infobulle suit le défilement.
- Comparer : réglages dans une colonne à gauche, résultats à droite ; le nuage de points se redessine à la nouvelle largeur.
- Entraîner : réglages | progression (courbe qui prend la hauteur) | le meilleur (arène « Voir le meilleur jouer » qui s'agrandit) + les 10 meilleurs. Libellé « génération » de la courbe passé sous les numéros (il chevauchait le 4).
- Scénarios : liste compacte à gauche ; éditeur à droite avec boutons Enregistrer/Tester/Entraîner/Fermer dans l'en-tête, outils sur toute la largeur, plan et réglages côte à côte.
- Bandeau du cerveau en cours repliable (bouton « Replier » / « Tout afficher », choix gardé dans `petri.lab.bannerFolded`) : replié, il garde nom, espèce, état, Annuler, Rétablir, Enregistrer.
- Plus de 1250 px : 3 colonnes ; 901-1250 px : 2 colonnes ; 900 px et moins : tout empilé, la page défile comme avant.
- Vérifié dans Chrome headless à 1500×950, 1180×760 et 420×900 (avec une comparaison, un entraînement et l'éditeur ouverts) : aucun défilement de page au-dessus de 900 px, aucune erreur console.
### 2026-12-05 (nuit, 2) — onglet Tester en tableau de bord sur un écran
- `lab-test.js` : gabarit de l'onglet Tester refait (mêmes id, même logique) : réglages en haut ; arène + barre de l'essai + traceur à gauche ; mesures, essais d'avant, points d'arrêt et journal au milieu (colonne qui défile seule) ; créature inspectée (schéma + valeurs, entrées forcées) à droite. Redessin des graphiques quand la fenêtre change de taille. Description du scénario sur une ligne (texte complet au survol).
- `lab-test.css` : grille plein écran (`.lt-dash`, `#lw-test` sans défilement). Sous 1250 px de large ou 820 px de haut : barre de l'essai sur une ligne, débogueur sous l'arène. Sous 900 px : tout l'un sous l'autre, la page défile.
- Vérifié dans Chrome headless à 1920×1080, 1500×950 et 1180×760 : aucun défilement de page, aucune erreur console, traceur rempli par clic sur les neurones.
### 2026-12-05 (nuit) — Atelier des cerveaux (mode agentique)
- Moteur (`sim.js`, session principale) : cerveaux de forme libre (43 capteurs dont 25 nouveaux, 12 sorties dont sprint/signal/mémoires E-H, 8 activations, 0 à 3 couches de 1 à 48 neurones, biais, rebouclage), adresses de neurones et réflexes en liste de liens, `reshapeBrain`, `evalBrain`, entrées forcées, corps `turn`/`fov` (cône de vision) + réglage `bodyEvo`. Sauvegarde : champ `bs` + 8 mémoires, anciennes sauvegardes toujours lisibles.
- Nouveaux `lab-core.js` et `lab-store.js` (session principale), bascule Culture/Atelier dans `index.html`/`style.css`, `ui.js` (pause pendant l'atelier, bouton « Ouvrir ce cerveau dans l'atelier », raccourcis), `render.js` (`drawNet`, cône de vision), `CONTRAT_SIM.md` (sections Atelier).
- Agent A (Sonnet) : `lab.js` + `lab.css`. Agent B (Sonnet) : `lab-test.js` + `lab-test.css`. Relus et testés par la session principale.
- Corrigé en route : « null » affiché dans les fiches (append natif, `lab.js`), bouton de vitesse ×1 invisible dans la Culture (texte blanc sur blanc, `style.css`).
- Tests Node : formes libres (monde mixte, sauvegarde, changement de forme, cerveau sans couche cachée qui mange, entrées forcées), 13 scénarios, banc reproductible, duel, entraînement qui apprend à manger.

## Historique ancien (résumé)
- 2026-12-05 (soir) : onglet « Cerveaux » (réflexes d'instinct, `brainFromReflexes`, `spawn` avec cerveau, `static/brains.js`, bibliothèque `petri.brains.v1`), remplacé ensuite par l'Atelier.
- 2026-12-05 (après-midi, 2) : cerveau agrandi 12-8-4 → 18-14-6 (mémoires C/D, digestion, âge, saison, vitesse) ; anciennes sauvegardes converties ; 0,32 → 0,4 ms/pas, sauvegardes ~680 Ko.
- 2026-12-05 (fin de journée) : rework visuel « paillasse de labo » (thème clair, gélose ambrée, créatures en colorants dessinées en « multiply », Bahnschrift, onglets en intercalaires, HUD sur une plaque).
- 2026-12 (après-midi) : mutation des poids à deux échelles (75 % σ=0,12, 25 % σ=0,5, bornés à ±4) ; instinct « faim » dans les fondateurs essayé puis rejeté (charognards moins nombreux).
- 2026-12 (nuit) : curseur de vitesse continu ×0,25 à ×50 (log) + touches , et . (ui.js, index.html, style.css).
- 2026-12 : création du projet (serveur, simulation, interface, équilibrage des prédateurs), puis grosse passe v2 en mode agentique : moteur v2 (charognards, carcasses, mémoire, saisons, zones fertiles, lignées, graine, sauvegarde, CSV), API de sauvegarde dans `app.py`, interface réécrite d'après `CONTRAT_SIM.md`, tests Node.

## Décisions importantes
- Idée choisie par Lucien : laboratoire de vie artificielle.
- Atelier (2026-12-05, choix de Lucien) : chaque onglet tient sur un écran, les colonnes défilent seules plutôt que la page ; bandeau du haut repliable (plutôt que compacté d'office).
- Fondateurs avec un léger instinct (viser, fuir, éviter les murs) pour que l'évolution démarre ; option de réintroduction en cas d'extinction.
- 2026-12-05 : Lucien veut tout améliorer (monde/outils, données, simulation, finition) en mode agentique, quota large. Découpage : moteur + serveur par la session principale (besoin de tests Node), interface par un agent, contrat d'API écrit d'abord pour éviter qu'ils se marchent dessus.
- Stabilité des prédateurs obtenue par la digestion (70 pas sans manger après une proie) plutôt que par l'immigration.
- Les prédateurs ne visent un charognard que s'ils ne voient aucun herbivore, et ne le tuent qu'une fois sur 4 (carapace) : sinon les charognards disparaissaient à chaque crise des herbivores.
- Sauvegarde arrondie à 4 décimales (fichier ~280-750 Ko) : un monde rechargé évolue de façon proche mais pas identique au bit près.
- Graine : un mot est accepté dans l'interface (haché en nombre).
- 2026-12-05 (nuit) : choix de Lucien pour l'atelier : forme libre du cerveau ; réflexes perso, nouveaux capteurs, corps, paramètres de scénario ; scénarios + éditeur, banc/duel, entraînement, débogueur ; mode agentique, quota large. L'atelier est un espace plein écran séparé (bascule en haut), plus un onglet du panneau.
- La culture se met en pause quand on ouvre l'atelier (le processeur sert aux tests et à l'entraînement).
- Cerveaux de formes différentes : pas de croisement entre eux (reproduction clonale). La forme d'origine garde exactement l'ancien rangement des poids (sauvegardes et tests inchangés).
- Capteurs ajoutés calculés seulement si un cerveau les utilise (`net.need`) ; l'ordre de `SENSORS` est figé (sense() utilise des numéros, un test le vérifie).
- Agilité et champ de vision n'évoluent dans la Culture que si le réglage `bodyEvo` est coché (pour ne pas changer l'équilibre testé).
- Arène de test : pas de naissances (maxPop 1), prédateurs et proies « maintenus » à énergie constante.
- `brains.js` n'est plus chargé mais pas supprimé (suppression de fichier : attendre l'accord de Lucien).
- 2026-12-05 : direction visuelle choisie par Lucien, « paillasse de labo » (thème clair, gélose ambrée, colorants). Pour ne pas retomber dans le look générique : pas de fond sombre néon, pas d'étiquettes en majuscules, Bahnschrift plutôt qu'une police mono. Les créatures sont dessinées en « multiply » (et non plus « lighter », qui blanchit tout sur fond clair).

## Problèmes connus / bugs
- Charognards encore fragiles selon la graine (graines testées 42/9/123 : 0 à 5 extinctions sur 30 000 pas, rattrapées par l'immigration).
- L'écosystème reste chaotique : une lignée d'herbivores finit souvent par dominer (c'est la sélection naturelle, pas un bug).

## Comment lancer / tester
- `python app.py` puis http://localhost:8000 (`python app.py --port 8100 --no-browser` pour un autre port sans ouvrir le navigateur).
- Tests moteur + atelier : `node tests/test_sim.js [pas] [graine]` (reproductibilité, sauvegarde, formes libres, scénarios, banc, entraînement, dynamique longue).
- Atelier : bouton « Atelier des cerveaux » en haut de l'écran. Raccourcis dans l'atelier : Ctrl+Z, Ctrl+Y, Ctrl+S.
- Raccourcis : touche H ou ? dans l'app.
