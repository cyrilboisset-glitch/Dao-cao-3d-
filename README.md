# DAO 3D — conception de pièces, hors ligne, export STL

Application de CAO/DAO 3D **installable (PWA) et utilisable hors ligne** pour dessiner des pièces
industrielles et les exporter en **STL binaire (mm)** pour l'imprimante **Elegoo Centauri Carbon 2**.
Cibles : téléphone Android (Xiaomi 14T), tablette (Redmi Pad SE), PC Windows.
Interface en français, code et commentaires en anglais.

Moteur géométrique : OpenCascade (B-rep exact) compilé en WebAssembly via [Replicad](https://replicad.xyz),
dans un *web worker*. Affichage : Three.js. Interface : Preact + TypeScript.

## Ce que fait la phase 1

| Domaine | Fonctions |
|---|---|
| Formes 3D | cube, cylindre, sphère, cône ; ajouter / enlever / intersection ; position et axe réglables |
| Esquisse 2D | ligne/polyligne, rectangle, cercle, arc (3 points), polygone régulier, ellipse, **congé 2D**, accroche grille + **accroches objet** (extrémité, milieu, centre, quadrant, intersection, tangente et perpendiculaire depuis le point précédent, « sur la forme »), au choix via le bouton « Types », alignement, cotes modifiables au clavier numérique, poignées à glisser, défaire/refaire, **formes d’aide** (bouton « Aide » : visibles et accrochables mais jamais extrudées), un plan déjà esquissé **rouvre son esquisse** pour la modifier, plans Dessus / Face / Côté ou **directement sur une face** de la pièce (l’origine du plan est alors un coin de la face si elle est rectangulaire — le plus proche du doigt —, ou son centre si elle est circulaire) |
| Opérations | extrusion (sens, symétrique, traversante), révolution (angle, axe), trous (simple, lamé, fraisé, borgne/traversant), **congé et chanfrein 3D** en touchant une arête ou une face (curseur + saisie, aperçu en direct) |
| Navigation | tactile 1 doigt = tourner, 2 doigts = zoomer/déplacer ; souris ; vues prédéfinies ; perspective / orthographique ; ajuster la vue |
| Mesures | distance, angle, dimensions hors tout ; **contrôle d'étanchéité** du maillage |
| Projet | historique des opérations modifiable (toucher une opération pour la rééditer, la supprimer), annuler/rétablir partout, **enregistrement automatique** (IndexedDB), plusieurs projets, export/import (`.dao3d.json`), capture PNG |
| Impression | **export STL binaire**, précision réglable (0,1 / 0,05 / 0,02 / 0,01 mm), vérification du plateau 256³ de la Centauri Carbon 2, avertissement si le maillage n'est pas étanche |
| Filaments | PLA (défaut), PLA+, PLA-CF, PETG, PETG-CF, ABS, ASA, TPU, Nylon, PC + filaments personnalisés ; favoris ★ ; recherche ; dernier filament mémorisé |

### Ce qui n'est PAS dans la phase 1 (voir « Évolutions »)

Contraintes d'esquisse et variables nommées, filetages, coque, symétrie/répétitions, bibliothèque de pièces,
import STL, 3MF/OBJ, volume→masse, assemblages, mises en plan, STEP, SVG/DXF, mode formation.
L'architecture est prête pour elles (voir plus bas) mais rien de cela n'est codé.

## Lancer

```bash
npm install
npm run dev          # serveur de développement (http://localhost:5173, accessible sur le réseau local)
npm run build        # build de production dans dist/ (inclut le service worker hors ligne)
npm run preview      # sert dist/
```

Pour passer à une nouvelle version : bannière « Mettre à jour », ou menu ☰ → **Mise à jour**.

### Installer sur le téléphone / la tablette

Une PWA ne s'installe qu'en **HTTPS** (ou `localhost`). Le plus simple : GitHub Pages.

1. Dans le dépôt GitHub : *Settings → Pages → Source : GitHub Actions*.
2. Fusionner la branche de développement dans `main` : le workflow `.github/workflows/pages.yml`
   construit et publie l'application.
3. Ouvrir l'adresse `https://<utilisateur>.github.io/Dao-cao-3d-/` dans Chrome, attendre « Moteur prêt »
   (premier chargement ≈ 7 Mo compressés), puis menu ⋮ → **Installer l'application**.
4. Passer en mode avion et relancer l'icône : tout doit fonctionner.

## Tests

```bash
npm test             # 87 tests unitaires (moteur, esquisse, accroches, topologie), en Node, sans navigateur
npm run build && npm run test:e2e   # 130+ vérifications dans un vrai Chromium
SHOTS=captures npm run test:e2e     # idem, en gardant des captures d'écran
```

Les tests unitaires comparent les volumes à des **formules exactes** (cube, congé, chanfrein, trous,
révolution via Pappus…) et vérifient l'étanchéité et l'orientation du STL (volume signé).
Le test de bout en bout pilote l'application construite : téléphone (tactile, CDP), tablette,
PC, hors ligne (service worker, mode avion simulé), export STL relu et analysé.

## Architecture

```
src/model      données pures : types, document (liste d'opérations), profils imprimante/filament, topologie
src/sketch     géométrie 2D, entités d'esquisse, analyse des contours (imbrication = matière/trou)
src/engine     moteur : build.ts (opérations → Replicad), mesh.ts (maillage, étanchéité, STL),
               engine.ts (rejeu avec cache), worker.ts + client.ts (thread séparé)
src/ui         viewer.ts (Three.js), SketchEditor, EditPanel, App, Dialogs, ViewerPane
src/app.ts     état de l'application, historique, sessions d'édition, autosave
src/storage.ts IndexedDB (projets + réglages), repli mémoire
vite.config.ts build + génération du service worker (précache, dont le WASM)
```

Principes qui garantissent la fiabilité :

- **Le projet est une liste d'opérations** (paramètres en mm), pas un maillage. La pièce est recalculée en
  rejouant la liste ; un cache de points de reprise ne recalcule que ce qui change.
- **Échec sûr** : une opération qui échoue, ou qui rend un solide non étanche (OpenCascade peut le faire
  sans lever d'erreur), est refusée avec un message clair ; la dernière pièce valide est conservée.
- **Références géométriques, pas d'indices** : une arête arrondie est retrouvée par sa position/longueur,
  un trou par son point et sa normale ; modifier une opération ancienne ne casse pas les suivantes.
- **Calcul en worker** ; pendant qu'on glisse un curseur, maillage léger (tolérance 0,25 mm), maillage fin au relâchement.

## Données et valeurs

- Imprimante : Elegoo Centauri Carbon 2, volume 256 × 256 × 256 mm, buse trempée 350 °C, enceinte fermée
  (source : page produit Elegoo — **à re-vérifier auprès du constructeur**).
- **Jeux de fonctionnement** (filetages, charnières, glissières, détentes) : *aucune valeur n'est codée*. Ils seront
  des paramètres par filament (phase 2), des points de départ à corriger avec une pièce d'essai imprimée.
- Pas de filetage métrique grossier (M3 0,5 · M4 0,7 · M5 0,8 · M6 1,0 · M8 1,25 · M10 1,5 · M12 1,75) :
  stockés dans `src/model/profiles.ts` pour la phase 2 ; toute autre valeur normalisée devra être vérifiée et sourcée avant codage.

## Limites connues (à lire)

- **La Redmi Pad SE n'a pas été testée** (aucun accès à l'appareil). Les tests tactiles ont été faits dans
  Chromium émulant un téléphone et une tablette, avec événements tactiles réels (CDP), mais pas sur le matériel.
  La vitesse de calcul sur la tablette reste à mesurer (prototype `prototype/` + rapport).
- Aucune pièce n'a été imprimée : le STL est vérifié (étanche, orientation sortante, dimensions, volume), mais
  l'essai réel sur la Centauri Carbon 2 reste l'épreuve finale.
- Accroches : l'intersection avec une ellipse est approchée (contour en segments fins) ; les autres sont exactes. Pas d'accroche automatique en 3D, sauf pour la mesure.
- Les mesures se font sur le maillage affiché (≈ 0,05 mm), pas sur la géométrie exacte.
- Le clavier numérique est celui du système (`inputmode="decimal"`), pas un clavier maison.
- Pas de rotation libre des formes (axe X/Y/Z pour cylindre et cône ; autres orientations : esquisse + révolution).
- Premier chargement : ≈ 7 Mo (moteur), puis tout est local.

## Évolutions prévues (architecture déjà en place)

- Phase 2 — **fait : variables nommées** (menu → Variables ; bouton **ƒ** sur chaque réglage : `largeur`, `largeur/2+3`…).
  **Fait : arbre éditable** (Historique : renommer, monter/descendre, désactiver/réactiver, supprimer) et **masse estimée**
  (densité saisie par vous : aucune valeur inventée). **Fait aussi** : contraintes d'esquisse (horizontal, vertical, parallèle,
  perpendiculaire, égal, coïncident, rayons égaux, tangent ; lignes, polylignes et cercles), symétrie et répétitions (linéaire,
  circulaire, miroir), coque, trous pour vis métriques (passage / taraudage, jeux saisis par filament), exports 3MF et OBJ,
  bibliothèque de pièces paramétriques (entretoise, boîte ouverte, plaque percée, tube : cotes = variables) et import STL en
  référence fantôme (affichage seul, non exporté, non conservé).
  **Aussi fait pour finir la phase 2** :
  - filetage hélicoïdal réel (profil ISO 60°) : trou taraudé (case « Filet hélicoïdal réel », profondeur obligatoire) et forme
    « Tige filetée ». Calcul de quelques secondes ; profil simplifié (pas de rayon de raccordement en fond de filet) ;
  - nouvelles formes : prisme (hexagone…), trapèze (queue d'aronde), tige filetée ;
  - contraintes sur toutes les formes d'esquisse (rectangle, polygone, arc, ellipse en plus des lignes et cercles) ;
  - cotes d'esquisse liées aux variables (bouton ƒ dans l'inspecteur de la forme) ;
  - fixations (menu → Bibliothèque et STL → Fixations) : logement d'aimant, d'insert à chaud, de roulement, écrou captif (avec
    glissière), trou de serrure, pion de centrage et son logement, tenon et mortaise, rail et rainure en queue d'aronde,
    rainure et coulisse en T, ergot de fin de course, clip à encliquetage, tenon et fente de quart de tour ;
  - charnières : à axe (articulations imbriquées, trou pour l'axe) et souple (film mince).
  - chanfrein à deux longueurs (angle libre, face A/B inversables).
  - têtes de vis sur une face circulaire (ronde, hexagonale mâle, hexagonale femelle) et filet hélicoïdal sur le côté d'une tige (pas M reconnu depuis le diamètre, sinon 1 mm). Limites : tiges alignées sur X/Y/Z, calcul de plusieurs secondes, petits diamètres (M3) et pas fins parfois refusés.
  - pas de vis larges : pas photo UNC (1/4-20 « Kodak », 3/8-16, 1/2-13, 5/8-11, 3/4-10, valeurs issues de la définition du pouce), trapézoïdal Tr10×2 à Tr24×5, et profils ACME 29° et carré en pas libre, sur tiges et trous taraudés (profil de base, sans jeu). Limite : les profils ACME et carré se règlent sur les tiges, pas dans les trous.
  - filet qui s'adapte au trou : « Tarauder ce trou » sur un trou de n'importe quel diamètre (le diamètre saisi est le diamètre intérieur, le filet est taillé vers l'extérieur de la moitié du pas), puis sur une tige « Adapter à un trou » : pas, profil et diamètre de la tige (cylindre simple) suivent le trou.
  - avertissements d'impression sur les filets (tige, vis, trou taraudé) : profil carré, trapézoïdal ou ACME (flancs trop plats pour s'imprimer debout sans supports) et pas ISO inférieur à 1,5 mm (filet de moins de 4 couches). Règles empiriques FDM pour un axe vertical, couches de 0,2 mm et buse de 0,4 mm, non mesurées sur votre imprimante. L'application ne génère aucun support.
  - jeux de filets selon ISO 965-1 : position h, g, f ou e (filet extérieur), H ou G (filet intérieur), réglable dans « Filament et imprimante » (h et H par défaut depuis la version qui a resserré les jeux, avec 0,2 % du diamètre en plus ; les réglages enregistrés avant sont ramenés à ces valeurs une fois). g/G : 15 + 11 P µm sur le diamètre (vérifié contre des tables publiées) ; f et e sont des approximations ; les autres profils (UNC, Tr, ACME, carré) utilisent les mêmes formules par analogie. Un jeu supplémentaire, saisi par vous, s'ajoute aux filets extérieurs (tiges, vis). Profil ISO : tige, vis et trou taraudé ont la même dent (sommet de 0,2 P, flancs à 30°) ; le trou ajoute 0,0125 P de chaque côté, soit environ 0,025 P de jeu axial à jeu de réglage nul (0,04 mm au pas 1,5).
  - plusieurs projets ouverts en parallèle (menu : projets ouverts, nouveau, fermer, supprimer le projet en cours) ; l'historique d'annulation de chaque projet ouvert est conservé tant que la page reste ouverte.
  - enregistrement automatique renforcé : écritures sérialisées et confirmées par le navigateur (transaction validée), copie de secours de la version remplacée toutes les 5 minutes (8 copies par projet, restauration annulable, menu Projets → Sauvegardes automatiques), copie immédiate si une autre fenêtre a modifié le projet, brouillon de l'opération ouverte (repris au lancement suivant), reprise automatique de la dernière copie si le projet stocké est illisible, nouvelles tentatives avec message en cas d'échec, demande de stockage persistant et affichage de l'espace utilisé. Limite : tout reste sur l'appareil, l'export de projet reste la vraie sauvegarde.
  - liaisons entre deux projets : bouton « Fixation » dans l'esquisse (forme fermée marquée « aide fixation », jamais extrudée, en vert pointillé) ; menu « Liaisons entre projets » : compare les espacements des aides fixation de ce projet et d'un autre projet enregistré (tolérance 0,15 mm, disposition déplacée, tournée ou retournée), propose les fixations qui conviennent aux formes (rond : pion, aimants, vis + insert, vis + écrou captif, quart de tour ; rectangle : tenon-mortaise, queue d'aronde, coulisse en T ; toute forme, triangle compris : tenon et logement de même forme) et ajoute la moitié mâle à un projet, la moitié femelle à l'autre, avec des variables `liaisonN_male_…` / `liaisonN_femelle_…`. Les tailles viennent des formes dessinées, le jeu vaut 0 tant que vous ne l'avez pas saisi. Limites : fixations sur le dessus d'une pièce (face horizontale tournée vers le haut), 8 aides fixation au plus par liaison, pas de charnière ni de crémaillère entre projets pour l'instant.
  Tous les jeux sont à saisir par vous (0 par défaut, jamais inventés) ; les cotes de départ sont génériques, à régler d'après
  la fiche de votre aimant, insert, écrou ou roulement.
  **Limites connues** : fixations posées sur une face horizontale du dessus ; clip à crochet rectangulaire sans pente d'entrée ;
  fente de quart de tour approchée par 7 cylindres sécants ; le STL « de référence » est un simple affichage (un STL ouvert comme pièce, lui, se combine).
- Phase 3 : assemblages, mises en plan 2D, STEP, SVG/DXF. Phase 4 : mode formation.

## Licences

`replicad-opencascadejs` (OpenCascade compilé en WASM) est sous **LGPL-2.1** : correct pour un outil personnel,
à revérifier avant toute distribution (par ex. dans un produit de formation payant). Three.js, Preact, Replicad : MIT.

## Prototype de l'étape 0

`prototype/` : banc d'essai du moteur (vitesse, congé en direct, étanchéité). Conservé pour mesurer la tablette :
`cd prototype && npm install && npm run dev`, puis « Lancer le test complet » et « Copier le rapport ».

## Glossaire et tutoriels

Menu → **Tutoriels et glossaire** : une page par fonction (étapes, astuces, captures d'écran), avec recherche et catégories. Le bouton **?** des panneaux d'édition et de l'esquisse ouvre directement la page concernée.
Les pages sont dans `src/tuto/pages.ts`. Les captures (`src/tuto/img/*.jpg`) sont générées depuis l'application compilée : `npm run build && NODE_PATH=$(npm root -g) node tests/shots/make.cjs`.

## Version HTML autonome et protégée (V2)

Un seul fichier HTML, sans installation ni réseau : `npm run build:standalone && DAO_PASSWORD='…' node tools/make-standalone.mjs dist-v2` produit `DAO3D-V2.html` (application, moteur 3D et captures du glossaire chiffrés en AES-256-GCM, clé dérivée du mot de passe par PBKDF2 1 000 000 itérations) et `DAO3D-V2.zip` (le même fichier zippé). Le mot de passe n'est jamais écrit dans un fichier. Nécessite Edge ou Chrome récent.

## Texte et états de surface

- **Décorations de Noël** (Formes) : étoile, lune, cœur, sapin, flocon, boule, cloche, sucre d'orge (`src/model/deco.ts`).
- **Extruder à l'intérieur** (face plane ou ses bords) : le contour est rentré de l'épaisseur des parois puis enlevé tout droit, avec un fond ou traversant (`src/engine/pocket.ts`).
- **Ouvrir un STL** (menu → « Ouvrir un fichier STL ») : le maillage devient une vraie pièce, dans un nouveau projet, modifiable (esquisse, trou, extrusion, texte, export). Les triangles coplanaires sont réunis en faces (`src/engine/meshsolid.ts`), les parties courbes restent à facettes. Conditions : maillage fermé et 20 000 triangles au plus, sinon il n'est affiché qu'en référence.
- **Texte** (face plane → « Texte sur la face ») : relief ou gravé. La taille de la police, les retours à la ligne et les espaces se calculent pour remplir le rectangle de la face (`src/text/layout.ts`). Police intégrée : Liberation Sans Bold (licence SIL OFL 1.1), réduite au latin (`src/text/fontData.ts`), donc rien à télécharger. Les lettres sont teintées en orange à l'écran ; le STL n'a pas de couleur, l'application indique la hauteur Z où changer de filament.
- **États de surface** (faces → « État de surface (texture) ») : 23 motifs procéduraux (`src/model/texture.ts`) appliqués en **relief réel** : les faces choisies sont raffinées (arêtes coupées en gardant le maillage conforme) puis chaque sommet est déplacé le long de sa normale (`src/engine/texturize.ts`). Le relief est appliqué sur le maillage après toutes les opérations, donc il se retrouve dans l'aperçu et dans les exports STL, 3MF et OBJ. Les bords de face restent plats pour que la pièce reste étanche. Plafond : 450 000 triangles.
