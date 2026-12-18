# Antibody scanner : contexte du projet

L'utilisateur parle français : répondre en français.

## But

Scanner l'étiquette d'une fiole d'anticorps (cytométrie) avec un téléphone fixé dans un support
imprimé en 3D. On tourne la fiole à la main devant la caméra. L'app assemble l'étiquette comme un
panorama, détecte que tout le tour a été vu et sort l'étiquette à plat, de bord à bord.

À terme, il faudra extraire : **marqueur, fluorochrome, fabricant, lot, numéro de catalogue**.
Cette étape n'est pas commencée : la v1 s'arrête à l'image à plat, par choix de l'utilisateur.

## Contraintes du montage

- Le téléphone et la fiole sont fixes : **pas de mouvement en x, y, z une fois le socle imprimé**.
  En revanche, la rotation manuelle est irrégulière, avec des allers-retours et des à-coups.
- La fiole est verticale et le texte horizontal, donc la rotation fait défiler l'étiquette horizontalement.
- La caméra voit la fiole à travers une fenêtre étroite du support : environ 118 px de large sur 630 px
  de haut dans une image 4K.
- Le diamètre des fioles varie : **ne jamais supposer de circonférence**, la mesurer par fermeture de boucle.
- Plateforme : **Android en priorité**, iPhone ensuite. Safari sur iPhone ne permet ni de régler
  l'exposition ni la mise au point, donc le « mode sport » sur iPhone demandera une app native (Swift).

## Fichiers

- `index.html` : l'interface (accueil, écran de scan, paramètres, registre). Publiée par GitHub Pages
  sur https://didzoscop.github.io/antibody-scanner/, mise à jour à chaque push sur `main`.
- `sync.js` : base partagée Supabase (connexion par équipe, synchronisation, gestion des équipes) ; `supabase/setup.sql`.
- `verify.js` : contrôle de cohérence en arrière-plan avec Antibody Registry ; `supabase/abcheck.sql`.
- `inventory.js` : onglets Boîtes et Consommés du registre, mode Consumed, rappels de stock.
- `boxes.js` : Box scan (formats de boîte, grille perso, placement de chaque fiole).
- `fill.js` : remplir une nouvelle boîte avec des anticorps d'autres boîtes (brouillon, confirmation).
- `reorg.js` : page Réorganiser (brouillon d'une ou plusieurs boîtes, nouveau tri, liste des mouvements, confirmation).
- `boxlabel.js` : « Box label » d'une boîte (feuille PDF à coller sur le couvercle, plusieurs designs ; « Box map » avant la v1.37).
- `citations.js` : onglet Citations de l'inventaire (listes d'anticorps par manip, paragraphe de citation avec RRID).
- `reader.js` : lecture de l'étiquette à plat (code 2D + texte, voir plus bas).
- `engine.js` : le moteur de scan (`ScanEngine`), indépendant de la caméra : il reçoit les pixels RGBA de la zone.
- `mascot.js` : la mascotte (fiole en pixel art, grille 70 × 75 comme celle de Petri·Capture), l'animation
  de remplacement de fiole dans le socle et les flèches de rotation.
- `fonts/ByteBounce.ttf` : police reprise de Petri·Capture.
- `manifest.webmanifest`, `sw.js`, `icons/` : app installable depuis Chrome (plein écran, paysage), utilisable
  hors ligne. Le service worker prend le réseau d'abord, donc chaque push est visible sans réinstaller.
  Les icônes sont la mascotte agrandie sur fond bleu (la version « maskable » a plus de marge).

## Direction artistique

