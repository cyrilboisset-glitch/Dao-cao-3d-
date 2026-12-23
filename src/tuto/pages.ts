// Tutorial pages: one per function of the app. Screenshots are generated from the real app by tests/shots/make.cjs
// (src/tuto/img/<shot>.jpg). In the text, **bold** marks a button or a label as it appears on screen.

export interface TutoShot { img: string; caption: string }
export interface TutoPage {
  id: string;
  cat: string;
  title: string;
  /** One line shown in the list. */
  summary: string;
  /** Where to find the function on screen. */
  where: string;
  steps: string[];
  tips?: string[];
  shots: TutoShot[];
  see?: string[];
  /** Extra search words. */
  words?: string;
}

export const CATEGORIES: { id: string; label: string }[] = [
  { id: "base", label: "Prise en main" },
  { id: "formes", label: "Formes de base" },
  { id: "esquisse", label: "Esquisse 2D" },
  { id: "ops", label: "Opérations 3D" },
  { id: "filets", label: "Vis, filets et trous" },
  { id: "organiser", label: "Organiser et mesurer" },
  { id: "biblio", label: "Bibliothèque et STL" },
  { id: "projets", label: "Projets, export, réglages" },
];

export const PAGES: TutoPage[] = [
  // ------------------------------------------------------------------------------------------------ prise en main
  {
    id: "ecran", cat: "base", title: "Découvrir l'écran", summary: "Les zones de l'application et à quoi elles servent.",
    where: "Écran principal.",
    steps: [
      "**En haut** : le menu (☰), le nom du projet (touchez-le pour le renommer), l'état d'enregistrement, puis **Annuler** et **Rétablir**.",
      "**Au centre** : la vue 3D de la pièce. À droite, trois boutons : ajuster la vue, **Persp**/**Ortho** et **Vues**.",
      "**En bas** : les quatre outils **Formes**, **Esquisse**, **Mesurer** et **Historique**.",
      "Quand vous touchez une face ou une arête, un petit menu propose les opérations possibles à cet endroit.",
      "Tout est enregistré automatiquement sur l'appareil : le mot « Enregistré » sous le nom du projet le confirme.",
    ],
    shots: [{ img: "ecran-1", caption: "L'écran principal avec une pièce. Les boutons ronds à droite pilotent la vue." }],
    see: ["gestes", "vues", "annuler"],
  },
  {
    id: "gestes", cat: "base", title: "Tourner, zoomer, déplacer la vue", summary: "Les gestes pour regarder la pièce sous tous les angles.",
    where: "Zone 3D, au centre de l'écran.",
    steps: [
      "**Tourner** : glissez avec un doigt (ou clic gauche avec la souris).",
      "**Déplacer** : glissez avec deux doigts (ou clic droit).",
      "**Zoomer** : pincez avec deux doigts (ou molette de la souris).",
      "**Ajuster** : touchez le bouton aux quatre coins (ou la touche F) pour recentrer la pièce.",
      "Touchez dans le vide pour désélectionner.",
    ],
    tips: ["Sur PC : les touches 1 à 7 donnent les vues standard."],
    shots: [{ img: "gestes-1", caption: "Le bouton « Ajuster » (entouré) recentre la pièce dans l'écran." }],
    see: ["vues", "ortho"],
  },
  {
    id: "vues", cat: "base", title: "Vues préréglées", summary: "Dessus, face, côté… en un toucher.",
    where: "Bouton **Vues**, à droite de la vue 3D.",
    steps: [
      "Touchez **Vues**.",
      "Choisissez : **Isométrique**, **Dessus**, **Dessous**, **Face**, **Arrière**, **Gauche** ou **Droite**.",
      "La caméra se place et la pièce est recadrée.",
    ],
    tips: ["Les vues de face (Dessus, Face…) sont idéales pour mesurer ou pour choisir une face à dessiner."],
    shots: [{ img: "vues-1", caption: "La liste des vues." }],
    see: ["ortho", "gestes"],
  },
  {
    id: "ortho", cat: "base", title: "Perspective ou orthographique", summary: "Deux façons de projeter la pièce.",
    where: "Bouton **Persp** / **Ortho**, à droite de la vue 3D.",
    steps: [
      "Touchez le bouton pour passer de **Persp** (perspective, comme l'œil) à **Ortho** (orthographique, sans déformation).",
      "En orthographique, les arêtes parallèles restent parallèles : c'est mieux pour juger des proportions.",
    ],
    tips: ["Sur PC, la touche O fait la même chose."],
    shots: [{ img: "ortho-1", caption: "Le bouton Persp/Ortho (entouré)." }],
    see: ["vues"],
  },
  {
    id: "selection", cat: "base", title: "Sélectionner une face ou une arête", summary: "Toucher la pièce pour agir dessus.",
    where: "Directement sur la pièce.",
    steps: [
      "Touchez une **face** : elle devient orange et un menu apparaît (**Congé**, **Chanfrein**, **Trou**, **Coque**, **Esquisse sur la face**).",
      "Touchez une **arête** (le trait entre deux faces) : elle est mise en évidence et le menu propose **Congé** et **Chanfrein**.",
      "Touchez plusieurs arêtes pour les traiter ensemble.",
      "**Désélectionner** (ou toucher dans le vide) efface la sélection.",
    ],
    tips: ["Si vous touchez près d'une arête, c'est l'arête qui est choisie : touchez plus au centre de la face pour la sélectionner."],
    shots: [
      { img: "selection-1", caption: "Une face sélectionnée et son menu." },
      { img: "selection-2", caption: "Une arête sélectionnée : congé et chanfrein." },
    ],
    see: ["trou", "conge", "chanfrein", "coque", "esquisse-face"],
  },
  {
    id: "annuler", cat: "base", title: "Annuler et rétablir", summary: "Revenir en arrière sur n'importe quelle action.",
    where: "En haut à droite : flèches **Annuler** et **Rétablir**.",
    steps: [
      "Touchez **Annuler** (flèche vers la gauche) pour défaire la dernière action.",
      "Touchez **Rétablir** pour la refaire.",
      "Chaque projet ouvert garde son propre historique d'annulation tant que la page reste ouverte.",
    ],
    tips: ["Sur PC : Ctrl+Z et Ctrl+Y. Pendant la saisie d'une opération, la touche Échap l'annule."],
    shots: [{ img: "annuler-1", caption: "Les boutons Annuler et Rétablir (entourés)." }],
    see: ["historique"],
  },
  {
    id: "hors-ligne", cat: "base", title: "Installer, hors ligne, mise à jour", summary: "Utiliser l'application sans internet.",
    where: "Menu ☰ → **Installer l'application** (si proposé) et **Mise à jour** (tout en bas).",
    steps: [
      "Ouvrez l'application une première fois avec du réseau : elle se télécharge entièrement (environ 24 Mo).",
      "Installez-la : dans Chrome, menu ⋮ → **Installer l'application** ; sur PC, icône d'installation dans la barre d'adresse.",
      "Ensuite, elle fonctionne **sans réseau** : calcul, dessin, export, tout est local.",
      "Quand une nouvelle version est prête, une bannière **Nouvelle version disponible** apparaît : touchez **Mettre à jour**. Votre projet est enregistré avant le rechargement.",
      "Pour vérifier vous-même : menu ☰ → **Mise à jour**. S'il y a une nouvelle version, elle est téléchargée et l'application redémarre ; sinon elle indique que vous avez la dernière.",
    ],
    tips: ["La ligne **Mise à jour** du menu affiche la date de la version installée.", "Juste après une publication, le serveur peut mettre une dizaine de minutes à proposer la nouvelle version."],
    shots: [{ img: "hors-ligne-1", caption: "Le bouton « Mise à jour », en bas du menu principal." }],
    see: ["projets", "aide"],
  },

  // ------------------------------------------------------------------------------------------------ formes de base
  {
    id: "forme-cube", cat: "formes", title: "Cube / pavé", summary: "Un parallélépipède aux dimensions voulues.",
    where: "**Formes** → **Cube / pavé**.",
    steps: [
      "Touchez **Formes** puis **Cube / pavé**.",
      "Réglez la **largeur**, la **profondeur** et la **hauteur** avec les curseurs, ou touchez le chiffre pour taper la valeur (en mm).",
      "Le bouton **ƒ** à côté d'un réglage permet d'y mettre une formule ou une variable.",
      "Touchez **Valider** (✓) pour valider, ou **Annuler** pour abandonner.",
    ],
    tips: ["Sur une pièce existante, la nouvelle forme se pose sur le dessus de la pièce."],
    shots: [{ img: "forme-cube-1", caption: "Les réglages du cube : largeur, profondeur, hauteur." }],
    see: ["forme-position", "formes-modes", "variables"],
  },
  {
    id: "forme-cylindre", cat: "formes", title: "Cylindre", summary: "Un cylindre ou un tube plein, dans l'axe voulu.",
    where: "**Formes** → **Cylindre**.",
    steps: [
      "Touchez **Formes** puis **Cylindre**.",
      "Réglez le **diamètre** et la **hauteur**.",
      "Choisissez la **direction de l'axe** : Z (vers le haut), X ou Y.",
      "Validez avec **Valider**.",
    ],
    tips: ["Un cylindre entier est reconnu comme une « tige » : vous pourrez y tailler un filet ou une tête de vis."],
    shots: [{ img: "forme-cylindre-1", caption: "Réglages du cylindre : diamètre, hauteur, direction de l'axe." }],
    see: ["filet-tige", "tetes-vis", "forme-position"],
  },
  {
    id: "forme-sphere", cat: "formes", title: "Sphère", summary: "Une boule de diamètre réglable.",
    where: "**Formes** → **Sphère**.",
    steps: ["Touchez **Formes** puis **Sphère**.", "Réglez le **diamètre**.", "Sa position est celle de son **centre** (voir Position et axe).", "Validez avec **Valider**."],
    shots: [{ img: "forme-sphere-1", caption: "Réglage du diamètre de la sphère." }],
    see: ["forme-position"],
  },
  {
    id: "forme-cone", cat: "formes", title: "Cône et tronc de cône", summary: "Du cône pointu au tronc de cône.",
    where: "**Formes** → **Cône**.",
    steps: [
      "Touchez **Formes** puis **Cône**.",
      "Réglez le **diamètre de la base**, le **diamètre du haut** (0 pour une pointe) et la **hauteur**.",
      "Choisissez la direction de l'axe, puis validez.",
    ],
    shots: [{ img: "forme-cone-1", caption: "Réglages du cône : base, haut, hauteur." }],
    see: ["forme-position"],
  },
  {
    id: "forme-prisme", cat: "formes", title: "Prisme (hexagone, etc.)", summary: "Un prisme régulier à n côtés.",
    where: "**Formes** → **Prisme (hexagone…)**.",
    steps: [
      "Touchez **Formes** puis **Prisme (hexagone…)**.",
      "Réglez le **nombre de côtés** (6 = hexagone, entre 3 et 64) et la **hauteur**.",
      "Le réglage de taille est le rayon du cercle qui passe par les sommets.",
      "Choisissez la direction de l'axe, puis validez.",
    ],
    tips: ["Utile pour une tête de vis hexagonale ou une poche d'écrou."],
    shots: [{ img: "forme-prisme-1", caption: "Un prisme à 6 côtés (hexagone)." }],
    see: ["tetes-vis", "forme-position"],
  },
  {
    id: "forme-trapeze", cat: "formes", title: "Trapèze / queue d'aronde", summary: "Une section trapézoïdale extrudée, pour les glissières.",
    where: "**Formes** → **Trapèze / queue d'aronde**.",
    steps: [
      "Touchez **Formes** puis **Trapèze / queue d'aronde**.",
      "Réglez la **largeur du bas**, la **largeur du haut**, la **longueur** (selon Y) et la **hauteur**.",
      "Validez avec **Valider**.",
    ],
    tips: ["Largeur du haut plus grande que celle du bas : c'est une queue d'aronde, qui retient la pièce qui y coulisse."],
    shots: [{ img: "forme-trapeze-1", caption: "Réglages du trapèze." }],
    see: ["fixations"],
  },
  {
    id: "forme-tige", cat: "formes", title: "Tige filetée", summary: "Une tige avec un vrai filet hélicoïdal.",
    where: "**Formes** → **Tige filetée**.",
    steps: [
      "Touchez **Formes** puis **Tige filetée**.",
      "Réglez le **diamètre nominal**, le **pas** et la **longueur**.",
      "Réglez le **jeu du filet** (position ISO 965 et jeu en plus) : voir la page Jeux de filets.",
      "Validez : le calcul du filet prend quelques secondes.",
    ],
    tips: ["Ajoutez le filet en dernier dans votre projet : le calcul est long."],
    shots: [{ img: "forme-tige-1", caption: "Réglages de la tige filetée et de son jeu." }],
    see: ["jeux-filets", "filet-tige"],
  },
  {
    id: "formes-noel", cat: "formes", title: "Décorations de Noël", summary: "Étoile, lune, cœur, sapin, flocon, boule, cloche, sucre d'orge.",
    where: "Barre du bas → **Formes** → **Décorations de Noël**.",
    steps: [
      "Touchez une décoration : elle apparaît à plat.",
      "Réglez la **taille** (la hauteur, ou le diamètre pour l'étoile) et l'**épaisseur**.",
      "Selon la forme : **nombre de branches** (étoile), **largeur** du croissant (lune), des branches (flocon) ou de la canne.",
      "Validez avec **Valider**.",
    ],
    tips: [
      "La boule et la cloche ont déjà un anneau pour le fil. Sur les autres formes, touchez le dessus puis **Trou**.",
      "Pour un emporte-pièce ou un contour ajouré : touchez le dessus, puis **Extruder à l'intérieur** → **Traversant**.",
    ],
    shots: [
      { img: "formes-noel-1", caption: "Les décorations dans la liste des formes." },
      { img: "formes-noel-2", caption: "Les réglages d'une étoile." },
    ],
    see: ["extrusion-interieure", "trou"],
    words: "noel noël etoile lune coeur sapin flocon boule cloche deco sucre orge",
  },
  {
    id: "forme-position", cat: "formes", title: "Position et axe d'une forme", summary: "Placer une forme au millimètre.",
    where: "Panneau de réglage d'une forme → **Position**.",
    steps: [
      "Dans le panneau de réglage, ouvrez **Position (centre de la base)**.",
      "Réglez **X**, **Y** et **Z** en mm. La position est celle du centre de la base (du centre pour une sphère).",
      "Pour un cylindre, un cône ou un prisme, le sélecteur **Direction de l'axe** oriente la forme selon Z, X ou Y.",
    ],
    shots: [{ img: "forme-position-1", caption: "Le volet Position déplié, avec X, Y et Z." }],
    see: ["formes-modes"],
  },
  {
    id: "formes-modes", cat: "formes", title: "Ajouter, enlever ou intersection", summary: "Combiner une forme avec la pièce existante.",
    where: "Panneau de réglage d'une forme → **Opération**.",
    steps: [
      "**Ajouter** : la forme est fusionnée avec la pièce (par défaut).",
      "**Enlever** : la forme est retirée de la pièce, comme un emporte-pièce.",
      "**Intersection** : on ne garde que la partie commune.",
      "Le choix est modifiable plus tard, depuis l'historique.",
    ],
    tips: ["Pour un trou rectangulaire : ajoutez un cube en mode Enlever et placez-le avec Position."],
    shots: [{ img: "formes-modes-1", caption: "Le choix Ajouter / Enlever / Intersection." }],
    see: ["forme-position", "historique"],
  },

  // ------------------------------------------------------------------------------------------------ esquisse
  {
    id: "esquisse-plan", cat: "esquisse", title: "Commencer une esquisse sur un plan", summary: "Choisir le plan de dessin de départ.",
    where: "**Esquisse** (en bas).",
    steps: [
      "Touchez **Esquisse**.",
      "Choisissez un plan : **Dessus (XY)**, **Face (XZ)** ou **Côté (YZ)** (les trois plans de base).",
      "L'éditeur de dessin 2D s'ouvre. Dessinez, puis touchez **Terminer**.",
      "Si une esquisse existe déjà sur ce plan, elle est **rouverte** avec tous ses dessins modifiables.",
    ],
    shots: [{ img: "esquisse-plan-1", caption: "Le choix du plan." }],
    see: ["esquisse-face", "esquisse-rouvrir", "extrusion"],
  },
  {
    id: "esquisse-face", cat: "esquisse", title: "Esquisser sur une face de la pièce", summary: "Dessiner directement sur une face plane.",
    where: "Touchez une face plane → **Esquisse sur la face**.",
    steps: [
      "Touchez une face plane de la pièce.",
      "Dans le menu, touchez **Esquisse sur la face**.",
      "L'origine du plan se place sur le **coin le plus proche** de l'endroit touché (face rectangulaire), ou au **centre** (face ronde).",
      "Dessinez, puis touchez **Terminer**.",
    ],
    tips: ["Les formes dessinées uniquement pour vous aider peuvent être marquées « Aide » : elles ne seront pas extrudées."],
    shots: [{ img: "esquisse-face-1", caption: "Le menu d'une face avec « Esquisse sur la face »." }, { img: "esquisse-face-2", caption: "L'esquisse ouverte sur la face." }],
    see: ["aide-forme", "extrusion"],
  },
  {
    id: "outil-selection", cat: "esquisse", title: "Sélectionner, déplacer, supprimer un dessin", summary: "Modifier ce qui est déjà dessiné.",
    where: "Éditeur d'esquisse → outil **Sélection**.",
    steps: [
      "Touchez l'outil **Sélection**, puis touchez une forme : ses cotes apparaissent.",
      "Glissez la forme pour la **déplacer**, ou glissez l'un de ses points pour la **modifier**.",
      "Touchez une cote pour changer sa valeur.",
      "**Supprimer** efface la forme choisie ; **Défaire** / **Refaire** annulent ou rétablissent.",
    ],
    shots: [{ img: "outil-selection-1", caption: "Un rectangle sélectionné, avec ses cotes." }],
    see: ["cotes", "contraintes"],
  },
  {
    id: "outil-ligne", cat: "esquisse", title: "Ligne et polyligne", summary: "Tracer des segments reliés.",
    where: "Éditeur d'esquisse → outil **Ligne**.",
    steps: [
      "Touchez **Ligne**.",
      "Touchez chaque point l'un après l'autre.",
      "Touchez le **premier point** pour fermer la forme, ou **Terminer la ligne** pour la laisser ouverte.",
    ],
    tips: ["Une forme fermée peut être extrudée ; une ligne ouverte ne le peut pas (mais sert de repère)."],
    shots: [{ img: "outil-ligne-1", caption: "Un contour fermé tracé à la ligne." }],
    see: ["accroches", "extrusion"],
  },
  {
    id: "outil-rectangle", cat: "esquisse", title: "Rectangle", summary: "Un rectangle en deux touchers.",
    where: "Éditeur d'esquisse → outil **Rectangle**.",
    steps: ["Touchez **Rectangle**.", "Touchez un coin, puis le coin opposé (ou glissez).", "Réglez ensuite ses cotes avec l'outil **Sélection**."],
    shots: [{ img: "outil-rectangle-1", caption: "Un rectangle dessiné." }],
    see: ["cotes", "outil-selection"],
  },
  {
    id: "outil-cercle", cat: "esquisse", title: "Cercle", summary: "Un cercle par son centre et son rayon.",
    where: "Éditeur d'esquisse → outil **Cercle**.",
    steps: ["Touchez **Cercle**.", "Touchez le **centre**, puis un point du cercle.", "Changez le diamètre en touchant sa cote."],
    shots: [{ img: "outil-cercle-1", caption: "Un cercle dessiné." }],
    see: ["cotes"],
  },
  {
    id: "outil-arc", cat: "esquisse", title: "Arc", summary: "Un arc de cercle par trois points.",
    where: "Éditeur d'esquisse → outil **Arc**.",
    steps: ["Touchez **Arc**.", "Touchez le **début**, la **fin**, puis un point par lequel passe l'arc."],
    shots: [{ img: "outil-arc-1", caption: "Un arc tracé." }],
    see: ["outil-ligne"],
  },
  {
    id: "outil-polygone", cat: "esquisse", title: "Polygone régulier", summary: "Triangle, hexagone, etc.",
    where: "Éditeur d'esquisse → outil **Polygone**.",
    steps: ["Touchez **Polygone**.", "Réglez le **nombre de côtés** dans la barre en bas.", "Touchez le **centre**, puis un **sommet**."],
    shots: [{ img: "outil-polygone-1", caption: "Un hexagone dessiné." }],
    see: ["forme-prisme"],
  },
  {
    id: "outil-ellipse", cat: "esquisse", title: "Ellipse", summary: "Un cercle aplati.",
    where: "Éditeur d'esquisse → outil **Ellipse**.",
    steps: ["Touchez **Ellipse**.", "Touchez le **centre**, puis le **coin de la boîte** qui entoure l'ellipse."],
    shots: [{ img: "outil-ellipse-1", caption: "Une ellipse dessinée." }],
    see: ["cotes"],
  },
  {
    id: "conge-2d", cat: "esquisse", title: "Congé 2D (coin arrondi)", summary: "Arrondir un coin d'une forme dessinée.",
    where: "Éditeur d'esquisse → outil **Congé 2D**.",
    steps: ["Touchez **Congé 2D**.", "Touchez un coin d'une forme.", "Réglez le **rayon**."],
    shots: [{ img: "conge-2d-1", caption: "Un coin arrondi sur un rectangle." }],
    see: ["conge"],
  },
  {
    id: "accroches", cat: "esquisse", title: "Grille et accroches", summary: "Faire coller les points sur la grille et les formes.",
    where: "Éditeur d'esquisse → **Grille**, **Accroche** et **Types**.",
    steps: [
      "**Grille** affiche ou cache la grille.",
      "**Accroche** active ou coupe l'aimantation : les points se collent à la grille, aux extrémités, aux milieux, aux centres et aux quadrants.",
      "**Types** ouvre la liste pour choisir lesquelles de ces accroches sont actives.",
      "**Ajuster** recadre le dessin dans l'écran.",
    ],
    shots: [{ img: "accroches-1", caption: "Les types d'accroche." }],
    see: ["cotes"],
  },
  {
    id: "cotes", cat: "esquisse", title: "Cotes (dimensions exactes)", summary: "Taper la valeur exacte d'une dimension.",
    where: "Éditeur d'esquisse → toucher une forme → toucher une cote.",
    steps: [
      "Avec l'outil **Sélection**, touchez une forme : ses cotes apparaissent.",
      "Touchez la cote à changer, tapez la valeur en mm, validez.",
      "Le bouton **ƒ** permet de lier la cote à une variable ou une formule.",
    ],
    shots: [{ img: "cotes-1", caption: "Saisie d'une cote." }],
    see: ["variables", "contraintes"],
  },
  {
    id: "aide-forme", cat: "esquisse", title: "Formes d'aide", summary: "Dessiner un repère sans qu'il soit extrudé.",
    where: "Éditeur d'esquisse → sélectionner une forme → **Aide**.",
    steps: [
      "Sélectionnez la forme avec l'outil **Sélection**.",
      "Touchez **Aide** : la forme devient grise et en pointillés.",
      "Elle reste visible et les accroches fonctionnent dessus, mais elle n'est jamais extrudée ni utilisée pour une révolution.",
      "Pour la supprimer : sélectionnez-la puis **Supprimer** (ou touche Suppr).",
    ],
    tips: ["Si l'esquisse ne contient que des formes d'aide, l'indicateur affiche « Aucun contour fermé »."],
    shots: [{ img: "aide-forme-1", caption: "Un rectangle d'aide (pointillés) et un cercle à extruder." }],
    see: ["extrusion", "esquisse-rouvrir"],
  },
  {
    id: "contraintes", cat: "esquisse", title: "Contraintes d'esquisse", summary: "Horizontal, vertical, parallèle, égal, tangent…",
    where: "Éditeur d'esquisse → **Contraintes**.",
    steps: [
      "Touchez **Contraintes**.",
      "Choisissez le type : **Horizontal**, **Vertical**, **Parallèle**, **Perpendiculaire**, **Égal**, **Coïncident**, **Rayons égaux** ou **Tangent**.",
      "Touchez les éléments concernés (un ou deux selon la contrainte).",
      "Le solveur déplace le moins possible. Une contrainte impossible est refusée avec un message.",
      "La liste des contraintes permet de les supprimer.",
    ],
    shots: [{ img: "contraintes-1", caption: "La feuille des contraintes." }],
    see: ["cotes", "outil-selection"],
  },
  {
    id: "extrusion", cat: "esquisse", title: "Extruder une esquisse (ajouter ou enlever)", summary: "Donner de l'épaisseur à un contour fermé.",
    where: "Fin de l'esquisse (**Terminer**), ou **touchez le dessin** dans la vue 3D, ou **Historique** → ligne de l'esquisse → **Extruder**.",
    steps: [
      "Fermez un contour puis touchez **Terminer** : le panneau d'extrusion s'ouvre tout seul.",
      "Pour un dessin déjà fait et pas encore extrudé : **touchez son contour** (ou l'intérieur d'un cercle ou d'un carré) directement dans la vue 3D. Il passe en orange et un menu propose tout de suite **Extruder**, **Extruder (enlever)**, **Révolution** et **Modifier l'esquisse**.",
      "Sinon, ouvrez **Historique** et touchez **Extruder** sur la ligne de l'esquisse.",
      "Réglez la **distance** (ou **Traverser toute la pièce**), et **Symétrique** pour extruder de part et d'autre.",
      "Choisissez **Opération** : **Ajouter** pour faire de la matière, **Enlever** pour creuser.",
      "**Inverser le sens** change le côté de l'extrusion.",
      "Validez avec **Valider**.",
    ],
    tips: ["Les formes d'aide de l'esquisse ne sont jamais extrudées.", "Toucher une forme sélectionne toute son esquisse : si elle contient plusieurs contours fermés, ils sont extrudés ensemble.", "Si le dessin est posé sur une face de la pièce, touchez son contour (à moins de 14 pixels) : l'intérieur, lui, sélectionne la face."],
    shots: [{ img: "extrusion-1", caption: "Le panneau d'extrusion." }],
    see: ["aide-forme", "revolution", "esquisse-rouvrir"],
  },
  {
    id: "revolution", cat: "esquisse", title: "Révolution", summary: "Faire tourner un profil autour d'un axe.",
    where: "**Historique** → ligne d'une esquisse → **Révolution**.",
    steps: [
      "Dessinez un profil fermé d'un seul côté d'un axe, puis touchez **Terminer** (si l'extrusion s'ouvre, touchez **Annuler** dans son panneau : l'esquisse reste).",
      "Ouvrez **Historique** et touchez **Révolution** sur la ligne de l'esquisse.",
      "Réglez l'**angle total** (360° = tour complet) et l'**axe de rotation**.",
      "Validez avec **Valider**.",
    ],
    shots: [{ img: "revolution-1", caption: "Réglages de la révolution." }],
    see: ["extrusion"],
  },
  {
    id: "esquisse-rouvrir", cat: "esquisse", title: "Rouvrir et modifier une esquisse", summary: "Retrouver les dessins d'un plan à tout moment.",
    where: "**Esquisse** ou **Esquisse sur la face**, ou **Historique**.",
    steps: [
      "Demandez une esquisse sur le même plan (même direction et même position) : l'application **rouvre l'esquisse existante**.",
      "Vous pouvez aussi toucher l'esquisse dans **Historique**.",
      "Modifiez les dessins : la pièce se met à jour quand vous touchez **Terminer**.",
    ],
    tips: ["Deux faces différentes à la même hauteur et de même orientation partagent la même esquisse."],
    shots: [{ img: "esquisse-rouvrir-1", caption: "Une esquisse existante rouverte, avec ses dessins." }],
    see: ["historique", "esquisse-face"],
  },

  // ------------------------------------------------------------------------------------------------ opérations 3D
  {
    id: "trou", cat: "ops", title: "Trou simple, lamé, fraisé", summary: "Percer une face plane.",
    where: "Touchez une face plane → **Trou**.",
    steps: [
      "Touchez une face plane, à l'endroit où le trou doit commencer, puis **Trou**.",
      "Réglez le **diamètre** (ou touchez un diamètre courant).",
      "Choisissez le **type** : **Simple**, **Lamé** (logement pour une tête de vis) ou **Fraisé**.",
      "Réglez la **profondeur**, ou activez **Trou traversant**.",
      "Validez avec **Valider**.",
    ],
    shots: [{ img: "trou-1", caption: "Le panneau du trou." }],
    see: ["vis-metriques", "trou-taraude"],
  },
  {
    id: "conge", cat: "ops", title: "Congé 3D (arrondir une arête)", summary: "Arrondir les arêtes vives.",
    where: "Touchez une arête ou une face → **Congé**.",
    steps: [
      "Touchez une arête (ou plusieurs), ou une face pour traiter son contour.",
      "Touchez **Congé** dans le menu.",
      "Réglez le **rayon** avec le curseur ou en tapant la valeur. L'aperçu est en direct.",
      "Validez avec **Valider**.",
    ],
    tips: ["Un rayon trop grand est refusé avec un message : réduisez-le."],
    shots: [{ img: "conge-1", caption: "Un congé sur les arêtes du dessus." }],
    see: ["chanfrein", "selection"],
  },
  {
    id: "chanfrein", cat: "ops", title: "Chanfrein (une ou deux longueurs)", summary: "Couper un angle, à 45° ou avec un angle libre.",
    where: "Touchez une arête ou une face → **Chanfrein**.",
    steps: [
      "Touchez une arête (ou une face), puis **Chanfrein**.",
      "Réglez la **longueur** : c'est un chanfrein à 45°.",
      "Activez **Deux longueurs différentes** pour régler **Longueur 1 (face A)** et **Longueur 2 (face B)** : l'angle s'affiche et découle des deux longueurs.",
      "**Inverser les faces A et B** échange les deux longueurs.",
    ],
    tips: ["La face A est la face voisine la plus tournée vers le haut."],
    shots: [{ img: "chanfrein-1", caption: "Chanfrein à deux longueurs : l'angle est affiché." }],
    see: ["conge"],
  },
  {
    id: "coque", cat: "ops", title: "Coque (évider une pièce)", summary: "Creuser l'intérieur en gardant des parois.",
    where: "Touchez une face plane → **Coque**.",
    steps: [
      "Touchez la face à ouvrir, puis **Coque**.",
      "Réglez l'**épaisseur des parois**.",
      "**Ouvrir aussi la face opposée** fait un tube ouvert des deux côtés.",
      "Validez avec **Valider**.",
    ],
    shots: [{ img: "coque-1", caption: "Réglage de la coque." }],
    see: ["selection"],
  },
  {
    id: "extrusion-interieure", cat: "ops", title: "Extruder à l'intérieur (garder des parois)", summary: "Creuser une forme d'après son contour, avec ou sans fond.",
    where: "Touchez une face plane ou l'un de ses bords → **Extruder à l'intérieur**.",
    steps: [
      "Touchez un bord (ou la face) de la forme à creuser, puis **Extruder à l'intérieur**.",
      "Réglez l'**épaisseur des parois**.",
      "Choisissez **Avec fond** (et son épaisseur) ou **Traversant**.",
      "Validez avec **Valider**.",
    ],
    tips: [
      "**Traversant** sur une étoile ou un cœur donne un emporte-pièce.",
      "Le creusement descend tout droit : sur un cône ou une forme arrondie, préférez **Coque**.",
      "Si la forme est trop fine pour les parois demandées, l'application le dit : réduisez l'épaisseur.",
    ],
    shots: [{ img: "extrusion-interieure-1", caption: "Une étoile creusée avec des parois de 2 mm." }],
    see: ["coque", "formes-noel"],
    words: "évider creuser paroi parois emporte-pièce contour bord",
  },
  {
    id: "texte", cat: "ops", title: "Écrire un texte sur une face", summary: "Texte en relief ou gravé, qui remplit la face tout seul.",
    where: "Touchez une face plane → **Texte sur la face**.",
    steps: [
      "Touchez la face où écrire (dessus, côté…), puis **Texte sur la face**. La zone du texte est le rectangle de la face.",
      "Tapez votre texte. Vous n'avez rien d'autre à régler : la **taille de la police**, les **retours à la ligne** et les **espaces** se calculent pour remplir la zone. Un retour à la ligne que vous tapez est conservé.",
      "**En relief** ajoute les lettres sur la face, **Gravé** les creuse. Réglez la **hauteur** ou la **profondeur**.",
      "**Taille de la police** : **Automatique** (la plus grande qui tient) ou **Fixe** avec une taille en mm.",
      "**Marge**, **alignement**, **position verticale**, **rotation** (par 90°), **interligne** et **espacement des lettres** ajustent la mise en page.",
      "Sur un disque, la zone est le carré inscrit dans le cercle.",
    ],
    tips: [
      "Les lettres s'affichent en orange à l'écran pour les repérer ; le fichier STL n'a pas de couleur.",
      "Pour imprimer le texte d'une autre couleur, voir la page « Texte de deux couleurs ».",
      "Pour un bon rendu à l'impression : traits d'au moins 0,8 mm (l'application vous prévient) et relief d'au moins 0,6 mm.",
      "Un texte trop long pour la zone, même à la plus petite taille, est refusé avec un message.",
    ],
    shots: [{ img: "texte-1", caption: "Le panneau du texte : la taille se règle toute seule pour remplir la face." }],
    see: ["texte-couleur", "selection"],
    words: "écriture pancarte lettres police gravure relief inscription",
  },
  {
    id: "texte-couleur", cat: "ops", title: "Texte de deux couleurs (pancarte)", summary: "Changer de filament à la bonne hauteur.",
    where: "Panneau **Texte**, en mode **En relief** sur une face horizontale.",
    steps: [
      "Écrivez le texte en relief sur le dessus de la pancarte.",
      "Le panneau affiche **« Changez de filament à Z = … mm »** : c'est la hauteur de la face, là où les lettres commencent.",
      "Dans votre trancheur, insérez un **changement de filament** (pause ou changement) à cette hauteur : le fond reste de la première couleur, les lettres sortent de la seconde.",
    ],
    tips: [
      "Cela marche avec toute imprimante, y compris à pause manuelle. Le fichier STL ne contient aucune couleur : c'est le trancheur qui la donne.",
      "Une pièce à deux corps dans un fichier 3MF n'est pas gérée : l'application ne garde qu'un seul corps.",
    ],
    shots: [{ img: "texte-couleur-1", caption: "L'indication de hauteur de changement de filament." }],
    see: ["texte"],
    words: "couleur filament pause deux couleurs multicolore",
  },
  {
    id: "texture", cat: "ops", title: "États de surface (textures)", summary: "Briques, bois, bambou, moletage… en vrai relief sur des faces.",
    where: "Touchez une ou plusieurs faces → **État de surface (texture)**.",
    steps: [
      "Touchez la ou les faces à texturer (plane, cylindre, sphère ou autre). Vous pouvez en toucher plusieurs avant d'ouvrir le menu.",
      "Touchez **État de surface (texture)** puis choisissez un motif dans la bibliothèque : **Bâti et pierre** (briques, pavés, pierre, roche, béton), **Bois et fibres** (bois, planches, bambou, écorce, vannerie, cuir), **Techniques** (stries, cannelures, moletage, antidérapant, picots, nid d'abeille, quadrillage), **Organiques** (écailles, vagues, martelé, grain).",
      "Réglez la **taille du motif** et la **hauteur du relief**. **En relief** fait sortir le motif de la face, **En creux** le creuse.",
      "Sur une face plane, la **rotation** tourne le motif. Sur un cylindre ou une sphère, le motif se referme tout autour sans coupure.",
      "**Lisse** retire la texture.",
    ],
    tips: [
      "Le relief est réel : il apparaît dans le STL, le 3MF et l'OBJ. Il est appliqué **en dernier** : faites d'abord vos congés, trous et filets.",
      "Les bords de la face restent plats sur quelques millimètres pour que la pièce reste étanche.",
      "Avec une buse de 0,4 mm, un détail plus fin que 1,2 mm ne sera pas fidèle, et un relief de moins de 0,2 mm disparaît. L'application avertit.",
      "Sur une sphère, les motifs réguliers (briques, quadrillage) se resserrent aux pôles. Roche, pierre, martelé, grain et cuir s'y comportent mieux.",
      "Une grande surface avec un petit motif donne beaucoup de triangles : au-delà d'environ 450 000, le calcul est refusé avec un message. Agrandissez le motif ou texturez moins de faces.",
    ],
    shots: [{ img: "texture-1", caption: "La bibliothèque d'états de surface et ses réglages." }],
    see: ["selection", "export-stl"],
    words: "texture surface relief brique bois bambou pierre moletage grain peau motif",
  },
  {
    id: "motif-lineaire", cat: "ops", title: "Répétition linéaire", summary: "Copier une opération en ligne.",
    where: "**Historique** → ligne de l'opération → **Répéter en ligne**.",
    steps: [
      "Ouvrez **Historique** et choisissez l'opération à répéter (trou, forme…).",
      "Touchez **Répéter en ligne**.",
      "Réglez le **nombre d'exemplaires** (l'original compte) et l'**écart** en X, Y et Z.",
    ],
    shots: [{ img: "motif-lineaire-1", caption: "Quatre trous alignés." }],
    see: ["motif-circulaire", "motif-miroir"],
  },
  {
    id: "motif-circulaire", cat: "ops", title: "Répétition circulaire", summary: "Copier une opération autour d'un axe.",
    where: "**Historique** → ligne de l'opération → **Circulaire**.",
    steps: ["Ouvrez **Historique** et choisissez l'opération.", "Touchez **Circulaire**.", "Réglez le **nombre d'exemplaires**, l'**angle** et l'**axe**."],
    shots: [{ img: "motif-circulaire-1", caption: "Des trous répartis en cercle." }],
    see: ["motif-lineaire"],
  },
  {
    id: "motif-miroir", cat: "ops", title: "Symétrie (miroir)", summary: "Copier une opération en symétrie.",
    where: "**Historique** → ligne de l'opération → **Symétrie**.",
    steps: ["Ouvrez **Historique** et choisissez l'opération.", "Touchez **Symétrie**.", "Choisissez le **plan de symétrie perpendiculaire à** X, Y ou Z et sa **position**."],
    shots: [{ img: "motif-miroir-1", caption: "Un trou copié en miroir." }],
    see: ["motif-lineaire"],
  },

  // ------------------------------------------------------------------------------------------------ vis, filets, trous
  {
    id: "vis-metriques", cat: "filets", title: "Trou de passage ou taraudage métrique", summary: "Choisir M3 à M12 en un toucher.",
    where: "Panneau d'un trou → puces **Passage** et **Taraudage**.",
    steps: [
      "Créez un trou (voir la page Trou).",
      "Dans **Vis normalisées**, touchez une taille sur la ligne **Passage** (le trou laisse passer la vis) ou **Taraudage** (le trou est prévu pour être taraudé).",
      "Le diamètre se règle tout seul : passage = diamètre nominal (+ votre jeu), taraudage = diamètre nominal − pas.",
      "Les tailles disponibles : M3 à M12, pas photo UNC (1/4-20, 3/8-16…) et trapézoïdal Tr.",
    ],
    tips: ["Les jeux de passage et de taraudage se saisissent dans Filament et imprimante : ils valent 0 tant que vous ne les avez pas réglés."],
    shots: [{ img: "vis-metriques-1", caption: "Les puces des vis normalisées dans le panneau du trou." }],
    see: ["trou", "trou-taraude", "reglages"],
  },
  {
    id: "trou-taraude", cat: "filets", title: "Trou taraudé : filet hélicoïdal et diamètre libre", summary: "Un vrai filet dans un trou, de n'importe quel diamètre.",
    where: "Panneau d'un trou → **Filet hélicoïdal réel** ou **Tarauder ce trou**.",
    steps: [
      "Sur un trou M, UNC ou Tr en taraudage : activez **Filet hélicoïdal réel**.",
      "Pour un trou de **n'importe quel diamètre** : touchez **Tarauder ce trou (le filet s'adapte au diamètre)**.",
      "Réglez le **profil** (ISO, trapèze, ACME, carré) et le **pas**.",
      "Le diamètre que vous tapez est le diamètre **intérieur** ; le filet est taillé vers l'extérieur d'un demi-pas.",
      "Un trou **traversant** est fileté sur toute l'épaisseur de la pièce.",
    ],
    tips: ["Le calcul prend plusieurs secondes : ajoutez le filet en dernier."],
    shots: [{ img: "trou-taraude-1", caption: "Trou taraudé de diamètre libre : pas, profil et note du diamètre de la tige." }],
    see: ["filet-apparier", "jeux-filets"],
  },
  {
    id: "trou-existant", cat: "filets", title: "Tarauder un trou déjà dessiné (cercle puis enlever)", summary: "Un filet dans un trou fait par un cercle ou un cylindre « enlever », pas par l'outil Trou.",
    where: "Touchez la **paroi** d'un trou rond (à l'intérieur) → **Tarauder ce trou**.",
    steps: [
      "Faites votre trou comme vous voulez : un cercle d'esquisse extrudé en **Enlever**, ou un cylindre en mode **Enlever**.",
      "Touchez l'**intérieur** du trou, sur la paroi ronde (pas le fond ni le dessus de la pièce).",
      "Touchez **Tarauder ce trou**. Le diamètre et la profondeur du trou sont lus tout seuls : rien n'est percé, seul le filet est taillé.",
      "Réglez le **profil**, le **pas** et le **jeu ISO 965** (position G ou H). Le filet est taillé vers l'extérieur d'un demi-pas : la note donne le diamètre qu'aura la tige.",
      "Un trou **borgne** est fileté sur sa profondeur ; un trou **traversant** sur toute l'épaisseur. Le calcul prend plusieurs secondes.",
    ],
    tips: ["Pour la tige qui va dedans : touchez son côté → **Filet sur la tige** → choisissez ce trou dans la liste pour que la tige s'adapte.", "Le trou doit être rond, entier et aligné sur X, Y ou Z. Si vous modifiez le cercle ensuite, refaites le taraudage."],
    shots: [
      { img: "trou-existant-1", caption: "La paroi du trou est touchée : le menu propose « Tarauder ce trou »." },
      { img: "trou-existant-2", caption: "Le panneau lit Ø et profondeur du trou ; vous réglez pas, profil et jeu." },
    ],
    see: ["trou-taraude", "filet-apparier", "filet-tige"],
    words: "cercle enlever matière percer cylindre existant paroi",
  },
  {
    id: "filet-tige", cat: "filets", title: "Filet sur une tige", summary: "Un pas de vis hélicoïdal sur un cylindre.",
    where: "Touchez le **côté** d'un cylindre → **Filet sur la tige**.",
    steps: [
      "Touchez la partie en longueur d'un cylindre entier (pas le disque du bout).",
      "Touchez **Filet sur la tige** : le pas est reconnu depuis le diamètre (M3 à M12, UNC) sinon 1 mm.",
      "Choisissez la **taille normalisée** proposée, ou le **profil** (ISO 60°, Trapèze 30°, ACME 29°, Carré) et réglez le **pas**.",
      "Réglez la **longueur filetée**, le **départ** depuis l'extrémité, et **Pas à gauche** si besoin. **Partir de l'autre extrémité** inverse le côté.",
      "Validez : le calcul prend quelques secondes.",
    ],
    tips: ["Les petits diamètres (M3) et les pas fins sont les moins fiables : raccourcissez la longueur filetée si le calcul échoue.", "Un **avertissement d'impression** apparaît sous le profil quand le filet demandera probablement des supports si la pièce est imprimée debout : profil carré, trapézoïdal ou ACME (flancs trop plats), ou pas inférieur à 1,5 mm (filet trop peu profond pour être bien formé). Le profil ISO 60° avec un pas de 1,5 mm ou plus n'en déclenche pas."],
    shots: [{ img: "filet-tige-1", caption: "Le panneau du filet sur une tige : tailles, profil, pas." }],
    see: ["filet-apparier", "jeux-filets", "pas-photo"],
  },
  {
    id: "pas-photo", cat: "filets", title: "Pas photo (Kodak) et pas larges imprimables", summary: "1/4-20, 3/8-16, trapézoïdal, ACME, carré.",
    where: "Filet sur une tige, ou puces d'un trou.",
    steps: [
      "**1/4-20 UNC** (« Kodak ») : fixation d'appareil photo, Ø6,35 mm, pas 1,27 mm. **3/8-16 UNC** : gros trépieds, Ø9,525 mm, pas 1,5875 mm.",
      "Pour une tige de ce diamètre, la puce de la taille correspondante apparaît dans le panneau du filet.",
      "**Trapézoïdal Tr** (Tr10×2 à Tr24×5), **ACME** et **carré** : pas larges, plus faciles à imprimer. Choisissez le profil et un pas libre jusqu'à 12 mm.",
      "Pour un trou, touchez la taille dans **Taraudage**.",
    ],
    shots: [{ img: "pas-photo-1", caption: "Les tailles proposées pour une tige de Ø6,35 mm." }],
    see: ["filet-tige", "trou-taraude"],
  },
  {
    id: "filet-apparier", cat: "filets", title: "Appairer une tige à un trou taraudé", summary: "La tige prend le pas et le diamètre du trou.",
    where: "Panneau du filet → **Adapter à un trou taraudé**.",
    steps: [
      "Créez d'abord un trou taraudé (voir Trou taraudé).",
      "Créez un cylindre à côté, touchez son côté, puis **Filet sur la tige**.",
      "Dans **Adapter à un trou taraudé**, touchez le trou voulu dans la liste.",
      "La tige prend le **pas**, le **profil** et le **diamètre nominal** du trou (si c'est un cylindre simple).",
      "Si vous modifiez le trou ensuite, touchez-le de nouveau dans la liste pour réadapter.",
      "**Trou dans un autre projet** : touchez **Trous taraudés des autres projets…**, puis le trou voulu (le nom du projet est affiché). La tige prend ses valeurs.",
    ],
    tips: ["Si la tige n'est pas un cylindre simple, seuls le pas et le profil changent : un message donne le diamètre à régler.", "Entre deux projets, c'est une **copie** : si le trou change dans l'autre projet, touchez-le de nouveau pour réadapter. Le trou doit être dans un projet enregistré."],
    shots: [{ img: "filet-apparier-1", caption: "La liste des trous taraudés proposés à la tige." }],
    see: ["trou-taraude", "jeux-filets"],
  },
  {
    id: "tetes-vis", cat: "filets", title: "Têtes de vis (ronde, hexagonale mâle ou femelle)", summary: "Transformer le bout d'un cylindre en tête de vis.",
    where: "Touchez le **disque** du bout d'un cylindre.",
    steps: [
      "Touchez le disque en bout d'un cylindre.",
      "Choisissez **Tête ronde**, **Tête hexagonale mâle** ou **Tête hexagonale femelle** (empreinte creusée).",
      "Chaque tête est une forme modifiable : réglez ses dimensions. Les proportions de départ sont génériques, à adapter à votre vis.",
    ],
    shots: [{ img: "tetes-vis-1", caption: "Les trois têtes proposées sur le disque du cylindre." }],
    see: ["filet-tige", "forme-prisme"],
  },
  {
    id: "jeux-filets", cat: "filets", title: "Jeux de filets (ISO 965 et pourcentage)", summary: "Régler le jeu entre une vis et son écrou imprimés.",
    where: "Panneau d'une tige filetée ou d'un filet ; **Filament et imprimante**.",
    steps: [
      "Le jeu de base vient de la norme **ISO 965-1** : position **g** (filet extérieur) ou **G** (intérieur) = 15 + 11 × pas, en µm sur le diamètre. Positions **h**/**H** : aucun jeu ; **f** et **e** : approximations.",
      "Dans **Filament et imprimante**, choisissez la position par défaut (h et H au départ) et le **jeu en plus des filets en % du diamètre** (0,2 % au départ). Trop de jeu : descendez à 0 %. Filet qui force : montez par pas de 0,1 %.",
      "Dans le panneau d'une tige ou d'une vis, **Jeu du filet** règle la position, **Jeu en plus (sur le diamètre)** ajoute des mm, et **Jeu en plus (% du diamètre)** un pourcentage.",
      "Une note affiche le jeu total en mm et le décalage du filet vers l'axe.",
    ],
    tips: ["L'écart ISO est bien plus petit que la précision d'une imprimante : réglez le jeu d'après une pièce d'essai.", "Les filets du projet gardent le jeu avec lequel ils ont été créés : pour resserrer un filet existant, rouvrez-le et choisissez la position **h** et 0,2 % (ou 0 %).", "La tige, la vis et le trou taraudé ont la même forme de dent : à réglage nul, le jeu restant est d'environ 0,025 × le pas (0,04 mm au pas 1,5)."],
    shots: [{ img: "jeux-filets-1", caption: "Réglage du jeu d'une tige filetée." }, { img: "jeux-filets-2", caption: "Les jeux dans Filament et imprimante." }],
    see: ["reglages", "forme-tige", "filet-tige"],
  },

  // ------------------------------------------------------------------------------------------------ organiser
  {
    id: "historique", cat: "organiser", title: "Historique et arbre des opérations", summary: "Renommer, réordonner, désactiver, supprimer.",
    where: "**Historique** (en bas).",
    steps: [
      "Touchez **Historique** : la liste de toutes les opérations de la pièce.",
      "Touchez une ligne pour **modifier** l'opération.",
      "Le crayon **renomme** ; les flèches **montent** et **descendent** l'opération ; l'œil la **désactive** ou la réactive ; la corbeille la **supprime**.",
      "Une extrusion ne peut pas passer avant son esquisse.",
      "Une opération en erreur est marquée d'un triangle d'alerte ; la dernière pièce valide reste visible.",
    ],
    shots: [{ img: "historique-1", caption: "Le panneau Historique avec les opérations et leurs boutons." }],
    see: ["masse", "annuler"],
  },
  {
    id: "masse", cat: "organiser", title: "Dimensions, volume et masse", summary: "Connaître la taille et le poids estimé de la pièce.",
    where: "**Historique** → bloc d'informations en haut.",
    steps: [
      "Ouvrez **Historique** : les **dimensions**, le **volume** et l'état **Étanche** s'affichent.",
      "Saisissez la **densité** du matériau (g/cm³) : la **masse** (pièce pleine) s'affiche.",
    ],
    tips: ["Aucune densité par défaut : saisissez celle de votre filament."],
    shots: [{ img: "masse-1", caption: "Dimensions, volume, densité et masse." }],
    see: ["historique"],
  },
  {
    id: "variables", cat: "organiser", title: "Variables et formules", summary: "Piloter plusieurs cotes avec un nom.",
    where: "Menu ☰ → **Variables**.",
    steps: [
      "Ouvrez le menu puis **Variables**.",
      "Ajoutez une variable : un **nom** (`largeur`) et une **valeur ou formule** (`40` ou `largeur / 2`).",
      "Dans un réglage, touchez **ƒ** et tapez le nom ou une formule (`largeur + 5`) : le champ se verrouille.",
      "Changer la variable met la pièce à jour. Fonctions : min, max, abs, sqrt, round, sin, cos (en degrés), pi.",
      "Une variable encore utilisée ne peut pas être supprimée.",
    ],
    shots: [{ img: "variables-1", caption: "La liste des variables." }],
    see: ["cotes", "bibliotheque"],
  },
  {
    id: "mesurer", cat: "organiser", title: "Mesurer", summary: "Distance, angle et encombrement.",
    where: "**Mesurer** (en bas).",
    steps: [
      "Touchez **Mesurer**.",
      "Choisissez **Distance** (touchez deux points), **Angle** (trois points) ou **Hors tout** (dimensions totales de la pièce).",
      "Le résultat s'affiche dans le panneau. Touchez de nouveau **Mesurer** pour fermer.",
    ],
    shots: [{ img: "mesurer-1", caption: "Une distance mesurée." }],
    see: ["masse"],
  },

  // ------------------------------------------------------------------------------------------------ bibliothèque
  {
    id: "bibliotheque", cat: "biblio", title: "Bibliothèque de pièces", summary: "Entretoise, boîte, plaque, tube, à cotes réglables.",
    where: "Menu ☰ → **Bibliothèque et STL**.",
    steps: [
      "Ouvrez le menu, **Bibliothèque et STL**, onglet **Pièces**.",
      "Choisissez une pièce : **Entretoise**, **Boîte ouverte**, **Plaque percée** ou **Tube**.",
      "Réglez les cotes puis touchez **Ajouter au projet**.",
      "Les cotes deviennent des **variables** : changez-les dans Variables pour mettre la pièce à jour.",
    ],
    shots: [{ img: "bibliotheque-1", caption: "La bibliothèque de pièces." }],
    see: ["variables", "fixations"],
  },
  {
    id: "fixations", cat: "biblio", title: "Fixations", summary: "Logements d'aimant, d'écrou, tenons, rails, clips…",
    where: "Menu ☰ → **Bibliothèque et STL** → onglet **Fixations**.",
    steps: [
      "Choisissez une fixation : logement d'**aimant**, d'**insert à chaud**, de **roulement**, **écrou captif**, **trou de serrure**, **pion** et son logement, **tenon** et **mortaise**, **rail** et **rainure en queue d'aronde**, **rainure** et **coulisse en T**, **ergot**, **clip**, **quart de tour**.",
      "Réglez les cotes. Les jeux démarrent à 0 : saisissez ceux que vous avez mesurés.",
      "Réglez la position X, Y, Z (par défaut, le centre du dessus de la pièce), puis touchez **Ajouter au projet**.",
    ],
    tips: ["Les cotes de départ sont génériques : prenez celles de la fiche de votre composant."],
    shots: [{ img: "fixations-1", caption: "La liste des fixations et leurs cotes." }],
    see: ["bibliotheque", "charnieres"],
  },
  {
    id: "charnieres", cat: "biblio", title: "Charnières", summary: "À axe imbriqué ou souple.",
    where: "Menu ☰ → **Bibliothèque et STL** → onglet **Charnières**.",
    steps: [
      "Choisissez **Charnière à axe** (articulations imbriquées avec un trou pour l'axe) ou **Charnière souple** (deux plaques reliées par un film mince).",
      "Réglez les cotes et le jeu. La charnière à axe refuse un jeu nul, sinon les articulations fusionneraient.",
      "Touchez **Ajouter au projet**.",
    ],
    shots: [{ img: "charnieres-1", caption: "Les charnières." }],
    see: ["fixations"],
  },
  {
    id: "ouvrir-stl", cat: "biblio", title: "Ouvrir et modifier un fichier STL", summary: "Ouvrir un STL comme une pièce : dessiner dessus, percer, exporter.",
    where: "Menu ☰ → **Ouvrir un fichier STL**. Pour l'ajouter à la pièce en cours : **Bibliothèque et STL** → **Ajouter un STL**.",
    steps: [
      "Touchez **Ouvrir un fichier STL** et choisissez le fichier : il s'ouvre dans un nouveau projet, posé sur le plateau.",
      "Ses faces plates se comportent comme les autres : esquisse, extrusion, trou, texte, mesures.",
      "Pour le redimensionner ou le tourner, ouvrez l'**historique**, touchez la ligne **STL**, puis réglez **Échelle**, **Tourner** ou **Position**.",
      "Si le fichier a été dessiné en pouces, centimètres ou mètres, touchez l'unité correspondante.",
      "Exportez ensuite en STL comme d'habitude.",
    ],
    tips: [
      "Le STL doit être **fermé** (étanche) et avoir au plus **20 000 triangles**. Sinon il s'affiche seulement en fantôme de référence.",
      "Les parties courbes restent faites de facettes : on ne peut pas y mettre un filet ni les reconnaître comme des cylindres.",
      "Un STL ne contient que des triangles : les cotes et les opérations d'origine ne sont pas récupérables.",
    ],
    shots: [{ img: "ouvrir-stl-1", caption: "Un STL ouvert, avec ses réglages." }],
    see: ["stl-reference", "export-stl"],
    words: "importer lire modifier fichier stl",
  },
  {
    id: "stl-reference", cat: "biblio", title: "STL de référence", summary: "Afficher un modèle importé pour dessiner autour.",
    where: "Menu ☰ → **Bibliothèque et STL** → section **STL de référence** → **Importer un STL**.",
    steps: [
      "Importez un fichier STL (par exemple une carte électronique).",
      "Il s'affiche en fantôme orangé, avec ses dimensions et son volume.",
      "Il sert à dessiner autour : il ne fait pas partie de la pièce, n'est pas exporté et n'est pas conservé à la fermeture du projet.",
      "**Retirer** le supprime de l'affichage.",
    ],
    shots: [{ img: "stl-reference-1", caption: "La zone d'import de STL dans la bibliothèque." }],
    see: ["bibliotheque", "mesurer"],
  },

  // ------------------------------------------------------------------------------------------------ projets, export, réglages
  {
    id: "projets", cat: "projets", title: "Plusieurs projets en parallèle", summary: "Ouvrir, créer, fermer, supprimer des projets.",
    where: "Menu ☰ (section **Projets ouverts**).",
    steps: [
      "**Projets ouverts** liste les projets ouverts en parallèle : touchez-en un pour y passer, sans rien perdre dans les autres.",
      "**Nouveau projet** en crée un en gardant les autres ouverts.",
      "**Fermer ce projet** le retire des projets ouverts : il reste enregistré dans la liste.",
      "**Supprimer ce projet** l'efface définitivement après confirmation.",
      "**Projets** donne la liste de tous les projets enregistrés : ouvrir, dupliquer, importer.",
    ],
    shots: [{ img: "projets-1", caption: "Le menu principal avec les projets ouverts." }, { img: "projets-2", caption: "La liste de tous les projets." }],
    see: ["export-projet", "sauvegardes"],
  },
  {
    id: "sauvegardes", cat: "projets", title: "Sauvegardes automatiques et reprise", summary: "Retrouver une ancienne version, ou le travail d'une opération interrompue.",
    where: "Menu ☰ → **Projets** → **Sauvegardes automatiques**.",
    steps: [
      "Le projet est enregistré tout seul après chaque modification. Le mot **Enregistré** sous le nom confirme que le navigateur a bien validé l'écriture.",
      "Toutes les 5 minutes de travail, l'application garde en plus **une copie de la version qu'elle remplace** (8 copies au plus par projet). Le même réflexe s'applique quand une autre fenêtre a modifié le projet.",
      "**Sauvegardes automatiques** liste ces copies, la plus récente en premier. **Restaurer** (puis confirmer) remet la copie en place. La version remplacée est gardée aussi, et **Annuler** revient en arrière.",
      "**Garder une copie maintenant** crée une copie tout de suite, par exemple avant un gros changement.",
      "Si une opération (forme, congé, filet…) était ouverte quand la page s'est fermée, un brouillon est conservé. Au prochain lancement, **Travail interrompu retrouvé** propose de le **Reprendre** ou de l'**Ignorer**.",
      "Si le projet enregistré est illisible, l'application recharge d'elle-même la copie la plus récente et vous le dit.",
      "En bas de la fenêtre, une ligne indique si le stockage est **protégé** (le navigateur ne l'efface pas de lui-même) et l'espace utilisé.",
    ],
    tips: [
      "Les copies restent sur l'appareil : si le téléphone est réinitialisé ou si vous videz les données du site, elles disparaissent avec. **Exporter → Projet** reste la vraie sauvegarde.",
      "En navigation privée, le navigateur n'enregistre rien durablement : l'application vous le signale. Exportez alors vos projets.",
    ],
    shots: [{ img: "sauvegardes-1", caption: "Les copies de secours du projet, avec Restaurer, et l'état du stockage." }],
    see: ["projets", "export-projet"],
  },
  {
    id: "aide-fixation", cat: "esquisse", title: "Aide fixation : repérer où fixer deux pièces", summary: "Marquer une forme comme repère de liaison avec un autre projet.",
    where: "Esquisse → sélectionnez une forme → bouton **Fixation**.",
    steps: [
      "Ouvrez une esquisse sur la **face du dessus** de la pièce (une fixation se pose sur le dessus).",
      "Dessinez la forme qui marque l'emplacement : un **rond**, un **rectangle**, un **triangle** ou un **polygone**.",
      "Sélectionnez-la et touchez **Fixation**. Elle passe en vert pointillé : elle est visible et accrochable, mais **jamais extrudée**, comme une aide.",
      "Refaites la même chose dans l'autre projet, avec les mêmes **espacements** entre les formes.",
      "Le menu **Liaisons entre projets** propose alors les fixations qui conviennent à ces formes.",
    ],
    tips: [
      "Un bouton **Aide** garde une forme visible sans l'extruder, mais sans valeur de liaison : **Fixation** est un autre drapeau, exclusif de **Aide**.",
      "Seules les formes fermées comptent : une ligne ouverte ou un arc seul n'est pas une aide fixation.",
      "Les formes dessinées sur une face tournée vers le bas sont signalées : posez-les sur le dessus de la pièce.",
    ],
    shots: [{ img: "aide-fixation-1", caption: "Deux ronds marqués « Fixation » dans une esquisse." }],
    see: ["liaisons", "aide-forme"],
  },
  {
    id: "liaisons", cat: "projets", title: "Liaisons entre deux projets", summary: "Fixer deux pièces d'un projet à l'autre : pion, aimants, vis, tenon, queue d'aronde…",
    where: "Menu ☰ → **Liaisons entre projets**.",
    steps: [
      "Dans chaque projet, marquez les emplacements avec des **aides fixation** (voir la page précédente), à la même distance les unes des autres.",
      "Ouvrez le projet à équiper, puis **Liaisons entre projets** et touchez l'**autre projet** dans la liste.",
      "L'application compare les **espacements** entre les formes : la disposition peut être déplacée, tournée ou retournée (la seconde pièce se retourne à l'assemblage). Un écart de plus de 0,15 mm est refusé avec un message.",
      "Elle propose les **fixations qui conviennent aux formes** : un rond donne pion, aimants, vis et insert, vis et écrou captif, quart de tour ; un rectangle donne tenon et mortaise, queue d'aronde, coulisse en T ; toutes les formes, triangle compris, donnent un tenon et un logement de même forme.",
      "Choisissez la fixation, **qui est mâle ici** (l'autre projet reçoit la moitié femelle), saisissez les valeurs, puis **Créer la liaison dans les deux projets**.",
      "Chaque projet reçoit sa moitié, avec des variables **liaison1_male_…** et **liaison1_femelle_…** modifiables dans le menu Variables.",
    ],
    tips: [
      "Les tailles viennent des formes dessinées dans chaque projet. Aucun jeu n'est inventé : il vaut 0 tant que vous n'avez pas saisi celui de votre pièce d'essai.",
      "L'ancienne version de l'autre projet est gardée dans ses **Sauvegardes automatiques** : vous pouvez la restaurer.",
      "Les fixations se posent sur le dessus des pièces. Les charnières et les crémaillères ne sont pas encore proposées.",
    ],
    shots: [{ img: "liaisons-1", caption: "L'autre projet choisi, mêmes espacements, fixations proposées." }, { img: "liaisons-2", caption: "Réglages et création de la liaison." }],
    see: ["aide-fixation", "fixations", "sauvegardes"],
  },
  {
    id: "export-stl", cat: "projets", title: "Exporter en STL pour l'impression", summary: "Le fichier à envoyer à votre trancheur.",
    where: "Menu ☰ → **Exporter**.",
    steps: [
      "Ouvrez le menu puis **Exporter**.",
      "Vérifiez les informations : dimensions, étanche, volume.",
      "Choisissez la **précision** : Standard (0,1 mm), Fin (0,05 mm, recommandé), Très fin ou Maximum.",
      "Touchez **Exporter en STL** : le fichier est un STL binaire en millimètres.",
    ],
    tips: ["Si la pièce n'est pas étanche, l'export le signale : corrigez l'opération en erreur d'abord."],
    shots: [{ img: "export-stl-1", caption: "La fenêtre d'export." }],
    see: ["export-autres"],
  },
  {
    id: "export-autres", cat: "projets", title: "Exporter en 3MF, OBJ ou image PNG", summary: "D'autres formats et une capture de la vue.",
    where: "Menu ☰ → **Exporter**.",
    steps: ["Touchez **3MF** ou **OBJ** pour ces formats.", "Touchez **Image PNG de la vue** pour enregistrer une capture de la vue 3D."],
    shots: [{ img: "export-autres-1", caption: "Les boutons d'export 3MF, OBJ et image." }],
    see: ["export-stl"],
  },
  {
    id: "export-projet", cat: "projets", title: "Sauvegarder et transférer un projet", summary: "Exporter et importer un fichier projet.",
    where: "Menu ☰ → **Exporter** → **Projet (.json)**, et **Projets** → **Importer**.",
    steps: [
      "**Exporter** → **Projet (.json)** enregistre un fichier `.dao3d.json` avec toutes les opérations, variables et réglages.",
      "Pour le restaurer ou le transférer sur un autre appareil : menu **Projets** → **Importer**, puis choisissez le fichier.",
      "Le projet importé s'ouvre en plus de ceux qui sont déjà ouverts.",
    ],
    tips: ["Faites une copie de sauvegarde de temps en temps : les projets ne sont enregistrés que sur cet appareil."],
    shots: [{ img: "export-projet-1", caption: "Le bouton d'export du projet." }],
    see: ["projets"],
  },
  {
    id: "reglages", cat: "projets", title: "Filament, imprimante et jeux", summary: "Choisir le filament et saisir les jeux mesurés.",
    where: "Menu ☰ → **Filament et imprimante**.",
    steps: [
      "Le bloc **Imprimante** rappelle les caractéristiques de votre machine (à vérifier auprès du constructeur).",
      "Choisissez le **filament** du projet ; l'étoile le met en favori ; **Autre filament** ajoute un filament personnalisé.",
      "**Jeux pour ce filament** : jeu de passage, correction de taraudage et jeu en plus des filets, en mm. Ils valent 0 tant que vous n'avez pas imprimé de pièce d'essai.",
      "**Filets : jeu selon ISO 965** : position des filets extérieur et intérieur, et jeu en % du diamètre (0,2 % au départ).",
    ],
    shots: [{ img: "reglages-1", caption: "Filament et jeux." }],
    see: ["jeux-filets", "vis-metriques"],
  },
  {
    id: "aide", cat: "projets", title: "Aide, raccourcis clavier et glossaire", summary: "Retrouver les gestes et ce tutoriel.",
    where: "Menu ☰ → **Aide** et **Tutoriels et glossaire**.",
    steps: [
      "**Aide** rappelle les gestes 3D, les raccourcis PC et la date de version.",
      "**Tutoriels et glossaire** ouvre ce glossaire : tapez un mot dans la recherche ou parcourez les catégories.",
      "Dans les panneaux de réglage, le bouton **?** ouvre directement la page de la fonction en cours.",
    ],
    tips: [
      "Raccourcis PC : Ctrl+Z / Ctrl+Y (annuler / rétablir), F (ajuster), O (perspective/ortho), 1 à 7 (vues).",
      "Dans l'esquisse : V sélection, L ligne, R rectangle, C cercle, A arc, P polygone, E ellipse, F congé.",
    ],
    shots: [{ img: "aide-1", caption: "La fenêtre Aide." }],
    see: ["ecran"],
  },
];

/** Page to show from the "?" button of an edit panel, by operation kind (or primitive shape). */
export const TUTO_FOR_KIND: Record<string, string> = {
  mesh: "ouvrir-stl", pocket: "extrusion-interieure", star: "formes-noel", moon: "formes-noel", heart: "formes-noel", tree: "formes-noel", snowflake: "formes-noel", bauble: "formes-noel", bell: "formes-noel", cane: "formes-noel", extrude: "extrusion", revolve: "revolution", hole: "trou", fillet: "conge", chamfer: "chanfrein", shell: "coque", text: "texte", texture: "texture",
  pattern: "motif-lineaire", thread: "filet-tige", sketch: "esquisse-rouvrir",
  box: "forme-cube", cylinder: "forme-cylindre", sphere: "forme-sphere", cone: "forme-cone", prism: "forme-prisme", trapezoid: "forme-trapeze", screw: "forme-tige",
};

export const pageById = (id: string): TutoPage | undefined => PAGES.find((p) => p.id === id);