Identique à Petri·Capture (`D:\Documents\petri-capture`, https://github.com/Didzoscop/petri-capture) :
encre `#1A1A1A`, traits de 3 px, ombres décalées pleines, boutons carrés, titres en capitales espacées,
police ByteBounce avec Pixelify Sans en secours. Seule différence : le fond est bleu pastel (`--bg:#CFE4F2`, `--paper:#F1F7FB`).

## Déroulé de l'écran de scan

L'app est **en paysage uniquement** : verrouillage d'orientation en plein écran sur Android, sinon un écran
« tournez le téléphone » couvre tout en portrait (sur écran tactile seulement). Aperçu caméra à gauche, panneau à droite.
Langue : **anglais seulement** depuis la v1.40 (le français et son drapeau ont été retirés, demande de l'utilisateur) :
textes dans `I18N.en` (index.html), `data-i18n` dans le HTML, `t('clé')` dans le JS. Le bouton « Lens / Objectif » en haut
à droite de l'aperçu fait défiler les caméras arrière exposées par le navigateur (choix mémorisé dans `prefs.lens`) ;
il est masqué s'il n'y en a qu'une.

`zone` (on règle le cadre, socle vide, au doigt : glisser, coins, pincer) → « Run scan » mémorise le fond
→ `wait` (fiole détectée quand la zone diffère du fond) → `scan` (flèches qui tournent, barre de progression)
→ `done` (scan enregistré dans le registre, animation de remplacement) → socle vidé → `next` → fiole posée → `scan`.
La détection compare une image 12 × N en gris au fond, avec hystérésis et 6 images de confirmation ; le fond suit
lentement la lumière quand le socle est vide. Avec une vidéo de test, la détection du socle est ignorée.
Le registre est stocké sur l'appareil (IndexedDB, base `antibody-scanner`).
- `serve.js` : serveur local pour tester. `http://localhost:8080` sur le PC, et
  `https://<IP>:8443` pour un téléphone sur le même Wi-Fi (certificat auto-signé généré dans `cert/`,
  à ne jamais commiter). `TEST_VIDEO=chemin.mp4 node serve.js` sert en plus une vidéo sur `/test.mp4`.
- `tools/*.py` : prototypes Python (OpenCV + NumPy) qui ont servi à valider l'approche.
  `unroll.py` fait la chaîne complète vidéo → étiquette à plat.
- `docs/*.png` : résultats obtenus sur la vidéo de test.

Rejouer tout l'enchaînement socle vide → fiole → échange (détection du socle comprise) : ajouter `&detect=1`
(et `&fps=30` pour une vidéo à 30 i/s, `&start=` en secondes). Vidéo de l'utilisateur dans le socle :
`?video=test/local/socle_2fioles.mp4&roi=0.4479,0.1389,0.1094,0.4907&fps=30&detect=1` → BioLegend (P 589) et BD (565),
toutes deux complètes, jonction trouvée.

Tester l'app sur une vidéo sans caméra :
`http://localhost:8080/?video=test/fiole_siglec-f.mp4&roi=0.4792,0.2778,0.0307,0.2917`
(marche aussi en ligne : `https://didzoscop.github.io/antibody-scanner/?video=test/fiole_siglec-f.mp4&roi=…`)
(le ROI est en fractions de l'image et correspond à la vidéo de test de l'utilisateur). Avec une vidéo,
l'app avance image par image par `seeked`, ce qui marche même dans un onglet masqué, mais lentement.

## Lecture de l'étiquette (reader.js, v0.15)

Sur l'appareil, rien n'est envoyé : à la fin de chaque scan, en arrière-plan, sur l'étiquette à plat.
- **Code 2D** : zxing-wasm 3.1.7 (jsDelivr, build `iife/reader`, `textMode: 'HRI'`), essayé à ×1 puis ×2. Codes GS1 :
  (01) GTIN, (10) lot, (17) péremption AAMMJJ, (240) réf. Prioritaires sur le texte. BD met le n° de catalogue dans le
  GTIN (00382906127990 → 612799) : un catalogue lu à 1–2 chiffres près d'un seul endroit du GTIN est corrigé.
- **Texte** : Tesseract.js 7.0.0 (`eng`), image en gris, contraste étiré, agrandie ×2, ×3 et ×4, vote par champ.
  Règles : Cat/REF, Lot, Clone, Exp ; fabricants et fluorochromes par listes ; numéros de fluorochromes vérifiés
  contre ceux qui existent (BUV305 → BUV395) ; marqueur après « Anti-Mouse/Human/… », sur la ligne ou la suivante.
- **Mesure** (6 étiquettes : 3 du socle v2, 2 de l'ancien socle, la vidéo de test ; 7 champs) : 37/42 justes ;
  socle v2 (4K) 20/21 (clone 30-F11 lu 30-F1). Une seule taille : 33–35/42. ~1,3 s par étiquette sur PC.
- **Code lu en direct (v0.16)** : pendant le scan, une image sur trois, la zone en pleine résolution (≤ 1000 px de
  haut) passe dans zxing (`LabelReader.scanCode`, ~4 ms) jusqu'à ce qu'un code soit lu. Sur l'étiquette à plat le
  code est souvent coupé par la jonction (fiole BioLegend CD183 : DataMatrix coupé en deux, lot illisible). Codes
  BioLegend : « 126528   B350197 » = catalogue + lot (`parseCode`). Vidéo `test/local/biolegend_cd183.mp4`
  (roi 0.4427,0.2083,0.0755,0.3704) : code lu sur 7 images sur 179 ; tous les champs justes.
- **Dans un worker (v0.17, `code-worker.js`)** : en v0.16 la lecture en direct se faisait sur le fil principal ; copier
  la zone d'une image 4K (`drawImage(video)` + `getImageData`) coûtait 19 ms sur Mac à chaque essai, bien plus sur
  téléphone, et l'utilisateur a eu des étiquettes très mal assemblées (suivi décroché faute d'images traitées).
  Maintenant `createImageBitmap(video, zone, taille ≤ 900 px)` (0,1 ms) est transféré au worker, une image sur quatre,
  une lecture à la fois. Ne jamais remettre de travail lourd sur le fil principal pendant le scan.
- **Tous les codes (v0.22)** : 1D et 2D (DataMatrix, QR, Aztec, PDF417, GS1-128, GS1 DataBar, EAN/UPC, Code 39…),
  en direct (worker, jusqu'à 3 codes différents par fiole) et sur l'étiquette à plat. GS1 : chaque élément fait foi.
  EAN/UPC/ITF-14 seul : GTIN (le catalogue BD s'y retrouve). Code sans étiquettes : chaque morceau (≥ 4 caractères) est
  comparé au catalogue et au lot lus dans le texte (distance d'édition, confusions 6/8, 0/O, 1/I… à moitié prix) ; le
  plus proche remplace la lecture s'il diffère d'au plus un tiers des caractères ; un champ que le texte n'a pas donné
  est rempli par la règle « chiffres puis lettres » (BioLegend). 7 cas construits justes ; EAN-13 dessiné lu par le
  worker. CSV : `barcode_info` (contenu) et `barcode_type` (format), `rec.codeFmt`.
- « Isotype: Armenian Hamster IgG » n'est pas un contrôle isotypique (seul « Isotype control » l'est). Valeurs en anglais.
- **Confiance par champ (v0.21)** : 'code' (code 2D), 'sure' (3 lectures d'accord ; pour catalogue/lot/clone, mot lu à
  confiance ≥ 80), 'unsure', 'missing'. Sur 7 étiquettes (46 champs) : 34 sûrs tous justes, les 8 erreurs parmi les
  12 incertains. La confiance par caractère de Tesseract vaut toujours ~99 (inutile) ; `lstm_choice_mode` ne renvoie
  pas d'alternatives en v7. `rec.conf` et `rec.auto` (valeurs lues) sont gardés ; `readingStats` compare `auto` aux
  champs des scans vérifiés et affiche la fiabilité mesurée (registre, relecture). Test : sûrs 37/37 justes,
  incertains 4/8.
- **v0.23** : les champs pris dans un code-barres (confiance 'code') comptent comme sûrs (validation en bloc) et leur
  fiabilité est affichée à part (« Codes-barres : x % justes »). Le bouton Relecture ouvre un choix : tout ce qui reste
  à vérifier, ou la dernière session seulement (`lastSession`, pause d'1 h).
- **Relecture (v0.21)** : page plein écran, portrait si possible (`screen.orientation.lock('portrait')`, l'écran
  « tournez le téléphone » est masqué) ; propose d'abord de valider d'un coup les scans entièrement sûrs, puis fait
  défiler les autres, les plus douteux d'abord ; champs incertains en orange « ? », champs clés vides en pointillés.
- Champs dans la fiche du scan (registre), modifiables, « Relire » relance la lecture sur l'image enregistrée.
  Bord vert = valeur lue dans le code 2D. Les bibliothèques viennent de jsDelivr : il faut du réseau à la 1re lecture.
- Piste écartée pour l'instant (choix de l'utilisateur) : lecture par Claude (API payante, images envoyées) ;
  contrôle de cohérence catalogue / marqueur / fluorochrome : plus tard.

## Registre, export, sauvegarde (v0.19)

- Carte « dernier anticorps » du panneau : vignette, marqueur · fluorochrome, Cat · Lot ; mise à jour seulement hors
  scan (v0.21 : la lecture d'une fiole finissait pendant la rotation de la suivante et la carte changeait en plein scan).
- **Page entière (v0.22)** au lieu d'un panneau latéral : commandes compactes dans une colonne à gauche (paysage) ou
  en haut (portrait), liste sur toute la hauteur, en grille de cartes de 250 px.
- Liste des scans (vignette, marqueur · fluorochrome, Cat · Lot · fabricant, date, badge vérifié / à vérifier /
  incomplet), avancée en tête (« N scans · C vérifiés · T à vérifier »), recherche dans les champs. Accessible aussi
  pendant le scan (bouton Registre du panneau) ; le panneau montre le dernier scan lu (un appui ouvre sa fiche).
- Fiche : chaque modification est enregistrée 0,4 s après la frappe (et à la fermeture) ; « Vérifié ✓ » marque le scan
  vérifié (`checked`) ; « Rescanner » : le prochain scan terminé remplace celui-ci (`rescanId`), puis il est relu.
- Export CSV (UTF-8 avec BOM pour Excel, virgules, tout entre guillemets) : id, date, marker, fluorochrome,
  manufacturer, catalogue, lot, clone, expiry, code_2d, checked, complete_scan, source (v0.21 : plus de gtin,
  « complete_scan » au lieu de « incomplete_scan »). « CSV : dernière session » : scans depuis la dernière pause d'1 h. Partage natif (Fichiers,
  e-mail) si possible, sinon téléchargement.
- Sauvegarde : un .json avec champs + images en JPEG 0,85 (~60 Ko par scan) ; « Restaurer » ajoute les scans absents
  (même `date` = déjà là). `navigator.storage.persist()` demandé au démarrage ; la note dit si c'est accordé.
- **Ajout à la main (v0.20)** : « + Ajouter à la main » crée une fiche sans image (`manual: true`, `blob` absent),
  enregistrée tout de suite, supprimée si on la ferme vide. « Scanner cette fiole » lui ajoute une image (rescan) : les
  valeurs tapées sont gardées, la lecture ne remplit que les champs vides. CSV : colonne `source` (scan / manual).
- Sûreté : chaque scan est écrit dans IndexedDB dès la fin de la fiole. Au démarrage, les scans jamais lus (app fermée
  pendant la lecture) sont relus (`readPending`). Un plantage ne perd que la fiole en cours.
- Aperçu caméra carré, centré (`object-fit: cover`, `videoBox` en mode cover) : le panneau récupère la place ; le cadre
  est gardé dans la partie visible (`clampRoi`).

## Box scan (boxes.js, v0.24)

Écran de scan au repos : « Batch scan » (fioles enchaînées, comme avant) ou « Box scan ». Box scan ouvre le choix de
la boîte : reprendre une boîte commencée (« nom — n/total ») ou en créer une : format 10 × 10 (défaut), 9 × 9, 5 × 5, ou
perso (lignes × colonnes ≤ 26, « Sélectionner plusieurs cases » puis Fusionner : un rectangle qui ne coupe aucune
fusion existante ; Défusionner) enregistré sous un nom, puis nom de la boîte. Après chaque fiole (`finish`), la boîte
s'affiche en grand (`placing` met le scan en pause) ; la prochaine case libre, ligne par ligne, est présélectionnée ;
une case occupée demande confirmation et l'ancien anticorps perd sa case (`pos` vide). Position : « B4 », plage
« A1-B2 » pour une case fusionnée (lignes en lettres, A en haut ; colonnes en chiffres). Un double appui sur Confirm
ne range qu'une fois (`saving`). Formats et boîtes : localStorage (`boxPresets`, `boxes`) et sauvegarde .json ; la case
est gardée avec le scan (`box`, `boxName`, `pos`), modifiable dans la fiche. CSV : colonnes `box` et `position` après la
date. Testé : vidéo socle v2, format perso 6 × 8 avec A1-B2 fusionné, 3 fioles rangées (dont un remplacement).

- **Plan de boîte (v0.42)** : en Box scan, le panneau du scan montre la boîte en cours en points (`#miniBox`,
  `drawMini`) : plein = occupée, vide = libre, orange = prochaine case libre (celle proposée après le scan). Mis à jour
  à chaque placement (`updateInfo`). Format par défaut : 9 × 9 (avant 10 × 10).

- **Points d'état (v0.43)** : dans une boîte consultée (onglet Boîtes du registre), chaque case occupée a un point en
  bas à droite (`dotOf`, inventory.js) : rouge = lecture ratée (scan partiel ou rien lu parmi marqueur, catalogue, lot,
  fluorochrome), vert = vérifiée par la personne ou confirmée par Antibody Registry, orange = vérification manuelle
  nécessaire ; pas de point sinon (pas encore vérifiée, type « else »).

- **v0.44** :
  - Plan de boîte du scan déplacé en petit en haut à droite du panneau (cases de 5 à 8 px).
  - Déplacer une fiole : dans une boîte consultée, un appui sélectionne la fiole et ouvre une croix de flèches
    (`#movePad`, colonne de gauche ; en portrait en bas à droite). Chaque flèche la pousse d'une case (échange si la case
    est prise) ; un appui sur une case vide l'y envoie ; « Details » ouvre l'ancien menu (ouvrir, consommer). Journal : move.
  - Bouton ↺ (`#btnRestart`, en haut à gauche, pendant scan/done) : abandonne le scan et remesure le socle vide
    (det.bg remis à zéro). À n'utiliser que fiole retirée (sinon le fond appris contient la fiole).
  - Panorama raté : tour (largeur) comparé à la médiane des derniers scans de la série (même cadre, `recentW`) ; hors
    0,7–1,5 × : on refait le tour une fois, automatiquement. Pas sur Stop, pas sur vidéo. Base : 2 ratés sur 48 dans la
    boîte de décembre 2026, deux fois plus étroits que les autres. Pas testé sur un vrai panorama raté.
  - Correction automatique (verify.js, `fix`) : fiole confirmée par son catalogue ; clone ou mot du marqueur qui ne
    diffère du registre que par des confusions de lecture (1/I/l, 0/O, 5/S, 2/Z, 8/B, et 6/8 pour le clone seulement),
    même longueur, ≤ 2 caractères. Il faut un autre champ qui concorde de lui-même ; le clone exige le marqueur. Jamais
    catalogue, lot, date. Ancienne valeur dans `rec.autofix`, journal « autofix », info-bulle « corrected… (read: X) ».

- **Clone du registre (v0.45)** : catalogue + marqueur + fluorochrome concordent et le fabricant ne contredit pas →
  le clone du registre remplace la lecture, même très différente (« 83103 » → CXCR3-173, « 4512 » → 4B12, 30-F1 →
  30-F11). Choix validé par l'utilisateur. Fabricant contredit ou fluorochrome inconnu : pas de correction.

- **Pièce des boîtes (v0.46)** : `box.room` (« 2.21 Lung Lab »). Choisie à la création de la boîte (champ Room,
  `<datalist id="roomList">` : pièces existantes ou nouvelle ; la dernière utilisée est proposée, `lastRoom`) et
  modifiable dans la boîte consultée (en-tête). Liste des pièces = `store 'rooms'` ([{name}], synchronisée : kind
  'room' dans META de sync.js) ∪ pièces des boîtes ; une pièce tapée une fois reste proposée. Liste des boîtes : pièce en
  3e ligne. CSV : colonne room (avant box). Journal : boxroom.

- **v0.47** : sur ordinateur (`hover:hover` et `pointer:fine` ; sans condition de largeur depuis v0.48, un portable à 150 % passait sous 1000 px) boutons plus grands ; téléphone
  inchangé. Admin : bouton « ↻ Read all again » dans une boîte consultée (`rereadBox`) : relit une à une les fioles
  non vérifiées et non saisies à la main (les autres restent telles quelles) ; image téléchargée d'abord si l'ordinateur
  ne l'a pas encore (`Sync.fetchImage`). Puis vérification relancée.

- **v0.49** : boîte consultée : titre « nom · pièce » + crayon ✎ qui ouvre la modification du nom et de la pièce.
  Renommer (`Boxes.rename`) met aussi à jour `boxName` de chaque fiole de la boîte ; journal : boxrename.

- **v0.50** : boîte consultée : un appui sur une fiole ouvre sa fiche (étiquette + champs). Déplacer : bouton
  « ✥ Move in box » de la fiche (`Inventory.startMove`) → boîte ouverte, fiole sélectionnée, croix de flèches ; pendant
  le déplacement, un appui sur une autre fiole la sélectionne, « Open » au centre de la croix ouvre la fiche.

- **v0.51** : boîte consultée : appui / clic simple = fiche, toujours (même pendant un déplacement) ; appui long
  (500 ms, téléphone) ou clic droit (ordinateur) = sélection pour déplacer (`opt.onHold` de `drawGrid`, le clic qui suit
  un appui long est ignoré). Le bouton « Move » de la fiche reste.

- **v0.52** :
  - Boîte consultée : bouton « CSV of this box » (fioles en stock de la boîte, `exportCsv`).
  - Checklist : bouton « Add to checklist » de la fiche (à côté de Rescan) → `rec.todo` (synchronisé). Onglet
    « Checklist (n) » du registre (`renderTodo`) : trié par pièce, boîte, case ; un appui ouvre la fiche, qui affiche
    « find it in: pièce · boîte · case » (`whereOf`). Rescan garde la même fiche (même boîte, même case). « Checked »
    (fiche ou relecture) retire la fiole de la checklist. CSV : colonne checklist. Journal : todo, todo-off.

- **v0.53** : fiole dans la checklist : pastille violette « in checklist » dans le registre et point violet dans la
  boîte, à la place du statut de lecture (quel qu'il soit). Retrait de la checklist (Checked) vérifié en local : la
  fiche et le registre repassent à l'état normal. Entre deux appareils : délai de synchronisation (≤ 30 s).

- **v0.54** : relecture : bouton « Add to checklist » (`#rvTodo`) → fiole ajoutée et passage à la suivante ; bandeau
  « find it in ». Les fioles de la checklist ne sont plus proposées en relecture. Boîte consultée : « Review this box
  (n) » → `openReview(false, boxId)`, relecture limitée à la boîte.

- **v0.55** : réglage « Display » (Auto / Computer / Phone) dans les Réglages, propre à l'appareil (`prefs.device`) ;
  aussi par l'adresse `?device=computer` ou `?device=phone`. Pose la classe `desk` sur <html> (styles ordinateur :
  `html.desk …`). Auto = souris détectée ; l'utilisateur trouvait la détection seule peu fiable.

- **v0.56** :
  - Fiche : petite roue « Checking Antibody Registry… » tant qu'une fiole modifiée n'est pas revérifiée (`needs(r)`).
  - Box scan : case proposée = celle à droite de la dernière rangée dans la boîte (`lastPos`), ligne suivante en bout
    de ligne, première libre à partir de là (`nextFree`, aussi pour le point orange du plan).
  - Nomenclature du registre : marqueur reconnu pour ce catalogue (et fabricant, fluorochrome, clone non contredits) →
    marqueur (cible du registre), clone, fluorochrome, fabricant remplacés par ceux du registre ; jamais catalogue, lot,
    date. Lettres grecques (`greekify` : Fc epsilon RI alpha → FcεRIα). Un champ remis à la main après une correction
    n'est plus touché (`autofix[k].to` différent).
  - Équipes : une personne ne voit que son équipe (déjà le cas). Admin : bouton « Working for: X » (Réglages) →
    `Sync.switchTeam` (tout envoyer, vider la copie locale, recevoir l'autre équipe ; `team.home` garde l'équipe Admin).
    Création de boîte par l'admin : champ Team obligatoire (bascule sur cette équipe). Boîte consultée : « Team: X »
    → `Sync.moveBox` (lignes copiées dans la nouvelle équipe, supprimées dans l'ancienne, images copiées puis
    effacées). Pas testé connecté.
  - CSV : un seul bouton « ⬇ CSV » → Everything / session / One box… (`choose()`, fenêtre de choix générique).
  - « ⇄ Swap box » (registre) : page à deux boîtes (`openSwap`) From… / To… (existante ou nouvelle : fenêtre de création
    en mode `onCreate`, sans scan) ; appui sur une fiole = sélection, sur une case vide = rangement, dans les deux sens.
  - `choose()` : n'écoute « close » que si la fenêtre est vraiment fermée (deux choix enchaînés se fermaient).

- **v0.57** : « Register » renommé « Inventory » (« Inventaire ») dans l'interface (le code garde register/regpage).
  Fiche : Rescan et Read again sous l'image ; à droite Checked seul (vert une fois vérifiée, `.btn.done`), puis Mark
  consumed + Move in box, puis Reminder + Add to checklist ; étiquettes des champs plus grandes (1,2 em, gras).

- **v0.58** :
  - Swap box : ↶ ↷ (`swHist`, `swAt`, `place()` refuse une case prise entre-temps) ; points d'état sur les cases
    (`Inventory.dotOf`).
  - Équipes (admin, Réglages → Manage teams, existait déjà : créer, renommer, mot de passe, supprimer) : nombre de
    boîtes et de fioles par équipe (`teamCounts`) ; renommer : tout est rattaché à l'identifiant, les téléphones prennent
    le nouveau nom à la synchronisation (`refreshTeam`, qui signale aussi une équipe supprimée) ; supprimer une équipe
    qui a un inventaire : le déplacer vers une autre équipe (`moveTeam`, images comprises) ou tout effacer (images
    effacées aussi) — avant, la base effaçait l'inventaire en silence (cascade). Pas testé connecté.

- **v0.59** : Manage teams : bouton « People » par équipe → liste des ID (déclarés à la connexion, pas de comptes
  personnels) tirée du journal (`teamPeople`) : dernière et première activité, nombre d'actions. Lecture des logs
  réservée à l'admin (RLS logs_read) ; non testé connecté (sans session : « permission denied for table logs », normal).

- **v0.60** : admin, onglet Boxes : toutes les boîtes de toutes les équipes, rangées par équipe (`Sync.allBoxes` : boîtes
  et nombre de fioles rangées, lus dans la base, relus toutes les 20 s au plus). L'équipe pour laquelle il travaille en
  premier (copie locale) ; ouvrir une boîte d'une autre équipe = `switchTeam` puis la boîte s'ouvre. Après « Team: X »
  (déplacer une boîte), la boîte apparaît sous sa nouvelle équipe.

- **v0.61** : Manage teams : liste des personnes affichée d'office sous chaque équipe (« People » la masque) ; règle
  `.remrow.tmrow` (flex) : avec `.tmrow` seul, la grille de `.remrow` l'emportait et la liste passait à droite.

- **v0.62** : incident (décembre 2026) : l'admin a cru son inventaire effacé ; il regardait une autre équipe, après avoir
  touché la boîte d'une autre équipe (bascule silencieuse de « Working for »). Désormais : bandeau orange « Working
  for: X · Change » en haut de l'inventaire (admin), et confirmation avant toute bascule (ouvrir une boîte d'une autre
  équipe, créer une boîte pour une autre équipe).

- **v0.63** : admin : « ⬇ Backup all teams » (inventaire) → .zip (JSZip 3.10.1, cdnjs) : data.json (teams,
  team_accounts, items y compris supprimés, logs) + labels/<équipe>/<fiole>.png (toutes les images, listées dans
  Storage). Restore accepte ce .zip (admin) : choisir l'équipe sauvegardée, puis l'équipe cible si elle n'existe plus ;
  éléments non supprimés réécrits (upsert, la sauvegarde l'emporte), images renvoyées. Pas testé connecté (zip testé).

- **v0.64 — admin « toutes les équipes »** (remplace « Working for ») : l'admin reçoit les éléments de toutes les
  équipes (pull sans filtre d'équipe, `pullTs.all`) ; chaque fiole garde `rec.team`, chaque boîte/pièce/format/rappel
  `team_id` ; envois vers l'équipe de l'élément (`tidOf`) ; suppressions notées avec leur équipe (`pendingDel.tid`).
  Une suppression venue d'une équipe ne touche pas un élément d'une autre équipe de même identifiant (après un
  changement d'équipe). `retag(r, tid)` : fiole rangée dans une boîte d'une autre équipe (rangement après scan, Swap
  box) → `moveFrom` : au prochain envoi, ligne dans la nouvelle équipe, image copiée, ligne de l'ancienne notée
  supprimée. Création de boîte : équipe obligatoire, `box.team_id`, sans changer de vue. Boxes : groupées par équipe
  (locales). « Team: X » d'une boîte = son équipe ; `moveBox` garde tout en local et change l'équipe. Ancien état
  « Working for » : retour à l'équipe Admin et copie locale refaite (`needWipe`).
  pull : pages à décalage depuis un même instant de départ (avant, des lignes de même `updated_at` pouvaient être
  sautées au-delà de 500).
  Swap box : journal « move » avec fromBox/fromPos/toBox/toPos (+ fromTeam/toTeam si l'équipe change ; admin seulement).
  Testé : interface (équipes simulées). Pas testé contre la vraie base.

- **v0.65** : bug signalé : admin en v0.64 voyait les boîtes de toutes les équipes mais pas leurs fioles (« 1 scans »).
  Cause pas encore trouvée. Ajouts : Réglages → « Reload everything » (admin) : copie locale refaite depuis la base et
  message « Base : n fioles · sur cet appareil : m » pour le diagnostic ; au démarrage, plus de synchronisation en même
  temps que le vidage de l'ancien mode ; pull : données absentes tolérées, même fiole vue deux fois dans une page pas
  ajoutée deux fois. Règle voulue par l'utilisateur : hors admin, une boîte d'une autre équipe n'est jamais visible ;
  l'admin voit les boîtes AVEC leur contenu, jamais une boîte vide par manque de droits.

- **v0.66** : cause du bug v0.64 trouvée : au premier démarrage, `wipeLocal` et une synchronisation tournaient en même
  temps ; le vidage effaçait les fioles juste reçues mais `pullTs.all` restait posé → plus jamais redemandées (les
  boîtes modifiées récemment revenaient, d'où des boîtes « vides »). Corrigé en v0.65 (pas de parallèle) ; v0.66 :
  réparation unique `repull66` (pullTs effacé une fois → tout est redemandé, rien n'est effacé). Base vérifiée par
  l'utilisateur : KH 2 boîtes · 98 fioles, ML 1 boîte · 14 fioles.

- **v0.67** : incident : chez l'admin, les fioles disparaissaient toutes les ~30 s (il ne restait que celle de l'équipe
  Admin). Cause probable : une ancienne version encore ouverte dans un autre onglet / la fenêtre de l'app installée
  (même copie locale) ; sa synchronisation relisait les lignes « supprimé » laissées dans l'équipe Admin par les
  changements d'équipe et effaçait les fioles de même uid sans regarder l'équipe. Parades : la version la plus récente
  s'annonce (`localStorage['abs-live']`), une plus ancienne se recharge (événement storage, et avant chaque
  synchronisation `appStale()`) ; une suppression venue de la base n'efface jamais une fiole d'une autre équipe
  (`tidOf(l) === row.team_id`, pour tout le monde). Inventaire : rouvert sur la liste des boîtes (`Inventory.home`) et
  synchronisé à l'ouverture.

- **v0.68** : `settled(r)` = vérifiée par la personne OU confirmée par Antibody Registry → plus de « ? » (étiquettes des
  champs, nom dans la liste). Recherche de l'inventaire valable sur tous les onglets (`renderSearch`) : sections
  Antibodies (champs, boîte, case, pièce ; consommées en dernier, badge « consumed »), Boxes (nom ou pièce ; un appui
  ouvre la boîte), Rooms (un appui cherche la pièce). `scanRow` partagé. Onglet « Scans » → « All scanned ».

- **v0.69** : bouton Checked de la fiche toujours vert ; « ☐ Checked » tant que la fiole n'est pas vérifiée,
  « ☑ Checked » ensuite.

- **v0.70 — fiche refaite** (choix de l'utilisateur parmi 3 maquettes) : ordinateur (`html.desk`) = maquette A :
  en-tête nom + pastille d'état + emplacement/date (`ficheHead`), étiquette à gauche avec Rescan / Read again, champs
  en trois sections (Antibody, Reference, Location), barre d'actions en bas (Checked, Move, Consumed, Reminder,
  Checklist … Save, Delete, Close) ; la barre reste visible, le contenu défile. Téléphone = maquette B : étiquette en
  haut, champs sur deux colonnes, grand Checked, puis Rescan / Move / Checklist / « ⋯ » (Read again, Consumed,
  Reminder, Save, Delete) / Close. Classes `desk-only` / `phone-only`. Checked est hors du formulaire
  (`form="fields"`).

- **v0.71 — fiche, variante 3** : carte d'emplacement en haut de la colonne des champs (`#locCard`, `showLoc` : case
  en grand, boîte, pièce, bouton Move) ; boîte et case ne sont PLUS des champs modifiables dans la fiche (risque
  d'erreur, demande de l'utilisateur) : on les change avec Move / Swap box. Champs en grille de deux colonnes, nom
  au-dessus (ordinateur et téléphone). Barre : Checked en dernier, à droite (ordinateur) ; en haut, pleine largeur
  (téléphone, `order:-1`).

- **v0.72** : Swap box ouvert depuis une boîte consultée → cette boîte déjà en « From… » (`openSwap(Inventory.openBoxId)`),
  modifiable.

- **v0.73** : fiche sur téléphone couché (paysage, hauteur ≤ 560 px) : tout sur un écran sans défiler — étiquette à
  gauche (≤ 32 vw), carte d'emplacement et champs compacts sur trois colonnes à droite, une ligne de boutons (Checked à
  droite). Vérifié à 844 × 390 : rien à défiler. Le téléphone en portrait garde la maquette B.

- **v0.74** : téléphone (portrait et paysage) : dans la fiche, les champs viennent d'abord ; la ligne « Confirmed by
  Antibody Registry » et la carte d'emplacement passent en bas (CSS `order`), pour voir les infos sans défiler.

- **v0.75** : ordre des champs de la fiche : Type, Marker, Fluorochrome, Clone, Catalogue no., Lot, Manufacturer, Expiry.

- **v0.76** : un seul ordre des champs partout (fiche, relecture, CSV, `FIELDS`) : type, marker, fluorochrome, clone,
  catalogue, lot, manufacturer, expiry. La relecture a aussi le champ Type. Page Teams : ligne de l'équipe Admin sur
  fond orange pastel (`.adminrow`).

- **v0.77** : fusionner / séparer les cases d'une boîte existante : crayon de la boîte → en haut « ⊞ Merge » / « ⊟
  Unmerge » (`gridMode`, `editBox` : le mode reste ouvert d'un rendu à l'autre). Merge : toucher les cases (rectangle
  plein exigé), puis « Merge them » (`Boxes.mergeCells`) ; une fusion déjà incluse est absorbée, une fusion coupée
  refuse ; au plus une fiole dans le rectangle, elle prend la nouvelle case. Unmerge : toucher une case fusionnée
  (`unmergeSlot`) ; sa fiole va en haut à gauche. Journal : box-merge, box-unmerge, move.

- **v0.78** : pastilles : une fiole sans catalogue utilisable (ou type « else ») non vérifiée → orange (vérification
  manuelle) ; vérification pas encore faite → gris (`wait`) ; avant : aucune pastille. Lecture : « Cyanine » écrit en
  entier (PE/Cyanine5) reconnu (avant : « PE » seul). Vérification : fluorochrome lu à moitié (PE pour PE-Cy5),
  marqueur concordant et fabricant non contredit → fluorochrome du registre ; les fioles en « check » d'avant sont
  revérifiées une fois (`verify.ver` 2). Boîtes triées par ordre alphabétique (inventaire, admin par équipe, Swap box).

- **v0.79** : cases de boîte (inventaire, placement, Swap box) : fluorochrome en gris sous le marqueur (`occ.sub`,
  si la case fait ≥ 30 px). Version de l'accueil plus grande (1 rem, gras).

- **v0.80** :
  - Fiche : taille constante sur ordinateur (min(96vw, 1100px) × min(94vh, 820px)).
  - Rescan : lance tout de suite un scan (batch, sans choix de mode) de CETTE fiole ; après le scan, retour à
    l'inventaire sur sa fiche ; boîte et case gardées. Bug corrigé : l'image d'un rescan n'était jamais envoyée
    (`imgUp` restait vrai).
  - Espèce (`fields.species`, CSV « species » ; `reactivity` / « species_reactivity » depuis la v0.84) : lue dans « anti-mouse », « Anti-Mouse/Rat », « anti-h/m »
    (`LabelReader.speciesOf`) ; complétée par le nom du registre si vide. Ordre : Type, Species, Marker…
  - Catalogue introuvable : variantes 6 ↔ 8 (une ou deux à la fois) en premier ; une variante qui ne diffère que par
    des 6/8 et qui confirme tout le reste est appliquée et confirmée toute seule (`only68`) ; les autres restent des
    propositions. Les variantes gardent la forme du catalogue lu (tirets).
  - Paysage sur téléphone : bandes vides à gauche et à droite (`--holder`, réglage « Side margins », 7 mm par défaut,
    ≈ 5,7 px/mm) pour le support imprimé.

- **v0.81** : fioles confirmées avant la v0.80 : l'espèce est tirée du nom de leur fiche registre déjà enregistrée
  (`refOf`), sans nouvelle recherche ; complétée au tour de vérification suivant (≤ 20 s).

- **v0.82** : espèce des fioles déjà lues : une fois par fiole (`speciesTried`), tirée du texte OCR déjà enregistré
  (`rec.ocr`, « Anti-Mouse »), sinon du nom de la fiche registre ; noms BD du registre « Ms CD193 », « Hu CD4 »
  reconnus (Ms → Mouse, Hu → Human, Rt → Rat). Les noms Thermo/eBioscience du registre n'ont pas d'espèce.

- **v0.83** : icônes en pixels SVG (`ICON` : box = bouchons de fioles vus d'en haut, proposition 4 choisie ; pen ;
  room) à la place des caractères ▦ ✎ ⌂ qui changeaient d'aspect selon l'appareil. `row(…, img, icon)`.

- **v0.84** (maquette de l'utilisateur) :
  - Inventaire : onglets en haut de la liste (`.rp-main` > `.rp-tabs`, classe `on`, `markTab` dans inventory.js) à la place
    des 4 boutons ; dessous, « + » à gauche (`btnAdd`) et téléchargement à droite (`btnCsv`), icônes pixel `ICON.plus`,
    `ICON.download` ; Close remplacé par une maison (`regHome`, `ICON.home`, toit plein pour ne pas la confondre avec la
    pièce). Boutons à icône : classe `iconbtn`, l'aide (`title`) vient de `data-i18n-aria`. Écran ≤ 600 px : onglets resserrés.
  - Cartes d'anticorps (`scanRow` : All scanned, recherche) : petite fiole en haut à droite (`ICON.vial`, `.vialic`).
  - « + » : choix de l'emplacement d'abord (`adChooseBox` : boîtes triées « nom · pièce (n/total) », ou « sans
    emplacement » = ancien ajout), puis la grille de la boîte (`#addPage`, `adDraw`) : une case occupée est refusée
    (toast « A1 is already taken »), Confirm revérifie que la case est libre puis crée la fiche manuelle rangée là
    (`addManual(at)`, journal « place », `Sync.retag` pour une boîte d'une autre équipe). Sans boîte : ajout direct.
    Fiche fermée vide = supprimée (comme avant), la case redevient libre. Testé hors connexion.
  - CSV : colonne `excitation_laser` tirée du nom du fluorochrome (remplacée en v0.85, voir plus bas).
  - « Species » renommé « Species reactivity » (espèce visée, pas l'hôte) : clé `reactivity` partout (FIELDS, fiche,
    relecture, reader.js `reactivityOf`, verify.js FILL / `ref.reactivity` / `reactivityTried`) ; CSV `species_reactivity`.
    Anciennes fiches converties à la lecture (`DB.mig` dans `DB.all` / `DB.get` : fields, conf, auto, autofix,
    verify.ref, speciesTried), réécrites ainsi à la prochaine modification. Pas de colonne Supabase (tout est dans
    `items.data`) ; `supabase/reactivity.sql` (facultatif) renomme la clé dans la base sans toucher à `updated_at`.

- **v0.85** :
  - Onglets de l'inventaire sans barre de défilement (`overflow` visible : l'onglet actif déborde d'un trait sur la ligne).
  - CSV : `excitation_laser` remplacée par **`aurora_5l_peak_channel`** (V7, R2, YG9…), d'après la table Supabase
    `fluorochromes` (fichier de l'utilisateur : laser, longueur d'onde, pic d'émission, canal du pic sur Cytek Aurora 5L,
    brillance, source). Source : `supabase/fluorochromes.csv` → `node tools/fluorochromes-sql.js` → `supabase/fluorochromes.sql`
    (création de la table, RLS : lecture pour tous y compris sans compte, écriture admin ; upsert des 376 lignes). L'app
    la lit (`Sync.loadFluors`) au plus une fois par jour, au moment d'un export CSV, et la garde (`store fluoros`).
    Noms comparés par `fluoKey` (sans casse ni ponctuation ; Alexa Fluor = AF, eFluor = eF, Cyanine = Cy, Super Bright = SB),
    d'abord le nom normalisé par `fluorOf`, puis le texte tel quel ; fluorochrome de la fiole, sinon celui de `verify.ref`.
    Testé : 45 noms courants, tous trouvés (Biotin, non conjugué : vide). `laserOf` supprimé.

- **v0.86** :
  - Fiche et relecture : laser du fluorochrome en gris à droite dans sa case, non modifiable (« Red 640 nm · R2 » :
    laser, longueur d'onde et canal Aurora 5L de la table `fluorochromes`, `showLaser` / `fluoInfo`, mis à jour à la
    frappe). Table chargée au démarrage (`loadFluoros` au load) ; le cache garde maintenant `laser_nm`.
  - Relecture : une seule grille (`.rv-fields`, labels en `display:contents`), colonne des titres à la largeur du plus
    long, titres sur une ligne.
  - Boîte ouverte : bouton « Backup box » à gauche du téléchargement (`btnBoxBackup`, masqué sinon et pendant une
    recherche) : .json au format de la sauvegarde (`backupFile`, commun avec Backup) avec la boîte et ses fioles rangées,
    images comprises (téléchargées d'abord si besoin) ; « Restore » le recharge (fioles et boîte absentes ajoutées).
  - CSV « Choose boxes… » : cases à cocher (`pickBoxes`, `#pickDlg`), boîtes visibles par la personne (admin : toutes,
    par équipe), boîte ouverte cochée d'office, Toutes / Aucune. Remplace le choix d'une seule boîte.
  - All scanned / recherche : emplacement en pastille encre « ▦ A1 Box1 » (`.rloc`) au lieu d'être mêlé à Cat / Lot.

- **v0.87** :
  - Case fluorochrome : seulement le canal du pic (« YG1 »). La table Supabase `fluorochromes` n'existait pas encore
    (script pas lancé : erreur PGRST205) → copie de secours `supabase/fluorochromes.csv` lue par l'app tant que la table
    est absente ou injoignable (pas gardée en cache : la table est réessayée), aussi en cache hors ligne (sw.js).
  - Colonne de gauche : plus de Backup, Restore, Backup all teams (choix de l'utilisateur). Un seul bouton « Backup »
    (`btnBoxBackup`), onglet Boxes, à gauche du téléchargement : boîte ouverte → cette boîte ; sinon menu « Choose
    boxes… » (`pickBoxes`, cases à cocher), « All boxes » (tout l'inventaire de l'appareil, comme l'ancien Backup),
    et pour l'admin « All teams (.zip) » (`Sync.backupAll`) et « Restore a backup (admin)… ». Images manquantes
    téléchargées d'abord (`withImages`). Télécharger : tout le monde ; réimporter : admin seulement (`isAdmin`, vérifié
    aussi dans `restoreFile.onchange`). Menu admin pas testé connecté.
  - Table `fluorochromes` créée par l'utilisateur dans Supabase (376 lignes), lisible avec la clé publique.

- **v0.88 — cases de boîte en étiquettes** (maquette C choisie parmi 3, `mockups/boite.html`) : `drawGrid` (boxes.js,
  donc boîte consultée, placement après scan, Swap box, page « + ») : case vide estompée ; fiole = étiquette blanche,
  marqueur en grand, bande du bas à la couleur du laser (`laserKey` : préfixe du canal du pic, UV / V / B / YG / R,
  gris sans laser) avec « fluorochrome · canal » si la case (fusion comprise) est assez grande ; point d'état en haut à
  gauche ; fiole à vérifier / ratée / checklist entourée de sa couleur (`st-…`). Boîte consultée : jauge de remplissage
  et lasers présents (`legend`, inventory.js) : un appui n'affiche que les fioles de ce laser (`laserOn`). Cases d'au
  moins ~26 px : sur un téléphone couché, la boîte défile (avant : cases de 14 px illisibles).

- **v0.89** :
  - Fluorochrome pas complété depuis le registre (signalé : souvent les « V », V450…) : `fluorOf` ne connaissait qu'une
    liste de règles ; 259 noms sur 376 de la table Aurora 5L donnaient « rien » (V450, V500, Qdot, StarBright,
    NovaFluor, cFluor, Vio…), donc `regF` vide et rien à remplir. Et la 1re règle trouvée gagnait : APC-eFluor 780 →
    eFluor 780, PE-Vio770 → PE. Maintenant (`fluorMatch`, reader.js) : la correspondance la plus LONGUE parmi les règles
    (familles ajoutées) et les noms « Antibody conjugate » de la table (`LabelReader.setFluors`, appelé par
    `loadFluoros` ; pas les protéines fluorescentes ni les colorants : « anti-GFP » n'est pas un fluorochrome) ;
    AF647 / eF450 / Alexa 350 normalisés (`canonF`). 286/288 conjugués reconnus, aucun canal faux. La lecture des
    étiquettes en profite (V450 lu sur une étiquette BD). Cache `fluoros` : 5e colonne `category`. Vérification : la
    table est chargée avant (`checkOne`) ; tandem lu à moitié par la fin (eFluor 780 → APC-eFluor 780) ; fioles en
    vérification manuelle ou sans fluorochrome revérifiées une fois (`verify.ver` 3).
  - Cartes d'anticorps (All scanned, recherche) : bouton « Box » en haut à droite (`.gobox`, à côté de la carte : un
    bouton ne peut pas en contenir un autre) → `Inventory.showInBox(box, pos)` : boîte ouverte, case entourée de rouge
    (`.slot.flash`, `data-pos` posé par `drawGrid`), ~5 s puis fondu.
  - Liste des boîtes : jauge de remplissage (`.fillbar`, orange à 90 %, rouge pleine) ; v0.90 : verticale (malentendu) ;
    v0.92 : de nouveau sous les lignes de la boîte. Ce qui gênait l'utilisateur : un fin liseré vide en bas de la partie
    remplie, dû à la marge de `.rrow b` (titres) appliquée au remplissage → `margin:0`.
  - Maquettes de la carte d'anticorps (`mockups/carte.html`) : A pastille-bouton, B colonne d'emplacement, C laser +
    pied de carte ; B choisie.

- **v0.91 — carte d'anticorps, maquette B** (All scanned, recherche ; `scanRow`) : colonne d'emplacement à droite
  (`.locol`, `li.withloc`) : case en grand, boîte, « open › » ; un appui ouvre la boîte avec la case en rouge
  (`Inventory.showInBox`), le reste de la carte ouvre la fiche. Remplace la pastille encre (`.rloc`) et le bouton Box
  de la v0.89 (redondants). Boîte supprimée : colonne sans « open » ; en stock sans case : colonne en pointillés « no
  location » ; consommée : pas de colonne. Titre, Cat/Lot et statut passent à la ligne (avant, le statut pouvait être
  coupé ou sortir du cadre) ; carte étirée à la hauteur de la rangée (`display:flex`) pour que la colonne ne dépasse pas.

- **v0.93** : cartes d'anticorps toutes de la même hauteur (`.rrow.ab`, 166 px), quel que soit le contenu ; marqueur ·
  fluorochrome plus grand (1,12 rem, 2 lignes au plus puis « … »), Cat / Lot / fabricant sur 2 lignes au plus ; statut
  AVANT la date (`.when` en dernier) : si la place manque, c'est la date qui disparaît, jamais le statut. Vérifié à
  375 px (colonne de texte de 140 px, deux pastilles sur deux rangées).
- **v0.94** : marqueur · fluorochrome en haut à gauche, sur toute la largeur de la carte (`b.ttl`, 1er enfant du
  bouton), puis l'image et Cat/Lot/fabricant (1 ligne) + statut/date, calés en haut : 122 px au lieu de 166 (le vide en
  haut et en bas gênait). Titre sur 2 lignes : l'image rétrécit (`max-height:64px`, 51 px), la date peut disparaître.
- **v0.95** : écran de scan : le bouton Stop (`#runRow`) n'apparaît que pendant un scan (wait, scan, done, next) ;
  avant, tant que la caméra n'avait pas démarré (état « idle »), il restait affiché noir et vide sous « Scan consumed
  vials ». Carte du dernier scan du panneau : étiquette « Previous scan » (`.lastlbl`), pour ne pas la prendre pour le
  résultat du scan en cours.

- **v0.96 — boîte ouverte, disposition A** (maquettes montrées dans le chat, A choisie) : grille au centre sur toute la
  hauteur (`.bv-center` > `.bv-gwrap` : la grille est d'abord dessinée à la largeur de la colonne, puis la boîte se
  resserre sur elle) ; à gauche `.bv-left` (Boxes, nom, pièce ✎, Merge/Unmerge, Team, jauge, lasers en colonne) ; à
  droite `.bv-right` (Review, Read all again, Backup, CSV, Delete box en bas). « + » carré collé à droite de la grille
  (`.bv-add` → `addInBox(b)` : grille de cette boîte pour choisir la case). Barre + / Backup / CSV de l'inventaire
  masquée tant qu'une boîte est ouverte (`.rp-main.boxopen`). Écran ≤ 760 px : colonnes au-dessus / en dessous.
- **v0.97** : cartes d'anticorps : nom (marqueur · fluorochrome) sur une ligne avec « … » s'il est trop long, comme Cat
  et Lot ; nom complet en info-bulle (`title`).
- **v0.98 — nouveau déplacement** (choix de l'utilisateur, questions posées avant) : clic droit (ordinateur) / appui long
  (téléphone) sur une fiole → menu Open / Move (seulement). En déplacement (`moveSel` avec `orig`, `done`) : cases prises
  grisées (`opt.blocked` de `drawGrid`, `.slot.blocked`), un appui sur une case libre range la fiole tout de suite
  (`Boxes.placeAt`), une seule fiole puis on sort. Barre en bas à droite (`#movePad`, plus de flèches) : « Change box… »,
  Cancel (remet la fiole à sa place d'origine si elle a bougé), Done. « Change box… » → page à deux boîtes en mode
  déplacement (`openSwap(from, mv)`, `.swappage.moving` : From = origine fixe, To à choisir, Cancel / Done, plus d'↶ ↷).
  Bouton « ⇄ Swap box » de l'inventaire supprimé. Bouton Move de la fiche → même mode.
- **v0.99** : menu contextuel classique (`ctxMenu(at, items)` : petite liste à l'endroit du clic / du doigt, fermée par
  un clic ailleurs, Échap, un défilement ; `drawGrid` passe la position à `onHold(s, at)`) à la place de la fenêtre de
  choix. Échap pendant un déplacement = Cancel. Problème signalé (« Cancel ne marche pas, cases pas grisées, Change box
  ne fait rien ») non reproduit ici : sans doute une page neuve avec un ancien inventory.js (cache de GitHub Pages).
  Parade : scripts chargés avec la version (`inventory.js?v=0.99`…) — **à changer à chaque publication**, avec VERSION
  et CACHE.
- **v1.00** (numérotation : v1.00 après v0.99, choix de l'utilisateur) — **sessions de déplacement** : clic droit →
  Move ouvre une session (`moveSess` : `hist` des déplacements `{ id, a, b }`, `at`) ; `moveSel` = fiole prise. Après
  un rangement la session continue (clic droit → Move sur une autre fiole). « Change box… » : la fiole rangée dans la
  boîte d'arrivée, la page à deux boîtes se ferme et l'inventaire ouvre cette boîte (`mv.onPlaced`). Barre en bas à
  droite : Undo / Redo (dernier déplacement, `mvStep`), « Cancel all » (remet toutes les fioles de la session à leur place
  d'origine, `cancelAll`), Done (garde tout). Échap lâche seulement la fiole prise. Colonne de droite de la boîte :
  icônes pixel (`ICON.review`, `reread`, `backup`, `download`, `trash` ; aussi `undo`, `redo`, `swap`).
- **v1.01** :
  - Mise au point verrouillée : au premier flacon d'une série (`startRun` remet `focusLocked` à faux), état `focus`
    (« Don't move the vial »), autofocus continu 1,5 s puis figé (`focusMode: manual` à la distance trouvée, sinon
    single-shot) ; les flacons suivants gardent le réglage (`beginVial`). Sans contrôle de mise au point (Safari iOS) :
    rien. Réglage manuel « Focus » des réglages caméra toujours là.
  - iPhone : la caméra arrière par défaut « Dual / Triple » (virtuelle) changeait d'objectif toute seule (macro) →
    caméra physique principale choisie au démarrage si aucun objectif n'est mémorisé ; liste des objectifs sans les
    caméras virtuelles (`VIRTUAL_CAM`). Pas testé sur un vrai iPhone.
  - Boîte ouverte sur téléphone couché : la grille débordait sur les colonnes → tout empilé (en-tête, actions en icônes,
    grille).
- **v1.02** (suite de l'audit v1.01, points critiques) :
  - Fiche et relecture : rien n'est écrit si rien n'a changé (`saveFields`, `rvSave`) ; un champ tapé à la main est
    noté dans `rec.userSet[k]` (et `rec.userEdit`), jamais `edited` (qui vaut « Checked », `isChecked`).
  - Rescan : refusé pendant une série (`rescanBusy`), annulé en quittant le scan, au Stop et en mode Consumed
    (`cancelRescan`) ; bandeau « Rescan : le prochain scan remplace … » (`#rescanTag`). Un rescan efface `userSet` et
    `autofix` (sauf saisie manuelle).
  - Bouton marteau (`#btnForce`, états zone et scan) : `forceSave` enregistre ce qui est là (assemblage si la fiole a
    tourné, sinon la vue actuelle de la caméra, `frameCanvas`), `forced: true`, puis la suite. `finish` → `saveScan`.
  - sync.js : avant tout vidage local (déconnexion, Reload everything, changement d'équipe) `readyToWipe` envoie tout
    puis compte ce qui reste (`pendingCount`) et demande confirmation (`wipePending`). Connexion avec une autre équipe
    que `lastTeam` : copie locale vidée (avant, `prev` était toujours vide).
  - verify.js, règle de l'utilisateur : 4 critères (marqueur, catalogue, fluorochrome, fabricant), ≥ 3 concordent et pas
    de contradiction franche sur le 4e (sauf tandem lu à moitié) → confirmé ; sinon vérification manuelle avec
    `verify.cands` (≤ 5, le plus probable d'abord, cherchés par catalogue, variantes 6/8… et clone), en boutons dans la
    fiche et la relecture (`#vfCands`, `#rvCands`) : un toucher recopie les valeurs. Marqueur comparé mot entier
    (`markerMatch`, CD4 ≠ CD44, CD45.1 ≠ CD45.2). Catalogue 6 ↔ 8 appliqué seul seulement si marqueur ET fluorochrome
    concordent ; ces fioles restent à relire (`needsReview`). Jamais de correction d'un champ `userSet` ni d'une fiole
    Checked (`keepOf`). `ver: 4` : tout revérifié une fois ; `updatedAt` avancé seulement si le verdict change.
- **v1.03** : les images des listes (All scanned, Checklist, Consumed) clignotaient à chaque `renderRegister`
  (synchronisation, vérification) : nouvelles adresses à chaque fois. Vignettes gardées par fiole (`thumbs`,
  `thumbUrl`, `thumbImg` : même élément `<img>` déplacé dans la nouvelle ligne), renouvelées si l'image change,
  libérées quand la fiole disparaît (`pruneThumbs`).
- **v1.04** : filtres et ordre dans « All scanned » (`renderScans`, en tête de la grille, `.sfilter`) : puces de statut
  avec leur nombre (`SCAN_ST` : all, review = `needsReview`, manual, ok = `settled`, nobox, partial = partielle ou
  marteau), listes Fabricant et Fluorochrome (valeurs tirées des fioles, fluorochrome normalisé par `fluorOf`), Ordre
  (`SCAN_SORT` : récents, anciens, marqueur, fluorochrome, fabricant, boîte et case, péremption). Retenus sur l'appareil
  (`store` « scanFilter »). La recherche passe avant. `renderRegister` attend tant qu'une de ces listes déroulantes a
  le focus (`renderLater`), sinon la synchronisation la refermait.
- **v1.05** : fiole hors boîte, dans sa fiche : le bouton de la carte d'emplacement devient « Put in a box… »
  (`placeIt`). `Boxes.placeIn(id, done)` : liste des boîtes (par pièce, remplissage n/total, « + New box »), puis la
  grille de rangement du Box scan (`boxPlace`, case libre suivante proposée, Cancel) sur cette boîte (`pbox`, lu par
  `P()` à la place de `current` dans `occupancy`, `nextFree`, `drawPlace`, `doPlace`). La fiche se rouvre ensuite.
- **v1.06** : « open › » d'un résultat de recherche n'ouvrait pas la boîte : le champ était vidé mais pas la variable
  `regSearch`, donc `renderRegister` réaffichait la recherche. (« Read all again » d'une boîte : déjà admin seulement.)
- **v1.07 — RRID et citations** (questions posées avant) :
  - RRID : source = Antibody Registry (déjà utilisé par verify.js, c'est la base officielle des RRID). `Verify.rrid(r)` →
    « RRID:AB_… » : fiche du registre si la fiole est confirmée ; sinon, fiole cochée Checked (choix de l'utilisateur) :
    `checkOne` reprend les fiches au catalogue exact et garde le RRID s'il n'y en a qu'un, sans contradiction sur marqueur,
    fluorochrome (tandem lu à moitié toléré) ni fabricant (`verify.rrid`, `verify.man` = fait une fois ; `needs` relance les
    fioles Checked non confirmées sans `man`). Rien si les champs ont changé depuis la vérification (`sig`).
  - Fiche et relecture : RRID en gris dans la case catalogue (`.fhint.rrid`, `showRrid`, appelé par `showVerify`), comme le
    canal du fluorochrome ; sur téléphone juste sous la case (la case trop étroite cachait le catalogue). Masqué dès que
    le catalogue est changé à l'écran.
  - CSV : colonne `rrid` (existait, confirmées seulement, « AB_… ») = `Verify.rrid`, forme « RRID:AB_… ».
  - Supabase : `supabase/rrid.sql` (à lancer une fois) : colonne générée `items.rrid` calculée depuis `data.verify` (même
    règle), donc les fioles déjà scannées l'ont sans rien renvoyer ; index partiel. L'app n'écrit jamais cette colonne.
  - Onglet « Citations » (`citations.js`, `data-tab="cite"`, `Inventory.renderTab` → `Citations.render`) : listes nommées,
    datées, avec la personne qui les a créées (`store 'citations'` [{id, name, date, by, ids: [uid des fioles]}],
    synchronisées : kind 'citation' dans META). Liste ouverte : une carte par fiole (marqueur · fluorochrome, RRID en gros,
    case · boîte · pièce, clone/fabricant/Cat/Lot ; ✕ la retire ; appui = fiche), « + Antibodies » (`#citePickDlg`, cases
    à cocher, recherche, consommées comprises), renommer ✎, supprimer. Barre en bas à droite (`#citeBar`) « Generate
    citation » (`#citeGenDlg`) : une mention par anticorps (`Citations.cited` : même `Inventory.keyOf`, lots regroupés),
    format = modèle avec {marker} {fluor} {clone} {maker} {cat} {lot} {rrid} {species} {exp} ; [ … ] disparaît si un de
    ses champs est vide ; ponctuation orpheline nettoyée (`fill`). 4 formats de départ (article, court CD4-BV421 (RRID),
    liste, tableau à tabulations), séparateur ; , ou ligne ; formats perso enregistrés pour l'équipe (`citeFormats`, kind
    'citefmt') ; dernier choix gardé sur l'appareil (`citeFmt`). {species} en minuscules (« anti-mouse »). Copier :
    presse-papiers. Journal : citation-new / rename / delete / edit / copy.
  - Testé (navigateur, sans compte, fioles simulées) : liste, choix, citation dans les 4 formats, fiche ordinateur et
    téléphone, CSV, règle du RRID des fioles Checked (registre simulé : 1 fiche → RRID ; marqueur ou fabricant contredit,
    ou deux RRID → rien). Pas testé connecté (synchronisation des listes, `rrid.sql`).
- **v1.08** :
  - Choix des anticorps d'une liste de citation : menu des boîtes (`#cpBox`, à côté de Show all / Selected only : boîtes
    avec leur nombre de fioles en stock, « Not in a box ») ; une boîte choisie → ses fioles dans l'ordre des cases
    (`byPos`) et « Tick all n » (`#cpAll`).
  - Citation : modèle, aide et « Save this format… » dans une section repliée « Advanced » (`<details id="cgAdv">`,
    fermée à chaque ouverture ; ouverte si on choisit « Custom ») : le champ du modèle faisait peur.
  - Cartes d'anticorps (All scanned, recherche) : RRID sous le statut et la date (`.rrow.ab .rr`, 0,9 rem, plus grand que
    Cat / Lot), seulement s'il est connu ; cartes de 140 px (avant 122).
- **v1.09** : cartes d'anticorps de 128 px (140 laissait un vide sous le RRID) ; bouton « open › » de la colonne
  d'emplacement plus grand (0,78 rem, avant 0,6), colonne noire inchangée (74 px) ; « ouvrir › » tient aussi.
- **v1.10** : cartes d'anticorps de « All scanned » : `min-height:128px` au lieu d'une hauteur fixe (en 16:9 la ligne
  RRID et Cat / Lot étaient coupées en bas) ; RRID sur une ligne avec « … ».
- **v1.11** : RRID de la carte sorti de la colonne de texte : 3e rangée de la grille, sur toute la largeur (commence
  sous l'image), police réduite (.78rem). Il était coupé à droite.
- **v1.12** : fiches BD du registre : `productConjugate` = « Yellow dyes (eg Alexa 532); PE » → l'exemple gagnait (nom
  le plus long) et tous ces PE étaient lus Alexa Fluor 532. `regFluor` (verify.js) enlève les « (eg …) » et les familles
  « … dyes ». `canonF` (reader.js) : Phycoerythrin / R-Phycoerythrin → PE, Allophycocyanin → APC, Fluorescein → FITC,
  Peridinin chlorophyll → PerCP. `ver: 5` : tout revérifié une fois.
- **v1.13** : file de vérification (verify.js `run`) : la fiche ouverte passe en tête (`Verify.showing`), lots de 25
  enchaînés toutes les 2 s, et une fiole dont la recherche échoue attend 5 min (`failed`, message `vfErr`) au lieu de
  faire échouer tout le lot. Avant, après la revérification générale de la v1.12 (10 fioles / 20 s, une erreur arrêtait
  tout), une fiche pouvait rester sur « Checking Antibody Registry… ». `again` : relance si demandé pendant un lot.
- **v1.14** :
  - Journal : filtre par période (`#lgFrom`, `#lgTo`, « All dates ») ; sans période, les 300 dernières actions, avec une
    période jusqu'à 3000 (`fetchLogs`, pages de 1000). « Export PDF… » (`#lgPdfDlg`) : tout ou une période → PDF A4
    paysage (jsPDF 2.5.1, cdnjs, chargé à la demande ; caractères hors Latin-1 remplacés : → devient ->). Testé hors
    connexion (actions en attente) ; pas testé connecté.
  - Menu clic droit (Open / Move) plus grand. Fenêtres de choix (`choose()`) : Cancel en orange pastel, plus petit
    (`.chcancel`), partout.
  - Admin : bandeau de l'inventaire « Team view… » / « Admin view » (`store viewAs` = id d'équipe). Vue d'équipe :
    `DB.all()` et `Boxes.list()` ne rendent que cette équipe (`inView`), `isAdmin()` et `Sync.all` faux (boutons
    d'admin masqués), ce qui est créé (fiole `rec.team`, boîte `team_id`) va à cette équipe. Synchronisation et
    vérification lisent tout (`DB.allRaw()`, `Sync.realAll`). Écrire la liste des boîtes avec `store.get('boxes')`,
    jamais avec `Boxes.list()` (filtrée). Pas testé connecté.
  - Boîte ouverte : « ⇅ Reorganise box » sous les lasers → page plein écran (`#reorgPage`, `openReorg`) : un appui prend
    une fiole, un 2e la pose (case prise : échange ; même fiole : reposée), à la suite ; Undo / Redo (`reorg.hist`, pas =
    liste de déplacements, `setPos`), « Done » ou Échap pour sortir. Portrait : barre en haut ; téléphone couché :
    colonne à gauche (titre, consigne, Undo/Redo, Done en bas). Journal : move. Vérifié à 375 × 812 et 844 × 390.
  - Cases de boîte : nom sur plusieurs lignes (`<span><em>`), autant que la case en contient (3 au plus), un peu plus
    petit s'il est long.
- **v1.15** : PDF du journal : lettres grecques en toutes lettres (FcεRIα → Fc epsilon RI alpha, `ungreek`). Réorganiser :
  « Cancel all » (`#roCancel`) remet chaque fiole déplacée à sa place d'avant, puis sort. Boîte ouverte : crayon avant le
  nom, nom et pièce plus grands. Fichiers (CSV, sauvegarde, PDF) : feuille de partage seulement sur écran tactile
  (`giveFile`), sinon téléchargement (Windows ouvrait sa fenêtre « Partager »). Menu clic droit : taille d'avant, police 1 rem.
- **v1.16** : boîte ouverte sur une fiole (`Inventory.showInBox` : « open › » des cartes, bouton « ▦ Open box » de la fiche,
  `#btnOpenBox` dans la carte d'emplacement) : les autres fioles grisées 1 s puis revenues en 1 s (`.bgrid.spot`, `spotDim`),
  en plus du cadre rouge.
- **v1.17** : All scanned : titres des listes de filtre (Manufacturer, Fluorochrome, Order) plus grands (`.ssel label`, .95 rem).
- **v1.18** : lettres grecques en pixels. Ni ByteBounce ni Pixelify Sans n'en ont : α, β, γ, ε… venaient de la police du
  système. `fonts/ByteBounceGreek.ttf` (créée par `tools/greek-font.js`, opentype.js, dessin lettre par lettre sur la grille
  de ByteBounce : pixel 64 unités, minuscules 5 px, hautes 6 px, 1 px sous la ligne ; majuscules identiques au latin et
  μ copiés de ByteBounce) déclarée sous la même famille « ByteBounce » avec `unicode-range:U+0370-03FF`. Aperçu :
  `mockups/grec.html`.
- **v1.19 — réorganisation en brouillon** (`reorg.js`, remplace la page de la v1.14 qui déplaçait tout de suite ;
  questions posées avant) :
  - Rien n'est écrit avant la confirmation finale. Cadre orange en pointillés, bandeau rayé « Reorganisation mode · draft » et
    étapes 1 Ranger · 2 Déplacer les fioles · 3 Vérifier et confirmer. Brouillon gardé sur l'appareil (`localStorage reorgDraft` :
    boxes, orig, pos, hist, at, phase, plan, done ; jamais synchronisé) ; « Close (keep the draft) », bandeau « Reorganisation in
    progress … Resume » dans la liste des boîtes, bouton de la boîte « Resume the reorganisation ». Un seul brouillon à la fois.
  - En haut : « + Reorganise multiple boxes » (boîtes de la même équipe), une pastille par boîte (icône, nom, n/total, ✕ pour la
    retirer si aucune fiole n'y entre ni n'en sort). ‹ › (et flèches du clavier) de part et d'autre de la grille. Liste des
    anticorps à gauche (portrait : sous la grille) : case, marqueur · fluorochrome, « was … » en orange si déplacée ; un appui
    la prend. Un appui prend une fiole, un 2e la pose dans la boîte affichée (échange si prise). Undo / Redo, Reset, Discard.
  - « New sorting » (`roSortDlg`) : toutes les fioles des boîtes de la liste, replacées boîte après boîte, ligne par ligne ;
    critère puis 2e critère parmi marqueur, fluorochrome, laser (UV → V → B → YG → R puis numéro du canal), fabricant,
    péremption ; N cases vides entre les groupes du 1er critère (marqueur : 1re lettre ; laser : laser ; péremption : année ;
    sinon la valeur), jamais en début de boîte. Pas assez de place : refusé avec le nombre de cases. Une seule étape d'Undo.
  - Liste des mouvements (`makePlan`) : ordre où la case d'arrivée est toujours libre, en suivant la chaîne (la fiole qui va
    dans la case qu'on vient de libérer d'abord). Boucle (échanges) : une fiole de la boucle va d'abord dans une case libre dont
    personne n'a besoin (sa boîte d'abord), sinon dans une boîte de transit T1, T2… (une case suffit par boucle). Cases à
    cocher ; la grille montre l'état réel après les mouvements cochés, case de départ entourée d'encre pulsée, case d'arrivée en
    pointillés verts. Tout coché → vérification boîte par boîte → « Confirm » : écrit box / boxName / pos (journal : move pour
    chaque fiole + reorganise).
  - Changement réel pendant le brouillon (scan, déplacement, consommation) : en rangement, fiole consommée ou supprimée retirée,
    fiole ajoutée sur une case libre ajoutée ; le reste → bandeau rouge et « Start again from the boxes as they are » ;
    Suite / Confirm bloqués. Vérifié aussi juste avant d'écrire.
  - Fiche : ‹ › = fiole précédente / suivante de la même boîte (ordre des cases, en boucle ; flèches du clavier). Ordinateur :
    de part et d'autre de la fiche (fiche ramenée à 100vw − 150 px au plus) ; téléphone : dans l'en-tête.
  - Testé hors connexion (2 boîtes, 14 fioles) : déplacement entre boîtes, tri laser + marqueur avec 1 case vide (4 groupes),
    13 mouvements simulés (case toujours libre, état final = brouillon), confirmation (12 fioles écrites), boucle de 3 dans une
    boîte pleine (1 case de transit), bandeau de changement, reprise après rechargement ; 1400 × 850, 375 × 812, 844 × 390.
    Les identifiants de fioles sont des nombres : les clés du brouillon sont des textes (`String(r.id)`).

- **v1.20** (réorganisation) :
  - ‹ › : petits carrés (40 px) juste à gauche et à droite de la grille (`placeNav`, positionnés d'après la grille dessinée),
    masqués s'il n'y a qu'une boîte. Fiche (ordinateur) : flèches carrées de 46 px.
  - « New sorting » en haut de la colonne de gauche (`.ro-col`), entre les pastilles des boîtes et la liste ; en-tête de la
    liste fixe (`#roSideHead`), liste qui défile (`.ro-list`) avec une barre de défilement du style de l'app (pouce encre
    carré ; `scrollbar-color` réservé à Firefox, sinon Chrome ignore `::-webkit-scrollbar`).
  - Cases fusionnées ignorées dans le brouillon (`lay` : grille sans fusion ; « A1-B2 » → « A1 », `cell`) ; bandeau orange
    `#roMerge`. À la confirmation (message prévenu) : fusions supprimées de ces boîtes (journal box-unmerge) et chaque fiole
    restée dans une case fusionnée prend la case en haut à gauche.
  - Tri : case « Chaque groupe commence sur une nouvelle ligne (recommandé) » : après les cases vides, saut au début de la
    ligne suivante. Marqueur : pas de catégories, « nouveau groupe toutes les X fioles » (`every`, 10 par défaut). Place
    insuffisante : nombre de cases calculé en ajoutant des boîtes fictives comme la dernière. Réglages gardés (`reorgSort`).
  - Testé hors connexion : tri laser + 1 case vide + nouvelle ligne (V A1–B2, B C1–C2, YG D1–D4, R boîte suivante), boîte avec
    A1-B2 fusionnée confirmée (fusion supprimée, aucune case en double) ; 1400 × 850, 375 × 812, 844 × 390.

- **v1.21** (réorganisation, captures de l'utilisateur : boîte petite en portrait, coupée en paysage) :
  - Portrait : la page défile, la grille prend toute la largeur (hauteur du conteneur calculée d'après la largeur dans
    `drawGrid` de reorg.js) ; ‹ › de part et d'autre de la consigne, au-dessus de la grille ; boutons et bandeaux resserrés ;
    Nouveau tri et liste sous la grille. Boîte 9 × 9 à 375 px : cases de 33 px (avant ~20).
  - Paysage (hauteur ≤ 560 px) : `.reorg` en grille à deux colonnes : à gauche l'en-tête (`.ro-headw` : mode, boutons 2 × 2,
    boîtes, bandeaux) puis Nouveau tri et la liste ; à droite la grille sur toute la hauteur, consigne et Undo / Redo sur une
    ligne au-dessus. 844 × 390, 9 × 9 : grille entière visible, cases de 30 px (avant : rangée A coupée).
  - Barre de défilement : piste couleur papier, pouce collé au trait (plus de liseré bleu).

- **v1.22 — cytomètres** (fichier de l'utilisateur : export CytoMix « pics par config », 2026-12-11, 464 fluorochromes) :
  - `supabase/fluorochromes.csv` = ce fichier tel quel ; `node tools/fluorochromes-sql.js` → `supabase/fluorochromes.sql`
    (supprime et recrée la table : name, category [antibody / viability / fp / functional], primary_laser, emission_nm,
    signature, peaks jsonb, new_in_cytomix, note ; mêmes règles RLS). `peaks` = { aurora_5l, aurora_4l_uv, aurora_4l_yg,
    aurora_3l, nl_3l, nl_2l_vb, nl_2l_br, nl_1l } → { ch, nm, pct } ; ch vide = « not detected » ; pct = % du pic de l'Aurora 5L.
  - Réglages → « Cytometer » (`prefs.cyto`, propre à l'appareil, Aurora 5L par défaut ; liste `CYTOS` dans index.html, mêmes
    clés que le script). `fluoInfo(txt, k)` / `peakOf(txt, k)` rendent le canal du cytomètre choisi : case fluorochrome
    (« n.d. » si non détecté ; info-bulle : cytomètre, nm, % du pic 5L, laser principal), bande de laser des cases de boîte,
    lasers de la légende, tri par laser de la réorganisation. CSV : `aurora_5l_peak_channel` toujours, plus
    `<clé>_peak_channel` si un autre cytomètre est choisi.
  - Cache `fluoros` v: 2 ([nom, catégorie, laser principal, peaks]). Table encore à l'ancien format ou absente : le CSV du
    dépôt est lu (parseur avec guillemets, `csvParse`). Conjugués appris par la lecture : catégorie « antibody » (317 noms).
  - Testé hors connexion (table de Supabase encore ancienne → CSV) : 40 noms courants trouvés (Biotin : rien, normal) ;
    Northern Lights 2L V-B : PE → B4, APC → V11, AF647 et BUV395 → n.d.

- **v1.23** :
  - Vérification de version au réveil (`verCheck`, index.html) : app redevenue visible (et toutes les 30 min, au plus une
    fois par minute) → lit `index.html` sans cache, compare `VERSION` ; plus récente → rechargement, seulement quand rien
    n'est en cours (`quiet` : pas de scan, relecture, fenêtre ouverte, remplissage de boîte, champ en saisie ; sinon nouvel
    essai toutes les 15 s). Une fois par version et par onglet (`sessionStorage verTried`, pas de boucle).
  - Boîte ouverte : ‹ › de part et d'autre de la grille (`.bv-nav`, ordre de la liste : nom ; admin : équipe puis nom, `boxOrder`),
    en boucle, masquées s'il n'y a qu'une boîte.
  - « Ajouter un anticorps » : icône fiole + « + » (`ICON.addvial`, `btnAdd` et `.bv-add`).
  - Liste des boîtes : case « + Nouvelle boîte » en dernier (`newTile`, `newBox`) → « La remplir avec des anticorps d'autres
    boîtes » ou « Boîte vide », puis la fenêtre de création habituelle (`Boxes.openSetup({ onCreate })`).
  - Remplir (`fill.js`, `#fillPage`, `window.Fill`) : à droite la nouvelle boîte (fixe, cadre vert), à gauche une boîte de la même
    équipe (menu + ‹ ›). Appui = prendre, 2e appui = poser (échange si case prise), dans les deux sens ; Undo / Redo. Brouillon en
    mémoire seulement. « Confirm… » → fenêtre avec la grille de la nouvelle boîte : « Oui, appliquer » écrit box / boxName / pos
    (journal move + fill-box) après avoir vérifié que rien n'a bougé entre-temps (`flStale`) ; « Non » revient aux déplacements.
    Cancel : déplacements oubliés (confirmation), boîte encore vide → la garder ou la supprimer. Portrait : nouvelle boîte en
    haut, la page défile ; téléphone couché : Undo / Redo en haut à droite. Testé hors connexion (1024 × 768, 375 × 812, 844 × 390).

- **v1.24** : case « + Nouvelle boîte » à la hauteur des autres cases (`.newbox` en flex). Admin : un « + » à la fin de chaque
  équipe (`newTile(team)` → `Boxes.openSetup({ team })` : équipe pré-remplie, modifiable). Fenêtre « La nouvelle boîte est-elle
  rangée comme ceci ? » : grille calculée sur la largeur intérieure de la fenêtre (téléphone : plus de défilement horizontal).
  Remplir en portrait : Undo / Redo au-dessus des deux boîtes, collés en haut en défilant (sticky).

- **v1.25** : inventaire en portrait : les notes grises (`statNote`, `storeNote`, gardées dans `regNotes`) passent en dernier
  élément de la liste (`li.rp-notes`, remis par un MutationObserver après chaque rendu) ; en paysage, retour dans la colonne de
  gauche. Avant, elles réduisaient la zone de la liste qui défile.

- **v1.26** : téléphone (`html:not(.desk)`), admin : le bandeau « Admin · all teams » (`#workFor`) est masqué et remplacé par
  un bouton carré œil (`#viewBtn`, `ICON.eye`) à gauche de la maison, orange en vue admin, vert en vue d'équipe (info-bulle = vue
  en cours). Il ouvre `choose()` : « Admin · toutes les équipes » ou une équipe (vue en cours en noir) → `store viewAs`. Ordinateur :
  bandeau inchangé. Pas testé connecté (bouton vérifié visuellement).

- **v1.27** : fiche sur téléphone : carte d'emplacement qui ne déborde plus (boutons Open box / Move sur une 2e ligne, moitié de
  largeur chacun). Fiche ajoutée à la main sans image : « Scan » au lieu de « Rescan » (bouton téléphone `btnRescanP`), et
  textes de premier scan (`rescanFirst` : firstOn, firstTag « Scanning: … », firstDone « Label added ») au lieu de « le prochain
  scan remplace … ».

- **v1.28** : cartes d'anticorps (`scanRow`) : fabricant retiré de la ligne Cat · Lot (il y était coupé) et mis en bas à droite, en
  gris, juste avant la colonne d'emplacement (maquette A de `mockups/fabricant.html`, choix de l'utilisateur). Dernière ligne
  `.abfoot` = RRID à gauche (prioritaire) + fabricant à droite (`.mk`, « … » si trop long) ; masquée si les deux sont vides.

- **v1.29** : cartes d'anticorps : fabricant et statut inversés (demande de l'utilisateur) : fabricant en gris sous Cat · Lot, avant
  la date (`.l3 .mk`) ; pastille de statut (et « manual ») en bas à droite, sur la ligne du RRID (`.abfoot .stb`), juste avant
  la colonne d'emplacement.

- **v1.30** : cartes d'anticorps : fabricant et date en .9rem (avant .75), même hauteur de carte (128 px).
- **v1.31** : boîte ouverte sur téléphone debout (≤ 760 px) : « + » (ajouter un anticorps) au-dessus de la grille à droite,
  ‹ › en dessous ; la grille prend toute la largeur, hauteur calculée d'après la largeur (avant, elle était rétrécie par les
  flèches et le « + » de part et d'autre).
- **v1.32** : boîte ouverte : ‹ › gardent la position de défilement de la liste (téléphone : on restait sur la grille).
- **v1.33** : boîte ouverte sur téléphone debout : légende des lasers sous la grille, entre ‹ › et les boutons (Review,
  Backup, CSV, Delete) ; `legend` la déplace dans `.boxview`. Cartes d'anticorps : RRID dans la police pixel (avant :
  police à chasse fixe du système), .85rem.
- **v1.34** : fiche sur téléphone debout : titre seul sur sa ligne, puis ‹ pastille › (un titre long faisait descendre ›).
  Cartes d'anticorps : RRID en 1rem ; Lot, fabricant et date plus serrés (interligne 1,15 / 1,1, sans écart entre lignes).
- **v1.35** : le « ? » orange d'un champ incertain (`.fields label.q span::after`) s'ajoutait aussi à la case `.fwrap` (fluorochrome, catalogue) : 2e « ? » sous la case, et le canal du laser, centré sur la case agrandie, mordait sur le bord (signalé sur iPhone, relecture ; touchait aussi la fiche). Règle limitée au titre (`> span:first-child`).
- **v1.36** :
  - Cartes d'anticorps : bouton « open › » de la colonne d'emplacement en bleu pastel (`var(--bg)`) au lieu d'orange (variante A de `mockups/open.html`).
  - **Box map** (`boxmap.js`, `window.BoxMap.open(b)`) : bouton « Box map » (icône imprimante, `ICON.print`) dans la colonne de droite d'une boîte ouverte → fenêtre `#bmDlg` avec aperçu (canvas) : taille en mm (128 × 128 par défaut, 30–400), design (`laser` : bande à la couleur du laser + légende ; `classic` ; `minimal` : marqueur seul ; `detail` : + clone, Cat ; `ink` : blanc sur noir), titre (nom, pièce, date), repères A–I / 1–9, noms des cases vides, page (A4 avec traits de coupe et cadre pointillé, ou page à la taille exacte). Réglages gardés sur l'appareil (`store boxMap`). Un seul dessin (`paint(P, …)`, « peintre » canvas ou jsPDF, en mm) ; texte ajusté (taille réduite avant de couper un mot) ; lettres grecques en une lettre (TCRβ → TCRb). `loadPdf` et `latin` de sync.js exposés sur `window`. Journal : boxmap. Testé : aperçu des 5 designs, PDF A4 rendu (pdf.js) avec traits de coupe, fenêtre à 375 × 812. Pas imprimé pour de vrai.
- **v1.37** : « Box map » renommé « Box label » (« Étiquette de boîte ») : fichier `boxlabel.js`, `window.BoxLabel`, `store boxLabel` (l'ancien `boxMap` est encore lu), PDF `boxlabel_….pdf`, journal boxlabel. Couleurs pastel pour économiser l'encre (`LCOL` pastel, texte noir dessus) : bandes et légende des lasers, bandeau du titre (`HEAD`) ; le design blanc sur noir est remplacé par « cases pastel » (`cells` : case entière à la couleur pastel du laser).
- **v1.38 — pièces dans l'onglet Boxes** : une couleur pastel par pièce (`roomCol` : 10 pastels distincts, `ROOM_COL` ; couleur tirée du nom, la suivante libre en cas de collision, pièces parcourues par ordre alphabétique : ne dépend que de la liste des pièces) ; boîtes groupées par pièce sous un en-tête (`roomHead` : pastille de couleur, icône, nom, nombre de boîtes ; « pas de pièce » en dernier ; admin : par équipe puis par pièce) ; icône de chaque boîte sur fond de la couleur de sa pièce ; boîte ouverte : pièce en pastille de sa couleur. Filtre en tête de liste (`roomBar` : « Toutes les pièces » + une puce par pièce avec son nombre), gardé sur l'appareil (`store roomFilter`, null = toutes) ; ‹ › de la boîte ouverte suivent le même ordre et le même filtre (`boxOrder`). Testé hors connexion (4 pièces + sans pièce), 476 px et 1280 × 800.
- **v1.39** : icône des pièces (`ICON.room`) = épingle de carte en pixels noirs (forme de goutte avec un trou, style Google Maps, demande de l'utilisateur), partout où la pièce apparaît.
- **v1.40** : inventaire : bouton « ⋯ » (`#regMore`, `ICON.more`) à gauche de la maison → petite liste (`ctxMenu`) Backup… / Download CSV… ; les boutons de la barre (`btnBoxBackup`, `btnCsv`) sont toujours cachés et ne servent plus qu'à porter leur code (la boîte ouverte garde ses propres boutons Backup et CSV). Onglets plus grands (1,05 rem, ≤ 600 px : .78 rem) ; titre « Inventory » en 1,6 rem. **Français retiré** : bloc `I18N.fr`, drapeau `#btnLang` et ses styles supprimés, `prefs.lang` forcé à 'en', `t()` ne lit que `I18N.en`.
- **v1.41** : onglet Boxes : la case « + New box » de fin de liste (et le « + » par équipe de l'admin) est remplacée par un bouton unique « ▦+ New box » en haut, à côté de l'ajout d'anticorps (`#btnNewBox`, visible seulement dans l'onglet Boxes, hors recherche et boîte ouverte ; `Inventory.newBox`) : la case semblait créer la boîte dans la dernière pièce (maquette A de `mockups/newbox.html`). La pièce et l'équipe se choisissent dans la fenêtre de création. Boîte ouverte sur téléphone (≤ 760 px, et téléphone couché) : nom sur une ligne avec « … » (nom complet en info-bulle), pièce toujours sur la ligne suivante : la grille reste à la même hauteur d'une boîte à l'autre.
- **v1.42** : téléphone seulement : le bouton Review (`#btnReview`, désormais `desk-only`) quitte la colonne du haut ; une copie `#btnReviewP` (`phone-only`, même texte et même `askReview`) est à droite du « + » dans l'onglet All scanned (masquée sur les autres onglets et pendant une recherche). La relecture se fait surtout sur PC. PC inchangé.
- **v1.43 — approbation automatique** (maquettes `mockups/sidebar.html`, barre C choisie) :
  - Trois états : approuvée par une personne (Checked, pastille « approved » + main `ICON.hand`) ; approuvée seule (`autoOk`, « approved » + coche `ICON.check`) ; à relire (« to review », orange). `statusOf` / `paintStatus` communs aux cartes et à la fiche. `settled` = isChecked OU autoOk ; `needsReview` ne laisse plus sortir que les fioles approuvées seules (avant : toute fiole confirmée par le registre sortait de la relecture, d'où « Nothing to review » avec 115 « to check »).
  - `autoOk` : confirmée par le registre ET `verify.exact` (marqueur, fluorochrome, catalogue et clone LUS concordent tous, calculé dans `judge` avant correction ; faux pour une correction de catalogue 6/8) ; aucun de ces 4 champs incertain, rempli par le registre ni corrigé (`autofix[k]` sans `ren` ; `ren: 1` = simple changement de nom d'un champ qui concordait, noté depuis v1.43, les anciennes corrections comptent comme corrections) ; lot pas incertain ; pas de `rec.forceReview`. `verify.ver` 6 : tout revérifié une fois (pour `exact`, `m`).
  - Réglage « Auto-approve the vials I scan… » (`prefs.autoApprove`, propre à l'appareil, coché par défaut) : décoché → chaque nouveau scan porte `forceReview: true` et va en relecture, quoi qu'il arrive.
  - Points des boîtes : vert = approuvée, orange = à relire ou vérification manuelle. Filtre « Approved ».
  - Colonne de gauche (PC) : « INVENTORY » en grand sur sa ligne avec un trait, puis cloche (`#regBell`, ouvre les rappels, point rouge comme la cloche de l'accueil) · ⋯ · maison ; bandeau admin ; comptes en barre (par la personne · seule · à relire, `.sbar`, légende `.sleg` ; sur téléphone légende sur une ligne) ; Review ; recherche ; notes.
- **v1.44** : fiole confirmée par le registre mais « to review » : encadré orange sous la ligne du registre (`.vwhy`, créé par `showVerify` après `#verifyNote` et `#rvVerify`) « To review: Antibody Registry confirms this antibody, but check: » + une ligne par point (`reviewWhy(r)`, index.html) : relecture forcée par le réglage, champ non lu, corrigé par le registre (valeur lue → nouvelle), rempli par le registre, différent du registre (valeur de l'étiquette et du registre, `verify.m` / `verify.ref`), pas comparable, lu avec doute (dont le lot), vérifiée avant la comparaison champ par champ. Les champs en cause sont entourés d'orange (`.why`) dans la fiche et la relecture.
- **v1.45** : rescan en double (signalé : fiole sans emplacement, même anticorps qu'une fiole rangée). Deux chemins créaient une 2e fiole : Stop pendant un rescan sans tour reconnu (`savePartial` ajoutait une fiole « incomplete » au lieu de remplacer ; le rescan restait en attente et remplaçait ensuite l'originale) → maintenant rien n'est ajouté, message « Full turn not recognised… the rescan is still waiting » ; rescan annulé en silence (Stop avant détection, sortie de l'écran de scan) → toast « Rescan cancelled: the next scan will be a new vial » (`cancelRescan`). Barre de défilement de l'app (pouce encre carré, piste papier, trait) sur tout ce qui défile (`::-webkit-scrollbar` global ; Firefox : `scrollbar-color`), plus seulement la liste de la réorganisation.

- **v1.46 — pièces** : plus de pièce créée en la tapant dans un champ (elle s'enregistrait sans le dire). Onglet Boxes : « + » carré au bout de la barre des pièces (`.rfadd`) → fenêtre « New room » (`Boxes.newRoom`, `ask`) ; une pièce qui existe déjà (casse ignorée) est reprise, toast « Room added: X », journal room-add ; la nouvelle pièce est sélectionnée dans le filtre. Pièces sans boîte : puce à 0 (`roomFilter` les accepte) et message « No box in this room yet ». Création de boîte et crayon d'une boîte : bouton de pièce (`.roompick`, `Boxes.bindRoomBtn`, champ caché `#bsRoom` / `.bv-roomin`) → menu `ctxMenu` (`pickRoom` : pièces, « No room », « + New room… »), élément en cours en gras (`it.on`). `ctxMenu` : 70vh au plus, défile sans se fermer.

- **v1.47** : boutons cloche / ⋯ / maison en haut de l'inventaire carrés (46 px sur ordinateur, 36 px sur téléphone, `.rp-title .btn.iconbtn` : `html.desk .btn.iconbtn` leur donnait 52 px de large).

- **v1.48 — gestion des pièces (admin)** : Réglages → « Rooms » (`#accRooms`, visible comme « Teams » pour l'équipe Admin) → page `#roomsPage` (`openRooms`, inventory.js) : par équipe (admin ; l'équipe Admin seulement si des pièces y ont été rangées par erreur), chaque pièce avec sa couleur et son nombre de boîtes, Rename / Delete, « + New room… ». Renommer (`moveRoom`) change la pièce de chaque boîte de l'équipe ; vers une pièce existante : confirmation, les deux sont réunies. Supprimer : boîtes en « no room » (les fioles suivent leur boîte : pas de pièce à elles). Journal : room-add / room-rename / room-delete. Une pièce créée par l'admin porte maintenant `team_id` (`keepRoom(room, tid)` : équipe choisie dans la création de boîte, équipe de la boîte au crayon) ; avant elle partait dans l'équipe Admin. Testé hors connexion (sans équipes) ; pas testé connecté.

- **v1.49 — pièces communes à toutes les équipes** (demande de l'utilisateur) : table Supabase `rooms` (name clé, deleted, updated_at, updated_by ; lecture / ajout / modification pour tout compte connecté), créée par `supabase/rooms.sql` (à lancer une fois ; reprend les pièces des items 'room' et des boîtes). sync.js : `rooms` retiré de META ; `store.set('rooms')` note ajouts / retraits dans `roomQ` (`noteRooms`) ; `pushRooms` (une fois par appareil `roomsSeeded` : pièces locales et des boîtes ajoutées sans rien écraser) puis `pullRooms` (depuis `roomsTs` ; un changement local en attente l'emporte). Table absente : `roomsOff`, pièces gardées sur l'appareil. Page Rooms (admin) : liste unique (plus de groupes par équipe ni de + par équipe), « + New room… » en haut, chaque pièce avec ses boîtes (équipe en gris pour l'admin), « Move to… » par boîte (`Boxes.pickRoom` → `Boxes.setRoom`), groupe « No room » en dernier. Une pièce quittée par sa dernière boîte reste dans la liste (`setRoom` → `keepRoom(ancienne)`). Testé hors connexion ; pas testé avec la table réelle.

- **v1.50** : export CSV : plus de colonne `aurora_5l_peak_channel` d'office. Avant chaque export, fenêtre `#cyDlg` (`askCyto`) : menu des 8 cytomètres + « All cytometers (one column each) », cytomètre des Réglages présélectionné (Aurora 5L par défaut, y compris pour un nouveau compte : `prefs.cyto` absent) → une colonne `<clé>_peak_channel` (ou 8). Cancel = pas d'export. Testé : 5L → YG1 pour PE, NL 2L V-B → B4, tous → 8 colonnes.

- **v1.51** : export CSV en deux fenêtres : 1/2 « what to export » (Everything / session / Choose boxes… ; le bouton des boîtes cochées devient « Next (n box(es)) › », clé `pkNext`), puis 2/2 « laser channel » (`#cyDlg` : cytomètre, Export CSV, « ‹ Back » revient à l'étape 1 : `exportCsv(recs, tag, back)`).

- **v1.52** : titre INVENTORY de l'inventaire = image en pixels (`paintTitle`, `#rtWord`, maquette `mockups/inventory.html`, variante I serrée choisie) : fiole au bouchon orange et liquide bleu à la place du I, épaules à la hauteur des lettres, bouchon qui dépasse de 2 pixels comme le point d'un i ; « NVENTORY » recopié pixel par pixel de ByteBounce, 1 colonne entre les lettres (2 dans la police). Image et non texte : la police et une icône étaient arrondies chacune de leur côté et la fiole se décalait selon la fenêtre. Pixel du dessin = nombre entier de pixels d'écran (3 ordinateur, 2 téléphone, `devicePixelRatio` compris), redessiné par `applyDevice` et au redimensionnement. À côté : « © AbScanner vX » (`#rtVer`, VERSION), en bas à droite du trait sur ordinateur.

- **v1.53 — tutoriel** : bouton « Tutorial » sur l'accueil (`#btnTuto`, à côté de Settings) → page `#tutoPage` (`.regpage.tutopage`) : 8 cartes numérotées avec icône pixel (`TUTO_ICONS`), textes `tu1t`/`tu1b`… dans I18N.en (mots clés en <b>, HTML écrit par nous) : support, cadre, Batch / Box scan, tourner la fiole, fiole suivante, lecture automatique + approbation, Review, inventaire. « Start scan » en bas de la colonne lance un scan. Portrait : une colonne, la page défile.

- **v1.54** : tutoriel enrichi : colonne de gauche = but de l'app (`tutoIntro`), encadré « téléphone pour scanner, ordinateur pour relire et gérer le stock » (`tutoDevices`), Start scan puis Inventory de même largeur (`#tuInv`) ; 11 étapes (`TUTO` = [icône, image]) dont caméra arrière face au slot, organiser les boîtes, Reorganise, Box label. Captures dans `tuto/` (frame.jpg, scan.jpg, flat.png = étiquette de la vidéo de test, review.png, inventory.png, box.png, label.png), faites avec des données de test effacées ensuite ; à refaire si l'interface change beaucoup. Téléphone : bouton scan dans l'en-tête de l'inventaire (`#regScan`, `ICON.scan`, phone-only) ; espaces resserrés entre le compte des scans, la recherche et les onglets (`.rp-actions` masquée sur téléphone, elle ne contenait que Review, ordinateur seulement).

- **v1.55** : accueil : Inventory en premier, sur toute la largeur de Start scan (`.nav #btnRegister`). Téléphone : bouton scan (`#regScan`) déplacé de l'en-tête de l'inventaire vers la barre d'outils, à droite de New box (`.rp-tools`). Tutoriel façon wiki : à gauche Start scan / Inventory, bascule des captures « Computer / Phone » (`store tutoShot`, défaut : ordinateur sur ordinateur, téléphone sinon) et sommaire (`#tuToc`, masqué en portrait) ; au centre l'article (`.tuart` > `.tuin`, 860 px) : intro centrée, puis les 11 étapes en liste (`drawTuto`, `TUTO` = [icône, capture PC, capture téléphone]). Captures nettes faites par `tools/tuto-shots.js` (Edge sans fenêtre piloté par le protocole DevTools, profil jetable dans le dossier temporaire, données de test ; `node tools/tuto-shots.js [all|pc|phone|scan]`, serveur local lancé) → `tuto/pc_*.jpg` (1280 × 800) et `tuto/ph_*.jpg` (390 × 844 ×2, scan en 844 × 390) ; à relancer si l'interface change.

- **v1.56** : tutoriel : plus de bascule PC / téléphone (captures d'ordinateur seulement ; `tuto/ph_*` supprimées), texte et sommaire plus grands. Étape 1 : schéma de pose `tuto/holder.svg` (vue de côté et de dessus d'après le STL du support : téléphone debout en paysage dans la pince, écran vers soi, objectifs du côté du bras, vers le slot ; inséré par fetch pour prendre la police). Étapes 2 et 4 : photo réelle de la fiole dans le slot (`tuto/slot.jpg`, photo de l'utilisateur recadrée) avec surimpression SVG (`TUTO_OVER` : cadre pointillé et coins ; flèches de rotation). `tuto/pc_inventory.jpg` = capture de l'inventaire réel de l'utilisateur (n'est plus refaite par `tools/tuto-shots.js`, qui ne fait plus que pc_box, pc_review, pc_label).

- **v1.57** : tutoriel : 12 étapes (12 = Reminders, capture `tuto/pc_reminders.jpg`) ; étape 10 : page à deux boîtes (`tuto/pc_fill.jpg`, remplissage d'une New box depuis Box 1) ; `pc_box.jpg` refaite en 1920 × 960 (la grille se règle sur la largeur de la colonne du milieu : en 1280 elle paraissait toute petite). `tools/tuto-shots.js` crée aussi une boîte vide, des rappels et fait ces captures. Maquettes du schéma 3D au trait : `mockups/schema3d.html` (vues tirées du STL du support, lignes cachées retirées par z-buffer ; B = depuis la fiole, variantes pixel art B2–B4).

- **v1.58** : tutoriel : noms de boutons en gras (plus d'encadré), suivis de l'icône de l'app en petit entre parenthèses (`tuIcons` : `{more}`, `{box+plus}` = icônes `ICON`, `{=⇅}` = caractère tel quel). Maquettes `mockups/schema3d.html` : variantes pixel art « propres » C1–C4 (isométrie 2:1, rendu au pixel par z-buffer, escaliers réguliers ; trait seul, aplats, contour épais, orange).

- **v1.59** : tutoriel, étape 1 : schéma pixel art C4 (isométrie 2:1 tirée du STL, aplats, contour épais, ligne de visée orange, bouchon lavande) à la place du schéma 2D ; `tuto/holder.svg` est produit par le script de maquette (mêmes réglages que C4 de `mockups/schema3d.html` : bord doublé fusionné, repères au pixel partant du coin du texte). Cadre du schéma 540 px au plus.

- **v1.60** : tutoriel, étape 1 : deux schémas côte à côte (`svg:a|b` dans `TUTO`, `.tudraws`) : bonne pose avec une coche verte (`tuto/holder.svg`) et téléphone tourné de 180° dans son plan (écran toujours vers soi, objectifs à l'autre bout, ils ratent la fiole), avec une croix rouge (`tuto/holder_wrong.svg`, même script avec WRONG=1 ; v1.61, en v1.60 le téléphone était montré de dos par erreur).

- **v1.62** : tutoriel : étape 13 « Citations » (capture `tuto/pc_citegen.jpg` : liste de 6 anticorps avec RRID et fenêtre Generate citation ; faite par `tools/tuto-shots.js`). Cadre de scan : conseil « Make it tall » (du bas du bouchon au bas du slot, sinon une grande étiquette peut être coupée) dans l'étape 2 et dans le message de l'état zone de l'écran de scan ; cadre de l'exemple (photo du slot) agrandi en hauteur.

- **v1.63** : titre « AbScanner » de la page tuto en 3 rem (2,2 rem en portrait) ; noms d'équipe de l'onglet Boxes (admin, `.teamhead`) en 1,5 rem.

- **v1.64 — couleurs de boîte, panels** :
  - Couleur de boîte : crayon d'une boîte ouverte → « Box colour » (12 pastels `BOX_COL`, inventory.js, ou aucune) → `Boxes.setColor`
    (`b.color`, synchronisée avec la boîte ; journal boxcolor). Ligne de la boîte dans la liste sur fond de sa couleur (`.rrow.boxcol`,
    `--bc`) ; nom de la boîte ouverte sur sa couleur (`.bcol`).
  - Boîte ouverte : nom en 2 rem sur ordinateur (1,5 rem téléphone), crayon à côté, pièce sur la ligne en dessous (grille).
  - Onglet « Citations » renommé **Panels** (« + New panel », textes « panel ») ; le code garde citations.js / `store 'citations'`.
  - Versions d'un panel (`c.versions` [{n, date, by, ids, name}], synchronisées avec le panel) : « Save version » (note facultative),
    menu Versions dans l'en-tête ; rétablir une version garde d'abord l'état en cours comme version (« saved before restoring »).
    Journal panel-version / panel-restore.
  - **Position finder** (`finder`, barre du bas du panel) : format Carré 148 mm (défaut, pour un carnet), A5 ou A4 (`store finderFmt`) →
    PDF jsPDF, une page par boîte contenant des fioles du panel : nom du panel, boîte · pièce, grille (autres fioles en noir, cases vides
    en blanc, fioles du panel en pastel du laser avec le marqueur), liste case → marqueur fluorochrome ; fioles hors boîte en note sur la 1re page.
  - **Check spectrum (Cytomix)** (`cytomix`, logo en pixels `CMIC`) : Excel au format du modèle de Cytomix (Marker, Fluorochrome, Laser,
    Channel du cytomètre des Réglages, Clone, Supplier, Cat # ; une ligne par anticorps, `cited`), « <panel> panel.xlsx », écrit par JSZip
    (`xlsxBlob`, cellules texte, sans entrées de dossier ; `window.loadZip` exposé par sync.js), puis https://app.getatlascope.com/cytomix/
    dans un nouvel onglet (ouvert avant l'attente : bloqueur de fenêtres). Import automatique : à faire côté Atlascope (pas encore).
  - Testé hors connexion : 2 boîtes partagées 9 × 9, panel de 6 fioles → PDF carré de 2 pages ; xlsx ouvert dans Excel ; versions ;
    couleur de boîte. Pas testé connecté.

- **v1.65 — fichier .cytomix** : le bouton Cytomix demande le format (`store cmxFmt`) : **.cytomix** (défaut) = fichier de sauvegarde de
  Cytomix (JSON `cmx_version` 2 : `save_name`, `instrument` = cytomètre des Réglages, mêmes clés qu'AbScanner, `rows` [{marker, fluoro}],
  le reste = valeurs d'une sauvegarde vide ; `cmxFile`) ou Excel. Fluorochrome sous son nom Cytomix (`fluoInfo(…).name` = nom de la table
  des fluorochromes, qui vient de Cytomix : Alexa Fluor 647 → AF647, PE/Cyanine7 → PE-Cy7). Cytomix est ouvert avec le panel dans l'adresse :
  `#cmx=<base64url du JSON réduit {cmx_version, save_name, instrument, rows}>` (UTF-8). Cytomix ne le lit pas encore (à faire côté
  Atlascope, demandé à l'utilisateur) ; le # survit à la redirection vers la connexion (auth.getatlascope.com).

- **v1.66** : panel : nom modifiable à tout moment (bouton « Rename » avec crayon, `.ctren`). Liste des anticorps changée (`setIds` :
  « + Antibodies » ou ✕) → question « New version vN… » (puis nom facultatif) ou « No, just update vN-1 » ; une seule question par
  visite du panel (`verAsked`, remis à zéro quand on ouvre un autre panel ou la liste), pas de question au premier remplissage d'un
  panel vide ; annuler = rien ne change. Version en cours : `c.verName`, numéro `curN` ; menu « Current: vN · nom ». Bouton
  « Save version » retiré. Rétablir une version : la version en cours est gardée avec son nom. `ICON.pen` redessiné (crayon plein,
  gomme séparée), partout où il sert.

- **v1.67 — panel : modification en brouillon** (remplace la question à chaque changement de la v1.66) : bouton « Edit » (crayon)
  → `draft` {id, name, ids} : cadre en pointillés, étiquette « Editing », champ du nom, « + Antibodies » (le choix écrit dans le
  brouillon), ✕ sur les cartes (seulement en modification), Cancel (confirmation si changé) / Confirm (`confirmEdit`). Confirm : nom
  seul changé → renommé sans question ; liste changée (et pas vide avant) → « New version vN… » (nom facultatif) ou « No, update vN-1 ».
  Nouveau panel : ouvert en modification. « Versions » → **Displayed version** : choisir une ancienne version l'affiche (`shownN`,
  bandeau jaune « You are looking at vN… » + « Make it the current version ») sans rien changer ; les boutons du bas (citation,
  Position finder, Cytomix) prennent la version affichée (`idsShown`).

- **v1.68** : onglet Panels : espace entre la barre des onglets et les boutons du haut (`.cthead` margin-top .8rem).

- **v1.69** : panels : équipe affichée (« Team: X », `.ctteam`, `teamName` d'après `Sync.tidOf` et `Sync.teams`) dans la liste et sur la page du panel, pour tout le monde (rien hors connexion). Les panels sont propres à l'équipe (kind 'citation' dans META), comme les boîtes. Admin : « Change team… » (`changeTeam` → `Sync.movePanel` : ligne écrite dans la nouvelle équipe, supprimée dans l'ancienne ; les fioles ne bougent pas ; journal panel-team). Testé avec des équipes simulées ; pas testé connecté.

- **v1.70** : fenêtre Cytomix : le bouton du fichier .cytomix s'appelle simplement « Open in Cytomix » (`cmFile`).

- **v1.71** : couleurs des boîtes : 12 pastels distincts (`BOX_COL` : rose, pêche, beurre, citron vert, menthe, eau, pervenche, lavande, orchidée, sable, sauge, ardoise ; pas de bleu proche du fond) ; le choix ne propose que les couleurs qu'aucune autre boîte de l'équipe n'a déjà (toutes si elles sont toutes prises ; la couleur actuelle de la boîte reste proposée).

- **v1.72** : liste des boîtes : une boîte colorée a aussi son icône dans sa couleur, un ton plus foncé que le fond de la ligne (`shade(color, .86)`, `--bd`) au lieu de la couleur de sa pièce. Sans couleur choisie : icône à la couleur de la pièce, comme avant.

- **v1.73 — rappels par boîte, rappels d'un panel** : un rappel peut ignorer des boîtes (`rs[k].ignore` = id de boîtes, '-' = fioles
  sans boîte ; nouvelle boîte = comptée) : fenêtre `#remDlg` (`remDialog`, inventory.js : seuil − / +, boîtes par pièce cochées =
  comptées, nombre de fioles de l'anticorps dans chacune), depuis « Reminder… » de la fiche et « Boxes… » de la page Rappels.
  `alertsFrom(recs)` : stock = fioles hors boîtes ignorées ; `elsewhere` = fioles des boîtes ignorées, citées dans l'alerte
  (« No CD3 · BUV395 left · also 2 in Box 1 · 3.10 Cold room (not counted) ») et dans la page Rappels. Panel : bouton « Reminders
  for all » (`Inventory.setReminders` : un rappel par anticorps, `keyOf`, mêmes seuil et boîtes, remplace les rappels existants ;
  journal panel-reminders) ; cloche sur la carte du panel et sur le bouton (`Inventory.bellOf`) : contour vide = un anticorps
  sans rappel, verte = tous suivis, rouge + point = au moins un au seuil. Testé hors connexion.

- **v1.74** : cartes d'anticorps (All scanned, recherche, panel) : pastille « fiole + seuil » en haut à droite si l'anticorps a un
  rappel (`Inventory.remTag`, index `remIdx` refait par `remIndex(recs)` à chaque `renderRegister` et par `refreshBell`), rouge
  quand le seuil est atteint ; elle remplace la petite fiole de la carte. Liste des boîtes : cloche rouge à point (`.boxbell`) sur
  une boîte comptée qui contient un anticorps au seuil (`lowBoxes`). Fiche : bouton « Reminder » (plus de « … ») avec une coche
  si un rappel existe (`paintRemBtn`). Fenêtre du rappel : champ du seuil réduit (5 rem). Panel : « Remove reminders »
  (`Inventory.clearReminders`, confirmation ; journal panel-reminders-off), visible si un anticorps du panel a un rappel.
  Colonne de gauche (ordinateur, paysage) : statistiques `#regStats` (`renderStats`) : fioles en stock, anticorps, boîtes,
  panels, consommées, au seuil ; scannées / consommées sur 6 mois ; stock par laser (cytomètre des Réglages) ; 5 premiers
  fabricants ; péremption (dépassée, < 3 mois, plus tard, inconnue) ; place dans les boîtes. Masquées en portrait.

- **v1.75** : statistiques de la colonne refaites (maquette `mockups/stats.html`, choix de l'utilisateur : les graphiques de la v1.74
  encombraient) : 4 jauges en arc de 240° sans cadre, en carré (`statGauge`, `renderStats`) : péremption (rouge périmées, vert
  valides, gris sans date lue ; chiffre = % valides parmi les dates lues), consommées cette année (part de stock + consommées),
  rappels au-dessus du seuil (« 6 / 8 », « n to reorder » en rouge), anticorps différents déjà scannés (arc = part encore en stock).
  Dessous : fournisseur favori et laser favori (nom générique Ultraviolet / Violet / Blue / Yellow-green / Red, d'après le canal du
  pic du cytomètre choisi), en % du stock. Détail au survol. Type « else » et scans partiels exclus. Ordinateur en paysage seulement.

- **v1.76** : vue d'équipe (admin) : bandeau « Team view: KH » sur une ligne (« (as a member sees it) » seulement en info-bulle du
  bouton œil, `viewAsTip`) ; colonne de gauche de l'inventaire sans barre de défilement visible (`.regpage > .rp-side`), elle
  défile encore si elle déborde. Le bandeau sur deux lignes faisait déborder la colonne avec les statistiques.

- **v1.77** : statistiques de la colonne de gauche (v1.74–v1.75 : jauges, fournisseur et laser favoris) retirées à la demande de
  l'utilisateur (pas de plus-value) : `#regStats`, `statGauge`, `renderStats` et leurs styles supprimés. Maquette `mockups/stats.html` gardée.

## Inventaire (inventory.js, v0.25)

- Un anticorps = son n° de catalogue (à défaut marqueur + fluorochrome + fabricant) : `keyOf`. Stock = scans non
  consommés (`status !== 'consumed'`), non partiels.
- Registre en onglets : Scans (stock), Boxes (liste des boîtes → grille → case occupée : Ouvrir / Marquer consommé),
  Consumed (date, ancienne place `prevBox` `prevPos`, CAT, LOT…, « Remettre en stock » dans la fiche).
- Mode Consumed (3e bouton du scan) : la fiole scannée n'entre pas au stock ; l'étiquette est lue, puis toutes les
  fioles en stock de même clé sont proposées (même lot d'abord, puis rangées, puis plus anciennes) ; recherche à la
  main si besoin. La case redevient libre.
- **Supprimer une boîte (v0.36)** : onglet Boîtes du registre, boîte ouverte → « Supprimer la boîte », pour tout membre de
  l'équipe ; si elle contient des anticorps : les garder (sans emplacement), les marquer consommés (ancienne place
  gardée) ou les supprimer. Noté au journal (`box-delete`).
- **Saisies (v0.36)** : `ask()` (index.html) remplace `prompt()` du système (rappel : champ numérique avec − / + ;
  renommage et mot de passe d'équipe). Réponse rendue par les boutons, pas par l'événement « close ».
- Rappels (`store 'reminders'` par clé : seuil, libellé) posés depuis la fiche ; page Rappels (cloche de l'accueil) ;
  « ! » et bandeau tant qu'un anticorps est à son seuil ou en dessous.
- Chaque fiole a un `uid` et un `updatedAt` (DB.add/put) pour la future synchronisation Supabase.
- CSV : + status, consumed_date, previous_location. Sauvegarde : + reminders.
- Testé : vidéo socle v2 (3 fioles consommées par scan, depuis la grille et la fiche), rappel et cloche.
- Base partagée : voir « Base partagée (sync.js) ».

## Base partagée (sync.js, supabase/setup.sql, v0.26)

- Projet Supabase https://mzvtqxodajmwakkjngzb.supabase.co ; clé publique (publishable) dans sync.js, publiée avec
  l'accord explicite de l'utilisateur : faite pour être publique, l'accès est réglé par RLS. Jamais de clé service_role
  ni de mot de passe dans le dépôt.
- Choix de l'utilisateur : un compte par équipe (pas par personne), connexion = équipe choisie dans un menu + mot de
  passe commun de l'équipe ; une équipe « Admin » (is_admin) gère les équipes depuis l'app. Comptes Supabase Auth à
  adresse technique (`abscanner-<nom-de-l-équipe>-xxxx@malaghan.org.nz`, nom aussi en « Display name » ; Supabase refuse
  `@example.com`, « email address invalid » ; correspondance exacte : `select name, login_email from public.teams`) : « Confirm email » doit être désactivé, et
  l'inscription autorisée (l'admin crée les comptes d'équipe avec `signUp` d'un client sans session). Mot de passe :
  6 caractères minimum (Supabase).
- Tables : `teams` (lisible par tous pour le menu), `team_accounts` (compte → équipe), `items` (team_id, kind :
  vial / box / preset / reminder, id, data jsonb, deleted, updated_at) ; stockage `labels/<team_id>/<uid>.png`.
  RLS : son équipe seulement (`my_team()`), l'admin voit tout (`is_admin()`).
- Synchronisation : copie locale complète (IndexedDB + localStorage) ; envoi des fioles modifiées
  (`updatedAt > syncedAt`), des boîtes/formats/rappels modifiés (`metaTs`, en interceptant `store.set`) et des
  suppressions (`pendingDel`) ; réception de ce qui a changé depuis `pullTs` ; la plus récente gagne ; images
  envoyées puis téléchargées à la demande (`needImg`). Toutes les 30 s, au retour du réseau, 3 s après une modification.
  `DB.addRaw/putRaw/delRaw` écrivent sans toucher à `updatedAt`.
- **Orientation (v0.34)** : seul l'écran de scan impose le paysage (`body.scanning` : écran « tournez le téléphone » en
  portrait, verrouillage paysage en plein écran). Accueil, registre, fiche, réglages, rappels, journal, équipes,
  relecture et connexion s'adaptent au portrait (règles `@media (orientation:portrait)`).
- **Portrait (v0.29)** : manifeste en `"orientation": "any"` (avec `landscape`, l'app installée ne pouvait jamais
  passer en portrait) ; le paysage est demandé par l'écran « tournez le téléphone » et verrouillé pendant le scan ;
  connexion et relecture utilisables en portrait (`body.loggingin`, `body.reviewing`). Version affichée sur la connexion.
- **ID de la personne (v0.27)** : champ « Votre ID » + « @malaghan.org.nz » fixe à la connexion (obligatoire, gardé sur le
  téléphone, `userId`). Déclaré, pas vérifié (le mot de passe est celui de l'équipe). Signe les fioles (`addedBy`,
  `updatedBy`, colonne `items.updated_by`) ; CSV : added_by, last_modified_by.
- **Journal (v0.27)** : table `logs` (team_id, at, who, action, target, details) en ajout seul (pas de modification ni
  d'effacement). `Sync.log` met en file (`logQueue`), envoyée à la synchronisation. Actions : scan, rescan, add-manual,
  edit (détails : valeurs avant → après), check, delete, place, unplace, consume, restore, reminder, reminder-delete,
  sign-in, team-add/rename/password/delete. Page « Journal d'activité » dans les Paramètres (300 dernières, filtre).
  La fermeture de la fiche (`closeFiche`) enregistre et note les modifications ; l'événement « close » du dialogue
  n'arrive pas quand l'onglet est en arrière-plan, il ne sert qu'en secours.
- **Compte Admin réel (décembre 2026)** : créé dans Supabase avec l'adresse `lhenry@malaghan.org.nz` (et non
  `admin@example.com`) ; `teams.login_email` de l'équipe Admin a été changé pour elle. La connexion échouait (« identifiants
  invalides ») tant que l'adresse ne correspondait pas. Mot de passe remis par `extensions.crypt(…, gen_salt('bf'))`.
  Relancer setup.sql ne touche pas à ce compte.
- Création d'équipe : si « Confirm email » est resté activé, `signUp` tente d'envoyer un e-mail et Supabase répond
  « email rate limit exceeded » (2 e-mails/heure avec l'envoi intégré). Le désactiver, et supprimer les comptes
  `abscanner-team-…` restés en attente.
- **Bug corrigé (v0.33)** : après l'envoi, la synchronisation réécrivait sa copie de la fiole prise avant l'envoi ; la
  lecture de l'étiquette, finie entre-temps, était effacée (« Not read yet »). Toute écriture de synchronisation passe
  maintenant par `touch(id, fn)`, qui relit la fiole et ne change que les champs de synchronisation.
- **Images (v0.38)** : supprimer une fiole efface aussi son image du stockage (`pushDeletes`) ; les fioles consommées
  gardent la leur (choix de l'utilisateur : consultables, ~400 Ko par image, 1 Go gratuit). `cleanOrphans()` efface une
  fois par équipe (`imgClean`) les images des fioles marquées supprimées avant la v0.38 — jamais une image sans fiche
  (elle peut être en cours d'envoi). Pas de détection de doublons : plusieurs fioles identiques sont normales.
- Changer le mot de passe d'une équipe = nouveau compte relié à la même équipe (pas de clé de service côté app).
- Se déconnecter efface la copie locale (après une dernière synchronisation) ; se connecter à une autre équipe aussi.
  « Utiliser sans compte » garde l'ancien fonctionnement ; à la connexion, le stock local est envoyé à l'équipe.
- Pas testé connecté par Claude (pas de connexion avec les mots de passe de production) ; vérifié : la clé et l'URL
  répondent, écran de connexion, mode sans compte. Tests connectés faits par l'utilisateur.

## Boîte de décembre 2026 (48 fioles, v0.39)

- Boîte « difficile » de l'utilisateur : vieilles étiquettes eBioscience / Caltag / R&D / BD, tétramères (pas des
  anticorps), Annexin V. Le lecteur rejoué sur les 48 images enregistrées redonne exactement le CSV de l'app : on
  peut tester toute correction de lecture hors téléphone (images dans un dossier servi, `LabelReader.readLabel`).
  Attention : le navigateur intégré gèle Tesseract quand son panneau est caché.
- Corrections : code Thermo « cat lot AAAA-MM » (3 morceaux, fait foi) ; GS1 (91) = catalogue Thermo ; catalogue
  Thermo `12-4771-82` accepté depuis un code ; « [REF]lRM3030 » ; marqueur sans espèce (« Mouse Anti-GATA3 »),
  « Anti-Mo », style R&D (« anti-hHB-EGF ») ; R&D reconnu à « Minneapolis ». En secours seulement (champ manquant) :
  relecture de l'image recoupée là où il y a le moins de texte (`rollSeam`), puis lecture tournée de 90° si presque
  rien n'est lu (Invitrogen récent, texte vertical). Recouper systématiquement gagnait des champs mais en perdait.
- Vérification : fabricants regroupés (Invitrogen / eBioscience / Thermo / Caltag / Life Technologies…, BD /
  Pharmingen, R&D / Bio-Techne) ; marqueurs comparés après grec→latin et l/1/I, 0/O ; fluorochrome sans casse ;
  variantes de catalogue 3↔5 et catalogues R&D (IC259A).
- **Type (v0.40)** : champ « Type » dans la fiche, `rec.type` = 'antibody' (défaut) ou 'else' (anticorps fait maison,
  tétramère, autre réactif). Choix de l'utilisateur : on ne scanne pas ces fioles, on les ajoute à la main (« + Add »)
  et on met Type = Else. Pas vérifiées (verify.js les ignore, statut masqué) ; CSV : colonne type, verification
  « not applicable ».
- Excel : ouvrir le CSV directement dans Excel transforme MAR-1 en date (46082) et les péremptions en nombres.

## Contrôle de cohérence (verify.js, supabase/abcheck.sql, v0.37)

- Demande de l'utilisateur : catalogue confirmé par une base d'anticorps → statut « confirmed » ; sinon « manual check
  required ». **Jamais pendant le scan** : tout se fait en arrière-plan, une fiole à la fois (toutes les 20 s, 1,5 s après
  une lecture ou une modification, au retour du réseau), 10 fioles par tour au plus.
- Source : Antibody Registry (RRID), `https://www.antibodyregistry.org/api/fts-antibodies?q=<cat>`. Le navigateur ne
  peut pas l'interroger (CORS) : fonction SQL `public.ab_lookup(p_query)` (extension `http`, security definer, connecté
  seulement), réponse réduite à {vendor, cat, name, target, conj, clone, rrid} et gardée 30 jours dans `ab_cache`.
  Il faut donc être connecté à une équipe et avoir lancé `supabase/abcheck.sql`. Si la fonction manque, la
  vérification s'arrête jusqu'au prochain démarrage (`broken`).
- `judge()` : fiches dont un jeton du catalogue égale celui lu (« 108420 (also 108418) » compte), fusionnées par RRID
  (une fiche complète + une presque vide pour le même anticorps). Comparaison fluorochrome (`LabelReader.fluorOf`
  normalise : A647 = Alexa Fluor 647, Cyanine 7 = Cy7), marqueur (jetons), clone, fabricant. Confirmé si aucune
  contradiction et fluorochrome ou marqueur concorde ; sinon raisons notFound / vendor / fluor / marker / clone / tooLittle.
- Catalogue introuvable : variantes d'un chiffre (6↔8, 3→8, 0↔9, 5→6, 1→7, 5 au plus) ; une variante confirmée est
  proposée (bouton « Use Cat X » dans la fiche), jamais appliquée seule.
- Résultat dans `rec.verify` {state, reasons, ref, suggest, sig, at}, écrit par `DB.putRaw` avec `updatedAt` avancé
  (partagé avec l'équipe, « modifié par » inchangé). Revérifié si catalogue, marqueur, fluorochrome, clone ou fabricant change.
- **Champs complétés (v0.41)** : une fiole confirmée voit ses champs VIDES remplis par la fiche du registre (fabricant,
  clone, fluorochrome, marqueur ; jamais lot ni péremption, jamais un champ déjà rempli). `conf[k] = 'registry'`, bord
  vert, info-bulle « filled in from Antibody Registry ». `verify.sig` recalculé après remplissage (pas de nouvelle
  recherche) ; les fioles confirmées avant la v0.41 sont complétées au tour suivant, sans requête. Fiche ouverte : seuls
  les champs ajoutés changent, et `viewSnap` aussi (pas noté comme modification de la personne dans le journal).
- Registre : badges « confirmed » / « manual check required » ; `needsReview` ignore les fioles confirmées (sauf lot
  douteux). CSV : colonnes verification, rrid. Le lot n'est dans aucune base publique : pas vérifié.
- Testé (navigateur, Sync simulé, fiches réelles du registre) : 126528 CD183 BV510, 557659 CD45 APC-Cy7, 108418 Ly-6G
  A647 → confirmed ; mauvais fluorochrome, clone 30-F1, marqueur CD44 → check ; 128528 → suggestion 126528.
  Pas testé avec la vraie fonction Supabase (connexion de production).

### v1.78 (18/12/2026) : relecture, registre, coupe, boîte sur téléphone
Mesuré sur l'export de toutes les équipes (zip du 18/12, 371 fioles ; images copiées dans `test/local/labels/`, ignoré par git) :
- **Approbation seule** (`autoOk`, index.html) : un champ « lu avec doute » qui concorde avec le registre ne fait plus partir en
  relecture, le lot incertain non plus. Sur 44 fioles vérifiées à la main dont les 4 champs lus concordaient, 31 avaient un champ
  incertain ; tout était juste, lots compris (13 lots incertains, 0 erreur). Restent en relecture : champ pas lu, rempli ou
  corrigé par le registre, différent du registre ; « lu avec doute » n'apparaît dans les raisons que pour un champ déjà en cause.
- **Comparaison au registre** (verify.js, `ver: 7`, toute fiole revérifiée une fois) : grec en code HTML (« IFN-&gamma; ») et
  γ lu « y » (IFN-y, RORyt) ; clone à une confusion de lecture près (`lookalike` : 11811 = 11B11, TRFKS = TRFK5) ; autre
  fabricant toléré si catalogue, marqueur et fluorochrome concordent (revendeur : RM90522 Invitrogen noté Innovative Research) ;
  espèce retirée du nom du registre (« Mouse IL-4 » → IL-4). Témoin : CD8 lu sur une fiche CD6 reste en vérification manuelle.
  Box6 (décembre) : les oranges venaient surtout de là, pas du doute de lecture.
- **Relecture** : un champ corrigé est cherché tout de suite dans le registre (`Verify.soon`, la fiole en relecture passe en tête
  de file) et le verdict s'affiche sans changer de fiole (`shown` met aussi à jour `rvRec`). Avant : au mieux 20 s plus tard,
  affiché seulement en revenant sur la fiole.
- **Coupe** (engine.js `result`) : après la jonction, la coupe glisse (±max(12, 6 % du tour)) vers la bande de 5 colonnes la
  moins texturée si elle est sur du texte et que la bande est au moins deux fois plus vide ; jamais depuis un bord franc sur
  toute la hauteur (fin d'étiquette contre l'espace sombre). Simulé sur les 371 étiquettes recollées bout à bout : 16 déplacées
  (BioLegend FcεRIα : le « A » d'Alexa n'est plus coupé). Vidéo de test : 448, champs justes.
- **Étiquettes Invitrogen / eBioscience au texte vertical** (rabat transparent) : le bord du rabat passe pour l'espace sombre, et
  l'assemblage fait des raies et des répétitions (« REF » en double). La lecture les tourne déjà d'un quart de tour
  (`rotate`, reader.js). Reste à étudier sur une vidéo de ces fioles : prendre de chaque image des bandes plus larges
  (moins de raccords) plutôt que la colonne la plus centrale.
- **Boîte sur téléphone** (inventory.js `watchWidth`) : grille dessinée en paysage (après un scan) puis affichée en portrait :
  elle gardait l'ancienne taille et passait sous les boutons. La largeur de la boîte est surveillée (ResizeObserver + resize),
  la boîte est redessinée ; place de la barre de défilement réservée (`scrollbar-gutter`) pour que la mesure ne change pas.

### v1.79 (18/12/2026) : étiquettes au texte vertical, vidéo de l'utilisateur
Sauvegardes du moteur avant ces essais : tags git `stitch-v1.77` (avant le 18/12) et `stitch-v1.78`.
Vidéo `test/local/v1218.mp4` (lien vers le fichier de l'utilisateur, 4K 60 i/s, 2 min, pas dans le dépôt) : 6 fioles,
1–16 s, 22–34, 40–52, 58–70, 79–91, 106–118 ; les 1re, 2e et 4e sont des Invitrogen au texte vertical. Cadre
`roi=0.447,0.235,0.048,0.375`. Banc d'essai `test/local/bench.html?eng=/engine.js` (ou `eng=/test/local/engine_base.js`,
copie du moteur sauvegardé) : `run(t0, t1, roi, fps, nom, vidéo)` rejoue un morceau image par image, sonde du rayon comprise,
et affiche l'étiquette ; permet de comparer deux moteurs sur les mêmes images.
- **Fin du scan** (`coverage`) : colonne vue dans trois tours, toujours un peu molle (Q de l'image ≥ 0,4 × la référence) =
  contenu, pas flou. Fiole 2 : 51 colonnes à Q 0,6–0,85 (référence 1,5) dans les trois tours, rabat transparent et brillant ;
  le scan ne finissait jamais (Stop obligatoire). Avant 5/6 fioles finies seules, après 6/6, mêmes tours et largeurs.
- **Luminosité** (`result`) : un bloc pris dans un autre tour est ramené à la luminosité du bloc remplacé (gain et décalage
  tirés du recalage, gain borné à 0,7–1,4). Les raies du rabat brillant (fiole 1 : ~55 colonnes plus sombres, reflets qui
  changent d'une image à l'autre) viennent de l'étiquette elle-même : pas corrigeables proprement.
- Bandes plus larges (moins de raccords) : pas fait. Chaque image ne donne que les ~1–2 colonnes les plus au centre, mais
  elles sont recalées sur le panorama ; les défauts visibles venaient des reflets et de la fin du scan, pas des raccords.

### v1.80 (18/12/2026) : streptavidine, retour après un rescan
- Streptavidine (« BUV395 Streptavidin » BD, « PE Streptavidin » BioLegend) : pas d'« anti- » et une seule majuscule, donc
  aucun marqueur lu, puis rempli par le registre : toujours en relecture. `reader.js` : `NOAB` (lecture tolérante,
  Streptavldin, Strepavidin) donne le marqueur `Streptavidin`. Pas de clone sur ces réactifs : `LabelReader.noClone`,
  `judge` compte la fiole `exact` sans clone si ni l'étiquette ni le registre n'en ont, `autoOk` n'exige pas le clone.
  Un anticorps sans clone lu reste en relecture. Les fioles déjà scannées sont reprises une fois depuis `r.ocr`
  (`saTried`), jamais sur un champ tapé à la main.
- Rescan : `openSheet('sheetRegister')` rouvrait toujours la liste des boîtes. `rescanFrom` garde les pages ouvertes,
  l'onglet et la boîte (`Inventory.view/setView`) et le défilement ; `backFromRescan` y revient, rescan fini ou annulé.

### v1.81 (18/12/2026) : Invitrogen au texte vertical jugées floues, clone seul pris au registre, messages courts
- **Netteté de référence selon l'étiquette** (`engine.js`, `qFloor`, `RY_REF`) : Q = Rx / Ry (détail fin / large, en largeur
  puis en hauteur). Texte vertical : beaucoup de détail fin en hauteur, Ry médian 0,46–0,61 contre 0,32–0,35 pour le texte
  horizontal, donc Q 0,6–1 sur tout le scan même net (étiquettes normales ~2). Avec le plancher fixe `REFQ_MIN` 1,5, presque
  toutes les images comptaient floues : pas de fin seule, et la mise à plat prenait des blocs dans tous les tours
  (étiquette hachée chez l'utilisateur, fiole CD45 cassée au milieu sur le banc). Ry ne bouge pas avec le flou de
  rotation (horizontal) : plancher = 1,5 × 0,35 / Ry médian (≥ 0,6) quand Ry > 0,35, sinon 1,5 comme avant.
  Vidéo `test/local/v1714.mp4` (2 Invitrogen, 1–12,4 s et 17–29 s, `roi=0.43,0.17,0.07,0.42`) : avant, aucune
  ne finit (couverture 0,78) ; après, les deux finissent seules et sont propres.
  Non-régression : `test/local/regress.js` (`regress('base')` / `regress('new')`, 15 morceaux de 5 vidéos).
- **Clone** (`autoOk`) : marqueur, fluorochrome et catalogue lus concordent → le clone du registre est pris sans relecture
  (clone absent de l'étiquette, ou mal lu : suites de lettres).
- **Messages pendant le scan** : phrases courtes, et une seule ligne (`body[data-st=scan]`) : le cadre ne change plus de
  hauteur quand le conseil change.

### v1.82 (18/12/2026) : distance de mise au point retenue
- Dernière rangée d'une boîte toute floue : la mise au point se refaisait à la 1re fiole de chaque série (Stop, rescan,
  rechargement pour une mise à jour) et un essai raté valait pour toute la série. Maintenant chaque mise au point auto est
  notée par caméra (`focusHist:<deviceId>`, 5 dernières) et la médiane est appliquée (dès 3 essais) ; le curseur Focus
  remplace l'historique. `keepFocus` revérifie à chaque fiole (caméra revenue en autofocus ou à une autre distance →
  réappliquée). Sans mode manuel (iPhone), rien ne change.
- Clone (rappel v1.81) : la fiole « Clone corrigé par le registre, 53-6 → 53-6.7 » est approuvée seule en v1.81 ; le
  téléphone avait encore l'ancienne version (pas de rechargement pendant un scan, `verReload`).

### v1.83 (18/12/2026) : cFluor sans lettre de laser
- « cFluor532 » tapé à la main (Cytek RC-00293, absent du registre) : aucun canal, la règle cFluor exigeait la lettre du
  laser (B, V, R, YG, BYG, UV). Nouvelle règle (`reader.js`) : sans lettre, on prend le seul cFluor du tableau qui a ce
  numéro (532 → cFluor B532, B2, Blue 488) ; plusieurs possibles (515, 570, 610, 670, 745, 780) → rien, comme avant.
- **Retirée en v1.84** à la demande de l'utilisateur : la fiole portait bien « B532 », c'était une erreur de saisie. Un
  fluorochrome doit être écrit exactement ; l'app ne devine pas la lettre du laser.

### v1.85 (18/12/2026) : cadence qui s'effondrait en fin de scan
- Signalé : pile essayée à la place d'une fiole, 30 images/s au début puis 4–6 dans les derniers %. Cause : la vérification du tour
  (`verify` → `periodogram`) comparait TOUTES les circonférences, sur tout le panorama, en une seule image toutes les 8 images ;
  coût ~ carré de la longueur du panorama (30 ms sur PC à 1,5 tour). Sur un scan qui traîne, la cadence baisse, les sauts entre
  deux images grandissent, le suivi décroche (coupures) et le tour est encore plus dur à vérifier : cercle vicieux.
- Maintenant (`pgStart` / `pgCorr` / `pgStep` / `pgEnd`, état `vg`) : circonférences jusqu'à 1,6 × le candidat (ou le tour attendu),
  au plus 24 blocs par circonférence, calcul avancé de `CLOSURE_OPS` opérations par image. `periodogram(pmax)` (Stop, marteau) fait
  tout d'un coup, comme avant.
- Banc d'essai (`test/local/`, ignoré par git, refait sur ce PC) : `bench.html` (`run({vid, roi, t0, t1, fps, rt, …})`, `?eng=` pour un
  autre moteur), `regress.js` (`suite(nom, options)`, 9 fioles), `save.js` (port 8099, enregistre les étiquettes dans `out/`),
  `engine_base.js` (moteur v1.84). Vidéos de l'utilisateur dans le socle, 4K 60 i/s : a = `20261117_160428.mp4` (1 fiole, BioLegend
  CD183), b = `20261218_171454.mp4` (= « v1714 », 2 Invitrogen texte vertical), c = `20261218_123205.mp4` (= « v1218 », 6 fioles dont
  3 Invitrogen texte vertical). `fps: 20` = une image sur 3 ; `rt: 4` = rejeu en temps réel, travail mesuré × 4 (téléphone plus lent),
  caméra à 30 i/s : une image lente fait sauter les suivantes.
- Mesures : scan forcé à traîner (vérification jamais acceptée, fiole c1, `rt: 4`) : avant, cadence 30 → ~13 images/s et trou de 360 ms ;
  après, 30 images/s constantes, trou max 74 ms. Les 9 fioles à 60 i/s : mêmes tours (à 1 colonne près), toutes finies seules.
  `rt: 4` : 8/9 avant comme après (a1 : vidéo trop courte pour vérifier le tour à cette cadence).
- Autres résultats du banc (pas publiés) : bandes d'écriture larges (~2 et ~4 mm) et remise à plat par arc-sinus : pas mieux, souvent pire
  (rayon mesuré à ±10–15 %, coutures de luminosité entre bandes). À 12 images/s traitées, b1 coupée (secteur manquant) et b2 en double
  (deux tours pris pour un) ; à 20 et 30 images/s, tout est juste.

## Détection du socle (index.html, `detect` + `gainFit`)

Grille de 12 × N cases grises comparée au fond mémorisé (socle vide), **après correction de la luminosité générale**
(gain et décalage ajustés par moindres carrés sur les cases qui ressemblent au fond) (v0.14). Sans cette correction,
l'exposition automatique, qui se réajuste quand une fiole sombre remplit la fenêtre puis s'en va, faisait voir le socle
vide comme occupé (l'utilisateur devait poser puis retirer une fiole). Vidéo du socle v2, exposition simulée
×1,35 + 10 ou ×0,7 : socle vide vu à 60–100 % « différent » sans correction, 0–3 % avec ; fiole présente : 61–80 %.

## iPhone

Safari grossit le texte en paysage sans `-webkit-text-size-adjust:100%` : la carte d'accueil débordait et il fallait
faire défiler pour trouver « Start scan » (v0.14). Les panneaux fermés sont aussi `visibility:hidden`, et la page
`overflow:hidden` sur html et body.

## Algorithme (engine.js)

0. **Bande utilisée (v0.12, `RadiusProbe` + `chooseBand` dans index.html)** : l'app lit tout le cadre (au plus
   0,6 × sa hauteur en largeur) mais le panorama n'utilise qu'une bande de 1,2 × le rayon (60 % du diamètre),
   centrée sur l'axe de la fiole, sans sortir de la zone qui défile. Le rayon est mesuré pendant la première
   rotation (« Mesure de la fiole… », ~50 px de défilement) : vitesse apparente v0 √(1 − (d/R)²) mesurée dans
   des sous-bandes de 16 px, ajustement de R et de l'axe. Les montants immobiles d'un socle sont écartés.
   - Pourquoi : 4 scans de l'utilisateur (fioles BioLegend, R&D, BD), circonférences 320–380 px à 480 px de haut,
     donc diamètre ~0,24 × la hauteur du cadre ; l'ancienne bande (≤ 0,25 × la hauteur) couvrait toute la fiole,
     bords écrasés compris : texte doublé ou coupé là où l'étiquette fait le tour. L'idée d'une largeur fixe
     par rapport à la longueur du cadre ne marche pas : c'est le diamètre qui compte (vidéo de test, bandes de
     0,15 / 0,12 / 0,10 × la hauteur : faux demi-tour, texte coupé).
   - Vidéo de test : cadre d'origine (90 px) → R mesuré, circonférence attendue 446, trouvée 463, bande 64 px ;
     cadre élargi à 244 px montrant les montants du socle → bande de 74 px choisie seule, 464, étiquette propre
     (tout le cadre : aucun tour trouvé). R varie de 62 à 88 selon le passage mesuré (vrai ~72).
   - Vidéo de l'utilisateur dans le socle (`test/local/socle_2fioles.mp4`, 1080p 30 i/s, pas dans le dépôt : 88 Mo, gardée sur le Mac de l’utilisateur ; `test/local/` est ignoré par git) :
     R mesuré 82–98 pour ~90–95 réels. Les à-coups du doigt vont jusqu'à 19 px/image : recherche portée à ±24 px.
     La mesure repart de zéro tant que la fiole bouge verticalement (on l'enfonce dans le socle).
   - **v0.14 (vidéo du socle v2, 4K, 3 fioles, `test/local/socle_v2.mp4`, roi 0.4453,0.1157,0.0677,0.3704)** :
     référence robuste (2e plus grande vitesse : une sous-bande au bord du montant faussait tout), sous-bandes jusqu'au
     bord du cadre (coût moyen sur les colonnes valides), nouvelle mesure jusqu'à 3 fois si le rayon n'est pas ajusté
     (fiole encore en train d'être posée) quand le cadre a au moins 7 sous-bandes. Rayon pas ajusté : 70 % centraux de
     la zone qui défile (la bande par défaut prenait le montant immobile et le suivi restait bloqué). Toujours
     `minP` ≥ 0,9 × π × largeur de la zone qui défile (faux tour à 180 pour ~456 sinon). Si le candidat est plus court
     que 0,85 × 2πR, la vérification attend 1,4 × 2πR de panorama (faux tour à 319 validé à 0,85 sinon).
     Résultats : socle v2 451 / 443 / 447, étiquettes complètes ; ancien socle 589 / 565 ; vidéo de test 458 (Stop).
   - **Sans rayon mesuré (v0.16)**, la vérification attend 1,8 tour du candidat (au lieu de 1,5) : sur le téléphone, la
     fiole BioLegend CD183 est sortie coupée (tour validé aux 3/4 du vrai, lot absent).
   - Circonférence attendue 2πR : sert à la jauge avant le tour, et `minP` = 0,7 × 2πR écarte les faux tours
     (sinon, faux tour aux 2/3 sur la vidéo de test). Si le profil est plat (cadre plus étroit que la moitié de la
     fiole), pas de mesure : bande centrale de 0,25 × la hauteur, comme avant.

1. **Zone d'intérêt** : on ne traite que le rectangle choisi par l'utilisateur, mémorisé dans
   localStorage. La hauteur de travail est plafonnée à 480 px.
   - **Vidéo brute de l'utilisateur (v0.10)** : fiole tenue par le haut, tournée aux doigts, 4K 30 i/s, 16 s
     (pas dans le dépôt, trop lourde). Trois défauts trouvés et corrigés :
     1. **Emballement du suivi** : la recherche image par image ne regardait qu'autour de la vitesse précédente
        (±14 px). Après un à-coup, la vitesse estimée montait (40–70 px/image pour ~20 réels), la vraie valeur
        sortait de la fenêtre et l'erreur s'entretenait : lettres répétées « cccccc » dans le panorama.
        Correction : `coarseShift`, recherche à demi-résolution sur toute la plage à chaque image, avec une
        continuité douce (coût × (1 + κ (écart/largeur)²), κ = 4). Sans continuité, la vidéo de test donne une
        circonférence 7 % trop courte ; avec une fenêtre stricte, la vidéo de l'utilisateur s'emballe.
     2. **Décalage vertical entre deux tours** de 20 à 50 px (main) : recherche verticale du tour portée à
        ±16 lignes (±32 px), avec une colonne sur 4 et une ligne sur 8 pour garder le coût. Confirmation rapide
        d'un tour repéré : la recherche suivante ne regarde qu'autour de cette période (`hintP`).
     3. **Trou jamais comblé** : une zone vue seulement floue (pendant un à-coup) restait vide et le scan ne
        finissait jamais. Les images floues remplissent maintenant les colonnes vides, en plus basse priorité.
     Autres : panorama de 12 000 colonnes (circonférence ~2300 px en 4K de près), circonférence minimale de
     3 largeurs de bande (une fausse période de 242 px apparaissait), hauteur de travail plafonnée à 480 px
     (2,5× plus rapide), secours à l'arrêt avec seuil relatif, courbe lissée et recouvrement ≥ 0,3 P.
     Résultats : vidéo de l'utilisateur, tour reconnu à 8,9 s, P = 1560 (attendu ~1550 à 480 px de haut,
     diamètre ~728 px en 4K), étiquette lisible (lot TA0225, exp 06 2028) ; vidéo de test, P = 456 (≈ 587 × 480/630).
     Limite : cette étiquette fait tout le tour sans espace visible, la coupe est approximative.
   - **Vitesse** : le suivi tient jusqu'à ~0,3 × la largeur de la bande par image (simulation, bande de 60 px :
     16 px/image OK, 22 px → circonférence fausse, 30 px → bloqué). Au-delà, le panorama se brouille.
     Le cadre clignote en rouge dès 0,2 × la largeur (« Trop vite ! »). Une bande plus étroite tolère donc moins
     de vitesse : resserrer le cadre n'aide pas l'utilisateur, au contraire.
   - **Tentative abandonnée (v0.9, non publiée)** : détecter la perte du suivi (à-coup) et se recaler dans le
     panorama après un retour en arrière. Ça marchait sur les simulations d'à-coups, mais : un seuil sur la
     ressemblance au panorama donne de fausses alertes dans les zones blanches de l'étiquette (le NCC y tombe
     naturellement à ~0,15) ; ne pas écrire les images douteuses fait caler le panorama ; et un à-coup mal
     interprété écrit deux fois le même morceau d'étiquette, si bien que le panorama se répète vraiment à la
     mauvaise période (un contrôle par autocorrélation ne l'attrape pas). Plusieurs réglages ont même rendu
     fausses des rotations douces. À reprendre seulement avec de vraies vidéos de l'utilisateur.
   - **Cadre large** (index.html, `setupCrop`) : on ne traite qu'une bande centrale d'au plus 0,25 × la hauteur
     du cadre. Capture d'écran de l'utilisateur (fiole tenue à la main, sans socle, cadre couvrant ~80 % du
     diamètre) : raccord bloqué à 0,04–0,07 alors que l'étiquette avait fait le tour. Cause : sur un cylindre,
     les bords sont écrasés et défilent moins vite que le centre. Simulation (texture de l'étiquette réelle
     projetée sur un cylindre) : cadre à 80 % du diamètre → raccord 0,45, circonférence fausse de 6 % ;
     moitié centrale → 0,96, juste, tour reconnu après 1,1 tour. La fenêtre du socle (rapport 0,2) n'est pas
     rognée : une bande de 58 px décroche sur la vidéo de test.
   - **Lecture des pixels** (index.html, `grab`) : `createImageBitmap(video, zone…)` découpe la zone avant
     la copie. `drawImage(video) + getImageData` copiait toute l'image 4K : ~20 ms sur PC, et c'était fait
     deux fois par image (scan + détection du socle). Avec le découpage : ~1,5 ms, une seule lecture par
     image, dont on tire aussi la petite image grise du socle (`grayOf`). Ne pas revenir en arrière.
   - Mesures sur PC (vidéo de test) : moteur ~12,7 ms par image (`register` et `registerMosaic` en
     recherche grossière puis affinage). Sur cette vidéo très tremblée, en dessous de ~30 images/s traitées,
     le suivi décroche et le tour n'est plus reconnu : la cadence est donc le point critique sur téléphone.
   - Quand on arrête un scan avant la fin, le panorama brut (`engine.panorama()`) est gardé dans le registre,
     marqué « incomplet », pour voir si le suivi a décroché. Le panneau affiche la cadence et le meilleur
     raccord trouvé (NCC / 2e candidat).
2. **Suivi du mouvement** : une estimation grossière image par image (SSD sur le gradient
   horizontal, recherche autour du dernier mouvement), puis **un recalage absolu de l'image sur le
   panorama déjà construit** (`registerMosaic`). C'est cette deuxième étape qui fait foi.
   - Pourquoi : additionner des décalages image par image accumule un biais. Sur la vidéo de test,
     la somme vaut 615 px en SSD et 709 px en corrélation de phase, contre 652 px en mesure directe
     sur 12 images. Le recalage sur le panorama donne 699 px, sans dérive.
3. **Panorama** : pour chaque colonne, on garde la meilleure capture, celle qui était la plus au
   centre de la fenêtre, sans flou de bougé et sans mouvement vertical.
   - **Démarrage (v0.11)** : le panorama ne commence qu'après 3 images sans mouvement vertical (`SETTLE`).
     Capture de l'utilisateur (fiole BD Horizon BUV395) : les deux bords abîmés de l'étiquette (flous, décalés
     de ~100 px en hauteur, rayés) venaient tous les deux du début du scan, quand la fiole était encore en
     train d'être posée (le bord droit est le même endroit, pris un tour plus tôt).
   - **Mesure du flou (v0.11)** : `analyse` calcule, par colonne (fenêtre de 13), Rx = énergie du gradient fin
     (pas de 2 px) / énergie du gradient large (8 px) en horizontal, Ry pareil en vertical, et Q = Rx / Ry.
     Une rotation ne floute qu'en horizontal, donc Q chute ; le rapport ne dépend presque pas du contraste ni
     du texte (l'ancienne netteté, somme des |gradients|, variait du simple au quadruple selon le texte vu, et
     une somme L1 ne baisse presque pas avec le flou). Vidéo de test, fenêtres locales : nette 0,97 à 2,35
     (5 %–95 %), floutée de 3 px 0,62–1,65, de 5 px 0,40–0,97, de 7 px 0,29–0,73. Fenêtre sans texture : Q = 9.
     Référence `refQ` = 3e quartile du Q des images du scan (au moins 1,5) ; une colonne est **nette** si
     Q ≥ 0,45 × refQ et si l'image n'a pas bougé verticalement de plus de 3 px (`good(u)`).
     Ne pas mesurer Q sur une étiquette déjà assemblée : les raccords entre colonnes font du gradient fin.
   - **Choix de la capture** : centre de la fenêtre + pénalité de flou pour l'image entière
     (4 × ln(0,8 refQ / Q) sous 0,8 refQ, rien au-dessus) − 2 si mouvement vertical. Deux pièges essayés :
     une note par colonne fait venir deux colonnes voisines d'images différentes et hache le texte ; un bonus
     de netteté (et non une simple pénalité) fait préférer des colonnes vues au bord de la fenêtre, écrasées
     par le cylindre, et crée des sauts verticaux dans le panorama.
   - Une image floue (Q < 0,5 refQ) n'est pas recalée sur le panorama, seulement sur l'image d'avant : son
     gradient écrasé se recale mal sur un panorama net (simulation : circonférence fausse de 25 %).
4. **Fermeture de boucle** (tour complet) : on compare l'image en cours au panorama, loin de la
   position actuelle (NCC sur le gradient, avec une petite recherche verticale). Le tour est validé
   si NCC ≥ 0,3, avec au moins 0,12 d'écart sur le 2e meilleur candidat, et deux détections concordantes
   (±4 px) parmi les 4 dernières.
   - Sur la vidéo de test, le vrai raccord donne 0,37 à 0,50 contre ~0,12 pour le 2e candidat ; avant le
     tour complet, le meilleur reste sous 0,18 et proche du 2e. L'ancien seuil (0,4 / 0,08) était trop juste
     et laissait le scan bloqué à 60 %.
   - **Coût** : cette recherche parcourt tout le panorama et coûtait 60 à 80 ms par essai sur PC (bien plus
     sur téléphone), ce qui rendait l'app très lente. Elle est maintenant répartie sur plusieurs images
     (`startClosure` fige l'image, `stepClosure` avance de `CLOSURE_OPS` opérations par image), avec une
     ligne sur quatre en hauteur. Aucune image ne dépasse ~16 ms sur PC. `engine.trace` garde les derniers
     résultats (NCC, 2e candidat, période) pour le diagnostic.
   - **Plus de deux tours** : l'image ressemble alors autant à la zone vue un tour plus tôt qu'à celle vue
     deux tours plus tôt, et l'ancien test d'écart échouait toujours (bloqué à 60 % avec « 0.6 / 0.6 » chez
     l'utilisateur). On cherche donc les pics de ressemblance ; ceux espacés d'un multiple du plus petit écart
     (> 2 largeurs de zone) confirment le tour, et seul un pic hors de ces multiples compte comme concurrent.
     La période retenue est le plus petit écart. Testé sur une rotation simulée de 2,7 tours (texture de
     l'étiquette réelle) : période 574 pour 573.
   - **Secours à l'arrêt** (`periodFromPanorama`) : malgré tout ça, l'utilisateur restait bloqué à 60 % avec
     un panorama brut correct. Quand on appuie sur Stop, l'app compare le panorama à lui-même décalé de P
     colonnes, en **niveaux de gris** (Pearson) et non en gradient : le pic est large de quelques colonnes,
     alors que sur le gradient il tient sur une seule colonne et se perd. Validé si r ≥ 0,4 et r − médiane
     de la courbe ≥ 0,15 ; on prend le plus petit pic à 85 % du meilleur (un tour, pas deux).
     Vidéo de test : 586 px (r 0,66, médiane 0,44) ; simulations 1,4 et 3,2 tours : 573 et 574 pour 573 ;
     panorama de moins d'un tour : refusé. ~0,1 à 0,6 s sur PC. Si rien n'est trouvé, le panorama brut est
     gardé (« incomplet »).
   - Le service worker revalide chaque fichier (`cache: 'no-cache'`) : sinon le cache HTTP de GitHub Pages
     pouvait servir l'ancien engine.js pendant 10 minutes après un push.
   - Comparer le panorama à lui-même en gradient ne marche pas (NCC ≈ 0,08). Comparer l'image brute au
     panorama donne 0,56.
   - **Vérification du tour (v0.13, `verify` + `periodogram`)** : le raccord trouvé en direct n'est qu'un candidat.
     Vidéo de l'utilisateur dans le vrai socle (fiole BD Horizon) : tour validé à 462 colonnes, vraie circonférence
     563 (même motif à 563 et 1126), validé avant même la fin du tour ; au moment du faux raccord, la ressemblance
     en gris sur le court recouvrement était de 0,8. Quand le panorama atteint 1,5 × le candidat, on compare toutes
     les circonférences possibles : ressemblance en gris par blocs de 24 colonnes, chacun recalé verticalement
     (±32 px), médiane des blocs ; plus petit pic à 0,04 du meilleur. Vrai 0,96, faux 0,67. On garde le candidat
     s'il est le meilleur (≥ 0,7), on prend l'autre s'il est très fort (≥ 0,85 avec un quart de tour de
     recouvrement, ou ≥ 0,75 avec un demi-tour). ~30 ms par essai sur PC, toutes les 8 images jusqu'à vérification.
     Le scan demande donc ~1,5 tour (la vidéo de test, 1,2 tour, ne finit plus seule : Stop la termine).
     Stop utilise aussi `periodogram` avant l'ancien `periodFromPanorama`.
5. **Couverture** : une fois la période connue, chaque colonne est repliée modulo la circonférence.
   Le scan se termine quand il ne reste, sur le tour, que des trous de 4 colonnes au plus parmi les colonnes
   **nettes** (v0.11 : avant, il suffisait que le tour soit reconnu, même avec des zones floues). Sinon le
   message « Continuez, plus lentement » s'affiche et la jauge ne monte qu'avec les zones vues nettes.
   La mise à plat comble les petits trous avec les colonnes voisines.
   - **Diamètre** : rien ne suppose de diamètre (tour reconnu par fermeture de boucle, panorama de 12 000
     colonnes). Mais la jauge plafonnait à 60 % dès 8 largeurs de cadre : avec un objet plus gros (spray
     nasal testé par l'utilisateur), elle restait bloquée à 60 % bien avant le tour complet. Elle tend
     maintenant vers 60 % sans s'y bloquer (60 × (1 − e^(−longueur / 5 largeurs))), et « tour pas reconnu »
     n'apparaît qu'après 16 largeurs de cadre.
   - **Netteté par image (v0.13)** : une colonne est nette si sa zone est nette OU si l'image entière l'est
     (Q de l'image ≥ 0,7 refQ). Fiole BioLegend : un trait horizontal donnait Q local 0,1 à 0,7 dans les deux tours,
     et le scan ne finissait jamais. Mouvement vertical toléré : 5 px par image (au lieu de 3).
   - **Vue dans deux tours (v0.14)** : une colonne jamais nette localement mais vue dans au moins deux tours par des
     images à ≥ 0,55 × la référence compte comme nette (c'est le contenu : le flou ne se répète pas au même endroit).
     Socle v2, fiole 1 : 8 colonnes à Q 0,2–0,9 dans trois tours bloquaient le scan à 97 %.
   Le panneau affiche aussi la cadence de traitement (images/s), utile pour diagnostiquer un téléphone lent.
6. **Mise à plat** : on cherche la jonction des deux bords de l'étiquette, c'est-à-dire une colonne
   sombre sur presque toute la hauteur (médiane de l'obscurité entre 5 et 95 % de la hauteur, avec un
   contraste supérieur à 25 niveaux). L'image commence juste après et finit juste avant.
   - **Sans espace sombre (v0.18)** : étiquette qui fait un peu plus d'un tour et se chevauche (fiole BioLegend
     FcεRIα, deux scans coupés au milieu du texte, là où le scan avait commencé). On coupe sur le bord du rabat : colonne
     où la médiane, sur la hauteur, de |g(u+2) − g(u−2)| est > max(10, 3 × sa médiane sur le tour) ; à défaut, au
     centre de la bande de 21 colonnes la moins texturée. Vérifié en désactivant l'espace sombre : fiole BD CD44, même
     coupe qu'avec l'espace sombre ; BioLegend CD183, aucun mot coupé. Pas encore de vidéo de la fiole FcεRIα.
   - **Par blocs de 32 colonnes (v0.11)** : on suit le panorama tel quel ; un bloc flou, manquant ou au-delà
     du panorama est pris dans un autre tour (x ± kP), recalé en largeur (±10) et en hauteur (±32 px) par
     Pearson sur un bloc vu en entier des deux côtés (sur quelques colonnes, le recalage se trompait), le
     dernier recalage connu servant ensuite. On ne change de tour que si le bloc courant a des colonnes floues :
     changer sans nécessité ajoutait des raccords.
   - Simulations (vidéo de test, ~2 px/image) : aller avec flou de 7 px sur deux passages puis retour net, et
     aller avec deux passages accélérés ×5 et floutés. L'ancien moteur : circonférence 493 et 475, texte haché
     ou flou ; le nouveau : 450 et 444, étiquette lisible en entier. Vidéo de test seule : 455 (ancien 460,
     attendu ~447 à 480 px de haut).

## Vidéo de test et vérité terrain

La vidéo fait 4K à 60 fps, dure 5,2 s (312 images) et a été tenue à la main, donc elle vibre fortement
(décalage vertical d'environ 60 px). Elle est dans le dépôt : `test/fiole_siglec-f.mp4`.
Les vidéos ne sont versionnées que dans `test/` (voir `.gitignore`). GitHub refuse les fichiers de plus
de 100 Mo : au-delà, réduire la vidéo ou utiliser Git LFS.

Résultats : circonférence d'environ 590 à 597 px, jonction de l'étiquette trouvée, image de sortie
de 574 × 630 px.

Étiquette de référence pour vérifier une future lecture automatique :
BD Pharmingen™ (BD Biosciences), Alexa Fluor® 647 Rat Anti-Mouse **Siglec-F**, clone E50-2440,
Cat **562680**, Lot **6089689** (vérifié sur l'image brute n° 145), Exp 2020-04-30,
50 µg, 0,25 ml, 0,2 mg/ml, conservation à 4 °C. Annotation manuscrite verticale « LII3 » (incertaine).

## Limites connues et suite

- À vérifier sur de vraies vidéos : les seuils de netteté (0,45 × refQ, plancher 1,5) viennent de la vidéo de
  test et de flous simulés. Si le scan ne finit jamais avec « Continuez, plus lentement », baisser `NET`.
- Quelques raccords restent visibles dans le texte (« Mo**ı**se », « Res**s**earch »). Pistes :
  adoucir les jonctions entre captures, et mieux gérer les zones blanches sans texture.
- La jonction n'est pas détectée si l'étiquette se chevauche elle-même (pas d'espace visible).
- L'app n'a pas encore été testée sur un vrai téléphone ni dans le socle imprimé.
  Prochaine vidéo attendue : une vraie capture dans le socle.
- Ensuite : une app native iPhone pour le mode sport, puis la lecture des champs (OCR ou modèle
  vision, contrôle de cohérence catalogue / marqueur / fluorochrome / clone, écran de confirmation).
- Exposition sur Android : `exposureTime` est en unités de 100 µs (le « mode sport » vise 10, soit 1 ms).
  Une exposition courte demande un éclairage LED diffus dans le socle, pas le flash du téléphone.

## Travail sur plusieurs PC

L'utilisateur code sur deux ordinateurs. Toujours faire `git pull` avant de commencer, puis commit
et `git push` à la fin.
