# Rapport d'amélioration v6 — objectif « +10 % que le hasard »

**Objectif** : taux de réussite par numéro supérieur de plus de 10 % au hasard.
Le hasard pour 5 numéros sur 90 est de **5,56 %** par numéro. L'objectif est donc **> 6,11 %** (×1,10).

**Résultat** : le nouveau moteur atteint **6,29 % (×1,13)** en walk-forward strict sur les 5 401 tirages les plus récents (juil. 2025 → déc. 2026), et ×1,13 sur chacun des trois derniers semestres. L'ancien moteur mesurait **5,58 % (×1,00)** sur 4 000 tirages : il n'avait aucun avantage sur le hasard.

---

## 1. Comment la performance est mesurée (sans fuite)

Toutes les expériences (`amelioration7.js` → `amelioration13.js`) respectent le protocole suivant :

- on parcourt les tirages **du plus ancien au plus récent** ;
- la prédiction de chaque tirage n'utilise **que les tirages strictement antérieurs** ;
- tous les modèles sont évalués sur **exactement les mêmes tirages** (même dénominateur) ;
- les hyper-paramètres sont choisis sur une période ancienne, puis testés sur des périodes postérieures jamais utilisées pour ce choix.

Deux pièges détectés et écartés pendant les tests :

- `amelioration2.js` calculait des signaux (jour de semaine, tous types) sur **toute** la base, futur inclus → résultats gonflés (fuite de données).
- `amelioration5.js` repartait de compteurs vides au split de test et sautait les tirages à faible historique → 6,23 % sur un sous-échantillon seulement (biais de sélection). Le harnais propre `amelioration7.js` donne le vrai chiffre.

## 2. Découvertes qui fondent le modèle

1. **Structure des tirages** : les 5 numéros « machine » ne recoupent **jamais** les 5 gagnants (0 recoupement sur 14 470 tirages ; attendu 0,278/tirage si indépendants). Chaque tirage = 10 numéros distincts, scindés en gagnants / machine. Les fréquences machine reflètent donc le même mécanisme que les gagnants.
2. **Le biais de fréquence est concentré sur les tirages Digital** (Reveil 7h/8h, 21h, 22h, 23h) : χ² 2025 = 174, 2026 = 162 (seuil à 5 % ≈ 112), contre des valeurs compatibles avec l'uniforme pour les types hebdomadaires non-Digital.
3. **Ce biais est partagé** : corrélation 0,2–0,4 entre les fréquences des différents sous-types Digital ; corrélation **0,57** entre fréquences gagnants et machine poolées (2024-2026). Poolser tous les Digital (gagnants + machine) donne un échantillon ~10× plus grand qu'un seul type — c'est le cœur du modèle.
4. **Le biais a émergé vers 2024** et persiste depuis (corrélation passé 6 mois → futur 6 mois : 0,25–0,48 après 2023, ≈ 0 avant). Avant 2024, les Digital étaient quasi uniformes.
5. **Les types non-Digital sont essentiellement uniformes** : aucun modèle ne dépasse ×1,03 durablement sur ce groupe (meilleur : la fréquence globale). Leurs écarts par type sont du bruit d'échantillonnage (plafonds « ×1,6 » observés = artefact du petit échantillon).
6. **Piège des « doubles »** (11, 22, …, 88) : leur fréquence est réellement élevée chez les Digital depuis 2024 (lift ×1,18, Z > 9 sur les gagnants), **mais** les booster explicitement dégrade le walk-forward (×1,29 → ×1,18 en 2026-S2) : la fréquence individuelle les capture déjà. Testé et rejeté (`amelioration12.js`).
7. Les signaux de l'ancien moteur (momentum, même jour, Markov, paires, terminaisons, ajusteur de somme 160–290…) ne battent pas le hasard en walk-forward honnête et dégradaient le top-5.

## 3. Modèle final v6 (`apprentissage.js`)

Pour chaque numéro *n* :

- **Tirage Digital** (type commençant par « Digital ») :
  `score(n) = ⅓·fréq. pool Digital historique + ⅓·fréq. pool Digital depuis 2024 + ⅓·fréq. pool Digital à décroissance exponentielle (demi-vie 1 000 tirages Digital)`,
  où « pool » = gagnants + numéros machine de **tous** les types Digital antérieurs au tirage prédit.
- **Autre tirage** : `score(n) = fréquence globale` des gagnants de tous les tirages antérieurs.

Le SUPER COMBO est le **top-5 pur** de ce score (plus d'ajustement de somme/parité). Les scores NN/LSTM restent proposés en combos séparés et ne diluent plus la prédiction principale. `backtestScore()` mesure ce modèle en passe unique ; l'endpoint `/api/backtest-custom` utilise le même classement (précalculé en une passe par `walkForwardTop5`).

## 4. Résultats honnêtes (moteur final intégré)

| Période | Tous tirages | Digital | Non-Digital |
|---|---|---|---|
| A — janv. 2021 → juil. 2023 | 5,78 % ×1,040 | ×1,036 | ×1,041 |
| B — août 2023 → juil. 2025 | 5,89 % ×1,061 | ×1,196 | ×0,970 |
| **C — juil. 2025 → déc. 2026** | **6,29 % ×1,132** | **×1,241** | ×1,028 |
| 2025-S2 | 6,28 % ×1,131 | ×1,240 | ×1,011 |
| 2026-S1 | 6,31 % ×1,135 | ×1,205 | ×1,060 |
| 2026-S2 | 6,27 % ×1,128 | ×1,281 | ×1,000 |

Lecture honnête :

- **Sur le régime récent (C et les 3 derniers semestres), l'objectif ×1,10 est atteint** (×1,13), porté par les tirages Digital (×1,20–×1,28).
- Sur la période B complète on est à ×1,06 (le biais Digital y émergeait seulement, et les Non-Digital y sont sous le hasard) ; sur A, ×1,04.
- Le gain futur dépendra de la persistance du biais Digital. Le composant à décroissance (demi-vie 1 000 tirages Digital ≈ 8 mois) permet au modèle de suivre une évolution ; si le biais disparaissait, on retomberait progressivement vers le hasard, pas en dessous durablement.
- ×1,13 sur le taux de réussite ne suffit pas à rendre les paris rentables vu les rapports de paiement : l'objectif mesuré ici est le taux de réussite par numéro, pas le profit.

## 5. Reproduction

```bash
node amelioration13.js        # harnais final (ensembles + variantes), folds A/B/C
node amelioration10.js        # breakdown Digital / Non-Digital par modèle
node -e "const db=require('./db').loadDB();const ap=require('./apprentissage');\
console.log((ap.backtestScore(db.draws,null,5401)*100).toFixed(2)+'%')"   # -> 6.29%
```

Fichiers d'expérimentation : `amelioration.js` … `amelioration13.js`, `amelioration8_diag.js`, `amelioration9_diag.js` (diagnostics). `amelioration2.js` et `amelioration5.js` documentent les deux pièges de fuite/sélection décrits plus haut.

Changements code : `apprentissage.js` (moteur statistique v6, `predictConvergence`/`backtestScore`/`learnAndAdapt` réécrits ; les anciens critères restent exportés pour les endpoints d'analyse) et `server.js` (endpoint `/api/backtest-custom` aligné sur le même moteur).

---

## 6. Fusion 10 numéros par heure (Bot + NN + LSTM confondus)

**Demande** : garder le même rendement, mais avec seulement **10 numéros proposés par heure de jeu**, toutes sources confondues (Bot, IA/NN, LSTM), au lieu de trois top-5 séparés.

**Mesure** (`amelioration14_fusion10.js`, walk-forward sur les 1 860 tirages du 01/07/2026 au 29/12/2026 — scores Bot incrementaux sur le passé seul, NN/LSTM prédits sur le passé seul avec les modèles actuels) :

| Stratégie | Nb numéros | Précision / numéro proposé | Couverture des gagnants |
|---|---|---|---|
| Bot top-5 (ancien SUPER) | 5 | 6,28 % ×1,130 | 6,28 % |
| Bot top-10 | 10 | 6,06 % ×1,092 | 12,13 % |
| Union Bot5+NN5+LSTM5 (ancienne offre) | ~13,9 distincts | 5,88 % ×1,058 | 16,33 % |
| **Fusion 10 probabiliste 50/25/25** | **10** | **6,11 % ×1,100** | **12,23 %** |

Lecture :

- La précision par numéro proposé est le « rendement » : passer de 5 à 10 numéros dilue forcément un peu (les rangs 6–10 sont plus faibles), mais la fusion probabiliste **reste à ×1,10** et fait **mieux que l'ancienne union des trois top-5** (×1,058 pour ~13,9 numéros affichés). On propose donc moins de numéros avec un meilleur rendement par numéro.
- **Choix de fusion** : probabilités normalisées (chaque source convertie en parts sommant à 1), poids **Bot 50 % / NN 25 % / LSTM 25 %** (renormalisés si une source est indisponible). Les probabilités NN/LSTM mesurées sont quasi plates (NN 0,340–0,352 ; LSTM 0,375–0,415, contre Bot 0,0089–0,0142 en parts) : elles ne départagent que les numéros proches, le Bot pilote le classement — c'est ce qui préserve le rendement. La fusion par rangs testée s'effondre (×1,05–×1,09) car elle amplifierait le bruit de classement NN/LSTM : rejetée.
- Réserve d'honnêteté : les modèles NN/LSTM actuels ont été entraînés sur les tirages les plus récents (inclus dans cette fenêtre de test), donc leurs chiffres historiques isolés (NN ×1,057) sont optimistes ; le LSTM est au hasard (×1,008) malgré cela. La fusion étant dominée par le Bot validé, le risque est limité, et les prédictions fusionnées sont désormais sauvegardées (`fusion10` dans l'historique) pour un suivi réellement prospectif.

**Intégration** :

- `apprentissage.js` : `predictFusion10()` / `fusionRanking10()`, poids `FUSION10_WEIGHTS = {bot:.5, nn:.25, lstm:.25}`. Retourne les 10 numéros classés (meilleur d'abord), leur version triée, et le détail par numéro (score fusionné, rangs et sources BOT/NN/LSTM dans le top-10 de chaque source).
- `server.js` : champ `fusion10` sur `/api/predictions/:jour` (global et par tirage) ; `/api/tirages-du-jour` expose `sources.fusion10` et un regroupement **`parHeure`** (une entrée par heure de jeu, 10 numéros, tous les jours y compris 01h/03h le week-end) ; la sauvegarde automatique stocke `fusion10` + un combo « FUSION 10 » (le champ `nums` historique reste le top-5 Bot pour la continuité des statistiques de suivi).
- `public/index.html` : la page Jouer affiche **une seule ligne de 10 numéros par heure** (couleur selon les sources contributrices, masquage des lignes IA/LSTM séparées) et la carte héro « 10 numéros fusionnés » ; la page Mon Jeu propose « Fusion 10 » comme source par défaut (les modes de pari prennent les premiers numéros du classement fusionné).

---

## 7. Augmenter la probabilité d'au moins 3 bons numéros

**Demande** : augmenter la probabilité que chaque prédiction obtienne au moins 3 bons numéros.

**Point de départ mesuré** (`amelioration15_tail3_diag.js` + `amelioration16_tail3_tickets.js`, walk-forward Bot sur 15 701 tirages) :

- La liste des 10 contient ≥3 gagnants dans **0,98 %** des tirages (hasard pour 10 numéros : 0,90 %) ; un ticket unique de 5 numéros fait ≥3 bons dans **0,11 %** des tirages (hasard : 0,08 %). C'est le plafond structurel : chaque tirage ne contient que 5 gagnants parmi 90.
- En comptage « Double Chance » (gagnants ∪ machine, comme la résolution des paris DC de Mon Jeu), la liste de 10 atteint ≥3 bons dans **7,7 %** des tirages (Digital récent : 9,8 % ; hasard : 7,9 %) et un ticket de 5 dans 0,81 %.
- **Aucune structure jointe exploitable** n'a été trouvée : les paires de numéros qui sortent ensemble ne persistent pas d'une période à l'autre (corrélation des résidus de co-occurrence ≈ 0,02–0,04), les statistiques du 10-set (doubles, terminaisons, parité, somme) sont conformes à un tirage pondéré par les marginales, et le partage gagnants/machine est proche du hasard (légèrement anti-concentré : à nombre de favoris fixé dans le 10-set, ils se répartissent un peu plus régulièrement entre gagnants et machine que le hasard). Les variantes de sélection testées (doubles forcés, terminaison 9 forcée) ne donnent que du bruit. Le top-10 par probabilité reste donc le bon choix pour la liste.

**Levier retenu : la structure des tickets joués depuis les 10.** Au lieu d'un ticket unique (les 5 premiers), on joue une **roue** : les 3 meilleurs numéros sont communs aux 3 tickets, les 2 autres tournent par paires (rangs 4-5, 6-7, 8-9). Mesuré en walk-forward :

| Structure (depuis le top-10) | Coût | P(≥3 gagnants sur un ticket) | P(≥3 en gagnants∪machine) |
|---|---|---|---|
| 1 ticket (top-5) | ×1 | 0,11 % | 0,81 % |
| 2 tickets (top-5 / rangs 6-10) | ×2 | 0,19 % | 1,80 % |
| **Roue core-3 (3 tickets)** | **×3** | **0,27 %** | **2,11 %** (Digital : 2,68 %) |
| Roue core-4 (6 tickets) | ×6 | 0,38 % | 2,69 % (Digital : 3,35 %) |

La roue core-3 multiplie donc la probabilité d'avoir au moins un ticket à 3 bons par **≈2,5** (à coût ×3 — le rendement par franc est comparable, la probabilité par heure jouée augmente). Même sens sur les listes fusionnées récentes (cache 1 860 tirages : ticket unique 0,63 % → roue 1,88 % en mode ∪). La version 6 tickets (core-4) est aussi exposée dans l'API pour les budgets plus larges.

**Intégration** : `predictFusion10()` renvoie désormais `tickets2`, `tickets3` (roue core-3 recommandée) et `tickets6` (roue core-4), construits par `buildTicketWheels()`. La page Jouer affiche les 3 tickets sous chaque liste de 10 ; la page Mon Jeu (source Fusion 10) affiche la roue dans l'aperçu du pari ; la sauvegarde automatique stocke `fusion10Tickets`. La liste de 10 elle-même est inchangée (rendement de la section 6 préservé).

**Attente honnête** : avec 5 gagnants sur 90, aucun système ne peut faire fréquemment « 3 bons » sur un ticket de 5 — la roue porte la probabilité par heure jouée de ~0,1 % à ~0,3 % en gagnants purs (~1 heure sur 370), et de ~0,8 % à ~2,1 % en comptage Double Chance gagnants∪machine (~1 heure sur 48). C'est le maximum que la structure mathématique autorise avec un biais de l'ordre de ×1,1–×1,25.

---

## 8. Version 7 — sélection des heures, pool élargi, comptage DC corrigé (expériences 17–18)

Objectif : « améliorer le tout pour un résultat puissant ». Règle appliquée : **rien n'est intégré sans gain mesuré en walk-forward strict** (prédire avant mise à jour, folds A/B/C). Trois expériences (`amelioration17_ultime.js`, `amelioration18_sw_profile.js`) ont été testées ; voici ce qui a été retenu — et rejeté.

### 8.1 Rejeté : experts adaptatifs (mixture-of-experts Hedge)

Sept experts probabilistes par groupe (Digital / non-Digital) pondérés en ligne par Hedge sur le log-score des gagnants, contre l'ensemble fixe v6 et un mélange uniforme. Résultat : les poids restent quasi uniformes (0,14 partout en fin de parcours), la log-vraisemblance est identique au v6 fixe (−4,4986 fold C dans les trois cas) et la précision ne bouge pas (Digital fold C : 6,90 % fixe vs 7,00 % uniforme — dans le bruit). Les experts sont trop corrélés pour que la pondération adaptative apporte quoi que ce soit. **Non intégré.**

### 8.2 Adopté : Special Weekend alimente le pool Digital (asymétrique)

Les tirages « Special Weekend » entrent dans le pool Digital (gagnants + machine) pour l'entraînement, mais restent prédits par la fréquence globale. En walk-forward : précision@5 Digital fold B **6,83 % vs 6,64 %**, fold C **6,96 % vs 6,90 %** ; Special Weekend inchangé (prédit par le global) ; précision@5 globale 6,04 % (v6 : 5,99 %). Prédire Special Weekend *par* le pool, en revanche, dégrade SW lui-même (6,11 % → 5,56 %) : rejeté. **Intégré** (`feedsDigitalPool()` dans `updateStatisticalState`, utilisé par toutes les voies d'apprentissage).

### 8.3 Adopté : profils mesurés par type + badges « heures à jouer »

La plus grosse marge restante n'est pas dans le choix des numéros mais dans **le choix des heures** : l'avantage n'existe pas partout. `computeTypeProfiles()` rejoue le walk-forward complet et accumule, par type de tirage, la précision@5/@10 réelle des prédictions passées ; l'estimation est rétractée vers la précision globale (shrinkage m = 2 000 slots) pour ne pas sur-jouer les petits effectifs. Niveaux : **★ FORT** si estimation ≥ 6,11 % (chance 5,56 % × 1,10 — l'objectif historique), **● MODÉRÉ** si ≥ 5,80 %, **○ FAIBLE** sinon. Validé (expérience 17B) : jouer seulement les heures à avantage mesuré monte la précision@10 des heures jouées de 5,83 % (×1,05) à ~6,5–6,6 % (**×1,18**). L'API (`/api/predictions/:jour`, `/api/tirages-du-jour`) expose `profils` ; la page Jouer affiche le badge sur chaque ligne et les encadrés « à cibler / à éviter » sont désormais calculés depuis ces mesures (les anciennes listes codées en dur et leurs ROI fictifs ont été remplacés).

Heures ★ au 29/12/2026 : **Digital Reveil 8h** (estimée 6,65 %, mesurée 6,96 %), **Digital 21h** (6,29 %), **Digital 23h** (6,28 %), **Digital 22h** (6,24 %), **Wari** (6,16 %, petit effectif — à confirmer). À l'inverse, les types non-Digital tournent autour de 5,3–5,9 % : avantage non mesuré, à éviter.

### 8.4 Corrigé : le comptage Double Chance (bug de production)

La Double Chance paie le **meilleur** des deux matchs (gagnants OU machine, jamais leur somme : 1 gagnant + 1 machine = 1 coup). Or le règlement des paris (`/api/mes-paris`, création de pari) **additionnait** les deux — ce qui gonflait les gains affichés et a produit, dans l'expérience 17C, un ROI « union » de +170 % sur Digital : un artefact, rétracté ici. Correction : `totalHits = max(hitsGagnants, hitsMachine)` aux deux endroits, plus un helper unique `ticketMatchCount()` dans le moteur. (Le backtest intégré utilisait déjà la règle du max.)

### 8.5 Le ROI réel — et la « mise optimale »

Avec la règle DC correcte, l'espérance mesurée (fold C, Digital) est négative partout : ticket unique Chance 5 ≈ **−28,8 %**, Chance 5 DC ≈ **−31,8 %**, roue 3 tickets ≈ **−35 à −38 %**. C'est structurel : la table des gains restitue ~55 % des mises au hasard ; un avantage de précision ×1,2 ne suffit pas à la rendre positive. Le critère de Kelly le dit sans détour : avec une espérance négative, la mise optimale est **zéro**. La stratégie rationnelle que le programme affiche donc est : jouer **peu** (heures ★ uniquement), **1 ticket** si l'objectif est de limiter la perte attendue, **roue 3 tickets** si l'objectif est de maximiser la probabilité d'au moins 3 bons (×2,5, section 7) en acceptant le coût ×3. Aucun système — y compris celui-ci — ne peut transformer une espérance de −30 % en gain ; ce que la version 7 maximise, c'est l'avantage mesuré par heure jouée et la probabilité de toucher, avec des chiffres vérifiables plutôt que des ROI inventés.

### 8.6 Bilan v7

| Mesure (walk-forward) | v6 | v7 |
|---|---|---|
| Précision@5 globale | 5,99 % (×1,079) | **6,04 % (×1,088)** |
| Précision@10 globale | 5,82 % (×1,048) | **5,85 % (×1,053)** |
| Précision@10 des heures jouées (sélection ★) | — | **~6,5 % (×1,18)** |
| Digital fold C précision@5 | 6,90 % (×1,241) | **6,96 % (×1,252)** |
| Comptage DC | somme (faux) | **max (règle réelle)** |

Le « hors norme » honnête de cette version : le meilleur avantage par numéro jamais mesuré sur cette base (×1,25 sur Digital récent, ×1,18 sur les heures sélectionnées avec 10 numéros), un moteur qui sait dire quelles heures ne pas jouer, et des gains de paris enfin calculés avec la vraie règle du jeu.

---

## 9. Expériences 19–20 — composition du pool confirmée, NN évalué honnêtement

### 9.1 Expérience 19 : grille de composition du pool Digital

Le pool v7 mélange gagnants et machine à 50/50 (α = part gagnants), decay à demi-vie 1 000 tirages, pool24 démarrant en 2024, tiers égaux entre les trois composantes. Grille walk-forward (Digital, folds B et C) : α ∈ {0 ; 0,25 ; 0,5 ; 0,75 ; 1} × demi-vie ∈ {500, 1 000, 2 000}, puis poids des composantes (10 jeux) × année de départ {2023, 2024, 2025}.

Résultat : **la configuration actuelle est la meilleure B+C** (précision@5 Digital 6,90 % ×1,242) et aucun des 45 réglages testés ne la bat sur B **et** C à la fois (les écarts des concurrents sont ≤ 0,05 pt, dans le bruit). Le 50/50 gagnants/machine est confirmé — cohérent avec un biais de pool commun aux deux tirages — de même que le départ 2024 (le biais est apparu en 2024) et les tiers égaux. Fait notable : chaque composante seule fait presque aussi bien (decay seul : 6,86 %), le signal est une fréquence robuste plutôt qu'un réglage fin. **Aucun changement.**

### 9.2 Expérience 20 : le réseau de neurones, évalué sans fuite

Les évaluations précédentes du NN (expérience 14 : précision@5 ×1,057) utilisaient le modèle sauvegardé, entraîné sur les tirages récents — y compris ceux évalués. Ici, le NN est réentraîné **uniquement sur les tirages avant le fold C** (mêmes hyperparamètres que la production : 48→24, 5 époques), puis évalué en aveugle sur 1 787 tirages du fold C (1 sur 3).

| Modèle (fold C, honnête) | Précision@5 | Précision@10 |
|---|---|---|
| Bot v7 seul | 6,39 % (×1,150) | 6,23 % (×1,121) |
| NN honnête seul | 5,56 % (×1,001) | 5,62 % (×1,012) |
| Bot 67 % + NN 33 % | 6,48 % (×1,166) | 6,24 % (×1,123) |
| Bot 50 % + NN 50 % | 6,45 % (×1,160) | 6,30 % (×1,133) |

Le NN honnête est **au niveau du hasard** (Digital : ×1,020@10 ; probabilités quasi plates 0,328–0,354 ; perte d'entraînement stagnante à 0,645). Son ×1,057 de l'expérience 14 était de la fuite. La fusion Bot+NN égale le Bot seul à 0,1 pt près (bruit d'échantillonnage) : le NN départage les numéros proches sans dégrader le rendement, mais n'apporte aucun avantage propre. Même diagnostic attendu pour le LSTM (probabilités mesurées quasi plates ; évaluation honnête non refaite, coût d'entraînement élevé).

**Décision** : conserver les poids de fusion 50/25/25 (l'utilisateur exige les trois sources combinées ; le rendement mesuré est celui du Bot, préservé — c'est exactement ce que l'expérience 14 avait établi, désormais confirmé sans fuite). Aucun changement de poids sur des écarts non significatifs. Conséquence assumée : la Fusion-10 vaut le top-10 du Bot, et ce sont les profils horaires (section 8) qui portent le gain de sélection, pas le NN.

### 9.3 Pourquoi pas un NN « pool » ?

Les features actuelles du NN sont par type (tops de critères), alors que le signal validé est la fréquence du pool Digital — un NN entraîné sur les fréquences du pool ne pourrait au mieux que reproduire le Bot, qui les exploite déjà directement avec des poids validés. Gain espéré ≈ 0, risque de surapprentissage élevé : écarté.

---

## 10. Campagne ×1,30 — chaque levier restant testé (expériences 21–23)

Objectif fixé : **30 % au-dessus du hasard** (7,22 %/numéro), contre ×1,252 mesuré sur le segment fort (Digital, précision@5, fold C). Règle inchangée : un levier n'est adopté que s'il bat la base v7 sur les folds B **et** C en walk-forward strict.

### 10.1 Expérience 21 — six features ajoutées au score v7

Écart depuis dernière apparition dans le pool, fréquence du type exact (rétrecie), présence plus tôt le même jour, terminaisons et collections du pool, transitions depuis le tirage pool précédent — chacune en parts normalisées, poids λ ∈ {0,05…0,35}. **Aucune ne bat la base sur B+C** (base : 6,90 % ×1,242). Le gap et today dégradent nettement ; typePool gagne en B (6,88 %) mais perd en C (6,87 % vs 6,96 %) ; term/diz/trans sont neutres à négatifs. Le score v7 contient déjà toute l'information exploitable de ces variables.

### 10.2 Expériences 22/22b — modèles appris (régression logistique)

Les poids des tiers sont choisis à la main : un modèle appris pourrait-il faire mieux ? Test honnête : entraînement SGD sur folds A+B (ou fenêtre récente de 5 000 tirages pour 22b), features = composantes séparées gagnants/machine + extras (gap, type, jour de semaine, terminaisons…), évaluation aveugle sur fold C Digital. Résultat : **LR ×1,049@5 (22) et ×0,877@5 (22b)** — les poids appris sur des fréquences colinéaires sur-apprennent le régime d'entraînement et s'effondrent hors régime, là où les tiers fixes + decay s'adaptent en continu. Les fusions LR/Bot n'égalent jamais le Bot seul en @5. **Piste fermée définitivement.**

### 10.3 Expérience 23 — courbe précision@k et features résiduelles

Précision par position du classement (Bot v7, Digital) : les slots individuels dépassent parfois ×1,30 en fold C (k=2 : ×1,303 ; k=5 : ×1,412) mais pas de façon stable d'un fold à l'autre (k=1 : ×1,244 en B, ×1,173 en C ; k=10 : ×0,934 en C) — erreur-type ≈ ±0,08× par slot : c'est du bruit, pas une zone ×1,30. Features résiduelles : pool du même jour de semaine (λ=0,1) seul candidat non-négatif (+0,03–0,04 pt sur B et C), mais le **test apparié** (expérience 23b) donne +9 coups sur 4 810 tirages, z de McNemar = 0,57 : **non significatif, rejeté**. Récence courte (hl=50) et « hot30 » dégradent.

### 10.4 Où en est le ×1,30 — honnêtement

| Segment mesuré (walk-forward) | Précision | × vs hasard |
|---|---|---|
| Digital précision@5, fold C | 6,96 % | **×1,252** |
| Digital précision@5, B+C | 6,90 % | ×1,242 |
| Digital précision@10, fold C | 6,66 % | ×1,198 |
| Ensemble (10 numéros/heure), fold C | 6,16 % | ×1,109 |
| Heures ★ sélectionnées (précision@10 jouée) | ~6,5 % | ×1,18 |

Le ×1,30 n'est **pas atteint** de façon robuste, et ce n'est pas un manque d'essais : 24 configurations de features, deux modèles appris, trois grilles de paramètres et la sélection d'heures ont tous été mesurés — le maximum stable est ×1,25 sur le top-5 Digital récent. Mathématiquement, ×1,30 exige une intensité de biais que les 16 201 tirages ne contiennent pas (le biais Digital 2024+ mesuré plafonne l'espérance du top-5 autour de ×1,24–1,25 ; le non-Digital est statistiquement au hasard, donc un ×1,30 global demanderait un ×1,7 sur Digital). Forcer ×1,30 en-sample est facile — les modèles appris le font (×0,88–1,05 en aveugle) — mais c'est exactement le piège que le walk-forward sert à éviter. Ce qui peut rapprocher du ×1,30 à l'avenir : l'accumulation de tirages si le biais persiste ou se renforce (les profils horaires se resserrent avec le temps), pas un algorithme supplémentaire sur les mêmes données. Le programme reste donc en v7, avec le meilleur avantage validé que la base autorise.

---

## 11. Backtest complet v7 (`backtest_v7.js`)

Rejeu walk-forward du moteur de production sur les 15 701 tirages scorés (après chauffe de 500), prédiction avant mise à jour, DC = max(gagnants, machine). Sélection ★ causale : profil trailing par type (rétrecissement m = 2 000), jouée seulement si l'estimation *avant* le tirage est ≥ 6,11 %.

| Sous-ensemble | n | Préc.@5 | Préc.@10 | ROI ch5 (1 ticket) | ROI ch5dc (1 ticket) | ROI roue×3 ch5dc |
|---|---|---|---|---|---|---|
| Tous | 15 701 | 6,04 % ×1,088 | 5,85 % ×1,053 | −38,6 % | −45,0 % | −44,3 % |
| Digital | 6 204 | 6,68 % ×1,202 | 6,33 % ×1,139 | −34,2 % | −31,8 % | −36,9 % |
| Non-Digital | 9 497 | 5,63 % ×1,014 | 5,54 % ×0,997 | −41,5 % | −53,6 % | −49,1 % |
| Fold C Digital (récent) | 2 639 | **6,96 % ×1,252** | 6,66 % ×1,198 | −25,7 % | −29,9 % | −35,0 % |
| Heures ★ jouées (causal) | 1 970 | 6,77 % ×1,219 | 6,48 % ×1,167 | **−12,7 %** | −20,3 % | −31,3 % |
| Heures ★, fold C | 1 676 | 6,90 % ×1,242 | 6,61 % ×1,189 | **−9,3 %** | −15,9 % | −29,6 % |

Lecture : jouer toutes les heures perd ~39–45 % des mises en espérance ; jouer seulement les heures ★ (12,5 % des tirages) réduit la perte à ~13 % (ch5) / ~9 % en période récente — toujours négatif (la table des gains restitue ~55 % au hasard), mais 3 à 4 fois moins mal. Le non-Digital est au hasard (×1,00) et le plus perdant : c'est le segment à ne pas jouer. Probabilité « ≥3 bons » en règle DC réelle (max) sur un ticket de la roue : 0,57 % par heure Digital récente (le 2,11 % de la section 7 était en comptage union gagnants∪machine, sans valeur de paiement).

---

## 12. ROI positif : scan exhaustif + cotes officielles vérifiées (expériences 24–24b)

Demande : « je veux que ce soit positif ». Réponse en trois temps : vérifier les gains réels, scanner **tous** les types de paris (y compris les paris de position PN/Turbo, jamais testés car la base conserve l'ordre de tirage des boules), puis conclure sur les chiffres.

### 12.1 Cotes officielles vérifiées — notre table DC était fausse

Pages officielles consultées le 29/12/2026 : lonaci.ci/loto_bonheur et lotobonheur.ci/distribution-des-gains. Les cotes Chance/1N–5N codées sont exactes, mais la **Double Chance paie deux cotes séparées** (gagnants / machines) : 1N 6/4, 2N 140/100, 3N 1 200/800, 4N 3 000/2 000, 5N 30 000/10 000 (×100 pour une mise de 100). Notre ancienne table codait une valeur unique = 50 % du gain normal, ce qui **surestimait les gains machine** (réellement 20 % pour Chance 5 DC) et sous-estimait les gains gagnants (60 %). **Corrigé** dans `server.js` (`PARIS_TABLE` gains/gainsM, helper `betGainDC`, règlements `/api/mes-paris` et création de pari, backtest intégré). Pour Chance+ DC, les ratios sont déduits des types exacts (ch3/ch4 : 0,6/0,4 ; ch5 : 0,6/0,2) — inférence signalée dans le code, les pages officielles ne publient que les cotes exactes DC.

Effet mesuré (expérience 24, ticket Bot top5) : le ROI ch5dc Digital récent passe de −29,9 % (ancien code) à **−42,3 %** (cotes réelles). Conséquence pratique : **la Chance 5+ sans DC est désormais le type le moins mauvais** partout (−25,7 % Digital récent, −9,3 % sur heures ★ récentes), la DC n'apporte plus rien tant les gains machine sont faibles.

### 12.2 Paris de position : un vrai biais au slot 1, mais pas de ROI positif

Les gagnants sont stockés dans l'ordre de tirage — PN (premier numéro, cote 55 → 5 500/100) et Turbo sont testables. Fréquences par slot (Digital 2024+, 4 345 tirages) : le **slot 1 a un biais propre et persistant** (χ² = 209 vs seuil ~112, corrélation split-half 0,377, meilleur numéro 44 à 1,82 % — exactement le seuil de rentabilité du PN cote 55). Mais en walk-forward, le choix du numéro PN est instable d'un régime à l'autre : argmax brut ×0,87 (fold B) / ×1,57 (fold C) ; variantes à décroissance ≤ ×1,20 en B et ≤ ×1,44 en C — toujours sous le ×1,64 requis. Meilleur ROI robuste ≈ −31 %. **PN rejeté.** Turbo 2 : 0 coup en fold B, ~0 en C — événement trop rare, **écarté**. Les formules PERM/Champ, elles, ont exactement la même espérance par franc que les paris simples : aucun gain possible de ce côté.

### 12.3 Verdict ROI

Avec les cotes officielles, **tous les types de paris ont une espérance négative** sur les données mesurées : il faudrait une précision ×1,6–1,8 selon le type (ex. 9,09 % sur 1N, 1,82 % sur PN) alors que le maximum validé est ×1,25. Le moins mauvais reste le ticket unique Chance 5+ sur heures ★ récentes (−9,3 %). Un ROI positif durable exigerait un biais environ deux fois plus fort que celui présent dans les 16 201 tirages — mathématiquement hors de portée de tout programme sur cette base, le nôtre inclus. Ce que le programme garantit désormais : des gains calculés aux **vraies cotes**, la sélection des heures qui divise la perte par ~4, et aucun chiffre inventé.

---

## 13. Classement des formules par ROI réel (expérience 25)

Scan des 17 types de paris aux cotes officielles (+ PERM 2N/3N sur 10 numéros), ticket = top-pick du Bot v7, segments Digital récent (fold C, n=2 639) et heures ★ Digital causales du fold C (n=1 565). Classement par ROI :

- **Digital récent** : ch4 −9,1 % > ch5 −25,7 % > ch4dc −26,3 % > 1n −28,3 % > PERM2N/10 −32,3 % > 1ndc −36,0 % > ch3 −38,6 % > ch3dc/ch5dc −42,3 % > 2n −45,4 % > 2ndc −53,0 % > PERM3N/10 −87,4 % > types exacts 3N/4N/5N −100 % (aucun coup sur le segment).
- **Heures ★ Digital récentes** : ch4 +28,4 % et ch4dc +1,6 % sortent positifs, mais ces cellules reposent sur ~6 événements à 30 000 FCFA (écart-type du ROI ≈ ±47 %) : **bruit d'échantillonnage, pas un avantage** — l'espérance théorique de ch4 aux probabilités mesurées reste ≈ −10 à −15 %. ch5 : −6,7 % sur ce segment.

Réponse à « quelle formule utiliser pour être positif » : aucune formule n'a une espérance positive aux cotes officielles (le seuil de rentabilité exige ×1,6–1,8 de précision, le maximum mesuré est ×1,25). La formule la moins mauvaise — celle à utiliser si l'on joue — est le **ticket unique Chance 4+ ou 5+ (sans DC), 100 FCFA, uniquement sur les heures ★ Digital** : espérance ≈ −10 %, contre −40 à −55 % en jouant tout. Pour des gains fréquents (pas positifs en espérance) : PERM 2N sur les 10 numéros paie dans 11 % des tirages pour −32 % d'espérance. Mise plate uniquement : toute martingale dégrade l'espérance par franc et augmente la ruine ; le critère de Kelly étant négatif, la seule « formule » d'espérance positive reste de ne pas jouer les heures non-★.

---

## 14. Correction d'ordre chronologique + retest des features « aujourd'hui » (expérience 26)

Audit de l'ordre de rejeu : `db.draws` est newest-first par date mais **ascendant dans la journée** ; le `reverse()` utilisé partout traitait donc 23h avant 7h le même jour (**99,8 % d'inversions intra-journée**) — fuite mineure (≤3 tirages du même jour dans un pool de milliers) qui flattait légèrement le fold C. Corrigé dans le moteur (`chronoOrder()` : tri date+heure, appliqué à `buildStatisticalState`, `backtestScore`, `walkForwardTop5`, `computeTypeProfiles`). Chiffres de référence en ordre strict : Digital fold C précision@5 **6,89 % ×1,241** (au lieu de ×1,252), B+C 6,88 % ×1,238, global inchangé (6,04 % @5). Le « +25 % » devient **+24 %** en mesure 100 % sans fuite ; les conclusions des sections précédentes sont inchangées (les expériences 21–25 utilisaient l'ancien ordre, écarts ≤0,07 pt).

Expérience 26 (dans le vrai ordre chronologique) : la feature « apparus plus tôt aujourd'hui » est **nettement anti-prédictive** (B+C 6,31 % vs base 6,88 % — les numéros déjà sortis le jour ont tendance à ne pas ressortir) ; le blend slot-1 (fréquence de 1re boule) est incohérent entre folds (λ=0,05 : B −0,01 pt, C +0,08 pt) ; la tendance 2026 nuit en fold C. **Aucune feature adoptée** — la précision reste au plateau validé, désormais mesuré sans aucune fuite d'ordre.

---

## 15. Les quatre suggestions implémentées

1. **Alertes « nouvelle heure ★ »** (`computeProfilAlertes`) : `/api/predictions/:jour` compare l'ensemble FORT courant à celui sauvegardé dans l'état d'apprentissage (`profilsForts`) ; tout type nouvellement FORT déclenche une bannière verte dans Jouer avec son estimation. Premier passage : pose de la baseline, aucune alerte parasite.
2. **Garde-fou budget journalier** : plafond éditable dans Mon Jeu (`POST /api/mes-paris/budget`, persisté dans `mes_paris.json`) ; la création de pari refuse tout dépassement (mise totale du jour + nouveau pari, PERM inclus au coût réel) avec un message explicite. Montant déjà mis aujourd'hui affiché.
3. **Backtest automatique** (`computeBacktestAuto`) : rejeu causal complet (même protocole que `backtest_v7.js`) intégré au serveur, mis en cache sur la taille de la base et recalculé dès que de nouveaux tirages arrivent ; carte dans Jouer : précision@5 globale/Digital récent, n et ROI Chance 5+ des heures ★ jouées. Valeurs vérifiées identiques au script (global ×1,088 ; Digital récent ×1,241 ; ★ jouées ROI −10,4 %).
4. **Préréglage PERM 2N/10** : type `perm2n` dans `PARIS_TABLE` (10 numéros Fusion → 45 combinaisons × mise unitaire), gain = C(hits,2) × 24 000 × mise/100, `stakeTotal` comptabilisé partout (budget, stats, nets). Aperçu Mon Jeu adapté (gain et mise totale 45× affichés). Rappel mesuré : PERM paie dans ~11 % des tirages pour une espérance de −32 % — la fréquence, pas le positif.

Vérifications : pari PERM réel créé en test (mise totale 4 500 F), second pari bloqué par le garde-fou à plafond égal — conforme. Fichiers de test nettoyés après essai.

---

## 16. Preuve reproductible (`preuve.js`)

`node preuve.js` rejoue le programme en aveugle strict (ordre chronologique vrai, prédiction avant observation) sur les 16 201 tirages, avec **témoin aléatoire négatif** passé dans le même harness et tests statistiques (z vs hasard binomial, IC 95 %).

Résultats du 29/12/2026 :
- Témoin aléatoire : ×0,972–1,006 selon le segment → le harness ne fabrique aucun avantage.
- Programme : Digital fold C **×1,241 (z=6,7)**, Digital B+C ×1,199 (z=8,5), tous tirages ×1,088 (z=6,0), heures ★ ×1,235 (z=6,3) — tous significatifs (seuil |z|=1,96), IC 95 % excluant le hasard (5,56 %).
- ROI Chance 5+ : −26,4 % (Digital récent) à −38,6 % (tous) ; heures ★ −10,4 % ; DC officielle toujours pire (−30 à −54 %).

C'est la preuve exécutable des sections 11–15 : avantage réel et mesuré, plafond ×1,24, aucun ROI positif aux cotes officielles.

---

## 17. Transformation SaaS multi-utilisateurs

Le dashboard mono-utilisateur devient une application SaaS sans changer le moteur de prédiction v7, qui reste partagé par tous les comptes.

### 17.1 Parcours et pages

- `/` : page publique de présentation, plans et inscription.
- `/login.html` : inscription/connexion avec redirection vers l'application après authentification.
- `/app.html` : application privée (ancien `public/index.html`) ; l'interface vérifie `/api/auth/me` avant tout chargement métier et redirige les visiteurs non connectés vers le login.
- `/admin.html` : administration des utilisateurs et des plans, réservée au rôle `admin`.
- URLs propres `/login`, `/app` et `/admin` également servies.

### 17.2 Comptes, sessions et isolation

- Mots de passe hachés avec `scrypt` et sel individuel dans `users.json` (fichier privé, ignoré par Git).
- Session par cookie `HttpOnly` signé HMAC-SHA256, valable 7 jours ; le secret vient de `NACI_AUTH_SECRET` ou d'un fichier local `.auth_secret` généré avec 32 octets aléatoires (jamais commité).
- Le middleware SaaS renseigne `req.user` sur les routes gardées ; les paris sont désormais lus/écrits dans `data/users/<userId>/mes_paris.json`. Deux comptes ne partagent donc ni paris, ni budget, ni bilan Mon Jeu.
- Le compte administrateur initial se bootstrappe avec `NACI_ADMIN_EMAILS` : l'e-mail configuré reçoit automatiquement le rôle `admin` à l'inscription ou à la connexion.

### 17.3 Plans et verrouillage

- **Gratuit** : prédictions, heures ★, alertes, backtest automatique, Mon Jeu et budget personnel.
- **Premium** : paires fortes (`/api/paires/:jour`), couverture (`/api/couverture/:jour`) et analyses avancées (`/api/performance`). Les comptes gratuits reçoivent un `402` explicite côté serveur et une carte verrouillée dans l'interface.
- L'activation Premium actuelle est un mode démo/configurable (`NACI_ALLOW_DEMO_PREMIUM=true`, ou tout environnement hors production). Le paiement réel reste à brancher sur un prestataire avant exploitation commerciale ; en attendant, un administrateur peut aussi changer le plan depuis `/admin.html`.
- Les opérations globales sensibles sont réservées à l'admin : entraînement Bot/NN, sauvegarde globale des prédictions, actualisation manuelle et routes `/api/admin/*`.

### 17.4 Vérification en conditions réelles

Serveur de test local démarré puis arrêté après essais :

- visiteur non connecté : `/api/predictions/1` → `401` ;
- inscription admin bootstrap → rôle `admin` ; inscription utilisateur → plan `free` ;
- prédictions authentifiées → `200` ;
- compte gratuit sur `/api/paires/1` → `402` ; après activation Premium démo, `/api/performance` → `200` ;
- pari créé côté utilisateur → visible dans son `/api/mes-paris`, absent du compte admin (1 contre 0) ;
- `/api/admin/stats` → `200` en admin, `403` en utilisateur ; `/api/admin/set-plan` repasse le compte en gratuit et le verrouillage `402` réapparaît ;
- `/api/train-nn` en utilisateur → `403` ;
- logout puis login de contrôle → OK.

Les fichiers/dossiers de test (`users.json`, `.auth_secret`, `data/users/...`) et les états de données modifiés par le démarrage du serveur ont été nettoyés/restaurés avant commit.

### 17.5 Limites assumées avant lancement commercial

Le stockage reste en JSON local, adapté à un MVP mono-instance. Avant une ouverture publique payante, il faudra migrer comptes/paris vers une base transactionnelle, ajouter un prestataire de paiement réel, des sauvegardes, une journalisation et une politique de déploiement multi-instances. Le moteur et ses mesures walk-forward (§11–§16) ne sont pas modifiés par la couche SaaS.

---

## 18. Compte par numéro de téléphone, sans OTP

Correction demandée après la première version SaaS : l'identifiant de compte n'est plus l'e-mail mais le **numéro de téléphone**, avec **aucune validation OTP/SMS**.

- L'inscription et la connexion utilisent désormais `phone` + mot de passe ; le formulaire affiche un champ `tel` (« Numéro de téléphone ») et envoie `{ phone, password }`.
- Le numéro est normalisé avant stockage et comparaison : espaces/ponctuation retirés, `00` converti en `+`, numéro ivoirien national à 10 chiffres (`07…`) converti en format international (`+22507…`). Le même numéro saisi en format national ou international correspond donc au même compte, et un doublon est refusé quel que soit le format.
- Validation souple : 8 à 15 chiffres, indicatif pays accepté (ex. `+225 07 08 12 34 56`). Aucun SMS, aucun code OTP, aucun prestataire de vérification n'est impliqué.
- Les nouveaux utilisateurs sont stockés avec un champ `phone` (plus d'`email` forcé). Par compatibilité, un ancien compte historique créé avec un e-mail reste reconnu par l'identifiant historique côté serveur, mais l'interface publique n'affiche plus que le téléphone.
- Le bootstrap administrateur se fait maintenant avec `NACI_ADMIN_PHONES` (les anciennes variables `NACI_ADMIN_EMAILS` restent acceptées pour les comptes historiques).
- L'application et `/admin.html` affichent le numéro formaté (ex. `+225 07 08 09 01 02`) au lieu d'un e-mail.

Vérifications sur serveur de test local : inscription admin en format national → rôle `admin` via `NACI_ADMIN_PHONES` ; réinscription du même numéro en format international → refus de doublon ; connexion avec l'autre format → succès ; adresse e-mail à l'inscription → erreur « numéro invalide » ; mauvais mot de passe → refus générique ; `/api/admin/users` renvoie les numéros ; prédictions après connexion par téléphone → `200`. Données de test nettoyées après essai.

Limite assumée du « sans OTP » : la possession du numéro n'est pas prouvée cryptographiquement — n'importe qui peut créer un compte avec un numéro qui n'est pas le sien, et un numéro oublié ne peut pas être récupéré par SMS. C'est le choix explicite demandé pour garder l'inscription immédiate ; un OTP pourra être ajouté plus tard sans changer le modèle de données (le champ `phone` normalisé est déjà la clé de compte).

---

## 19. Restrictions du plan Gratuit renforcées (pousser vers le Premium)

Objectif : le gratuit doit rester utile pour découvrir le moteur, mais les fonctions qui créent de la valeur quotidienne doivent basculer côté Premium. Toutes les restrictions ci-dessous sont appliquées **côté serveur** (réponse `402`), pas seulement masquées dans l'interface.

- **Prédictions du jour uniquement en Gratuit** : `/api/predictions/:jour` accepte le jour courant pour un compte gratuit ; tout autre jour (les boutons « Demain » et jours suivants de l'interface) renvoie `402`. Le Premium débloque les 7 jours affichés.
- **Plafond de 5 paris créés par jour en Gratuit** (`FREE_DAILY_BET_LIMIT = 5`) dans `POST /api/placer-pari`, compté sur les paris créés aujourd'hui (heure locale du serveur) et appliqué avant la création, après le garde-fou budget personnel existant. Le message de refus indique explicitement la limite et l'avantage Premium ; Mon Jeu affiche aussi un encadré orange rappelant la limite en gratuit.
- **Simulateur de backtest personnalisé réservé au Premium** : `POST /api/backtest` et `POST /api/backtest-custom` sont verrouillés (`requirePremium`), et l'onglet Backtest affiche une carte verrouillée aux comptes gratuits. Le **backtest automatique** intégré à l'accueil Jouer reste gratuit : c'est la vitrine qui donne envie d'aller plus loin.
- **Statistiques avancées réservées au Premium** : `/api/frequence`, `/api/distribution` et `/api/learn-state` passent en `requirePremium` (en plus des paires, couverture et performance déjà verrouillées en §17).
- La page publique et le README décrivent désormais précisément l'écart gratuit/premium (jours suivants, paris illimités, simulateur) pour que la valeur du Premium soit comprise avant même l'inscription.

Vérifications sur le serveur de l'aperçu avec le compte gratuit de test (`+225 07 00 00 00 01`) : prédictions du jour → `200` ; prédictions de demain → `402` ; `/api/backtest-custom`, `/api/frequence`, `/api/learn-state` → `402` ; 5 paris créés OK, 6ᵉ refusé avec le message de limite ; après activation Premium (démo), les prédictions de demain repassent à `200`. Le compte de test a ensuite été repassé en gratuit et ses paris de test effacés.

---

## 20. Landing page enrichie en images

La page publique (§17) gagne deux visuels générés dans la charte verte de NACI (~170 Ko chacun, servis depuis `public/images/`, `loading="lazy"` sur le second) :

- **Héro** : composition de boules de loterie vertes numérotées en studio, intégrée en deux colonnes (texte + image) avec pastilles « ★ Heures à jouer mesurées » et « Walk-forward strict ». Sur mobile, la grille repasse en une colonne.
- **Vitrine mobile** : smartphone montrant un tableau de bord d’analyse générique (étoiles ★, courbe, numéros) à côté des bénéfices concrets — heures ★, Mon Jeu borné en gratuit, transparence du backtest. Le visuel est présenté comme une illustration (`alt` explicite), pas comme une capture réelle de l’application.

Aucun chiffre marketing nouveau : les visuels accompagnent les mesures déjà documentées (§11–§16, §19). Vérification : page et images servies en `200 image/jpeg` par le serveur de l’aperçu.

---

## 21. Mode hybride Neon + JSON : les données SaaS partent en PostgreSQL

Sur proposition de l'utilisateur : Neon ne reçoit que les données SaaS — `users` (téléphone normalisé, `password_hash` scrypt, plan, rôle, `plan_expires_at`), `bets` (payload JSONB complet du pari, pour ne pas perdre les champs calculés), `budgets` (plafond quotidien + total) et `subscriptions` (statut, prestataire, période). Le moteur de prédiction reste intégralement en fichiers JSON (`lonaci_db.json`, historique, `apprentissage_state.json`, modèles NN/LSTM) : aucune refonte du moteur.

Implémentation dans `server.js` :

- Si `DATABASE_URL` est défini : un pool `pg` est ouvert au démarrage, le schéma SaaS est créé (`CREATE TABLE IF NOT EXISTS`), les utilisateurs sont chargés en cache mémoire (les vérifications de session/`requirePremium` restent synchrones), et les routes comptes/paris écrivent en PostgreSQL. `requirePremium` respecte désormais `plan_expires_at`.
- Si `DATABASE_URL` est absent ou si la connexion échoue au démarrage : repli automatique sur les fichiers JSON locaux (comportement historique inchangé, pour le développement).
- Le secret de session ne dépend plus d'un fichier en production : définir `NACI_AUTH_SECRET` (Render le génère/persiste dans les variables d’environnement).

Migration des données locales existantes (les JSON ne sont pas dans Git : la migration se lance depuis le poste où ils se trouvent) :

```bash
DATABASE_URL="postgresql://..." npm run db:migrate:dry   # comptage sans écriture
DATABASE_URL="postgresql://..." npm run db:migrate       # import users/paris/budgets/subscriptions
```

`render.yaml` décrit le service Render (`arena/06f5371b-naci`, `npm install` → `npm start`) avec les variables secrètes en `sync: false` à remplir dans le tableau de bord : `DATABASE_URL`, `NACI_AUTH_SECRET`, `NACI_ADMIN_PHONES`, `CRON_SECRET`, et `NACI_ALLOW_DEMO_PREMIUM=false` tant que le paiement réel n’est pas branché.

Vérifications effectuées dans le sandbox (sans vos identifiants Neon, qui ne doivent jamais transiter par le chat) : syntaxe serveur + script OK ; repli JSON testé en réel (login existant, inscription d'un numéro temporaire, pari créé, remise en gratuit/nettoyage ensuite) ; `npm run db:migrate:dry` compte bien 2 utilisateurs / 1 pari sur les JSON locaux au moment du test. La connexion Neon réelle reste à valider avec la `DATABASE_URL` définie dans Render. Limite assumée : les JSON du moteur restent éphémères sur un hébergeur sans disque persistant (les données SaaS Neon, elles, persistent).

---

## 22. Production Render vérifiée + cron et région alignés

Le service Render **naci-api.onrender.com** répond correctement en production : `GET /` 200, page de connexion avec le champ téléphone, `/api/status` 200 (16 208 tirages au moment du test), et prédictions sans session en 401 — le mode hybride Neon fonctionne avec les variables définies uniquement côté Render/`.env` local.

Restes à faire traités côté dépôt :

- **`render.yaml`** : le Blueprint déclare désormais `region: frankfurt` (même région que Neon, pour supprimer la latence Oregon↔Francfort) et `plan: starter` (service toujours actif, plus de sleep du free). Attention : la région ne se change pas sur un service existant — il faut recréer le service Render dans la nouvelle région, puis y redéfinir DATABASE_URL et les secrets (jamais dans le chat).
- **`.github/workflows/cron-update.yml`** : GitHub Actions appelle `GET /api/cron-update?secret=…` sur l’URL Render toutes les 15 minutes (plus déclenchement manuel), ce qui réveille un éventuel service free et force la mise à jour des tirages. Le secret reste un **secret de dépôt GitHub** (`CRON_SECRET`, même valeur que sur Render) : aucune valeur dans le code. Limite GitHub connue : les schedules ne tournent que depuis la branche par défaut, donc ce cron devient actif après fusion de la branche dans `main` (ou immédiatement en mode manuel via l’onglet Actions).

Reste hors code, dans les tableaux de bord : passer effectivement le service en Starter, le recréer à Francfort si l’on veut la région commune, ajouter le secret GitHub `CRON_SECRET`, puis brancher le paiement réel du Premium et, si souhaité, un domaine personnalisé.

---

## 23. Réinitialisation de mot de passe (sans OTP)

Avec des comptes par téléphone et aucun OTP/e-mail, une réinitialisation libre-service prouverait la possession du numéro par rien du tout : elle n’existe donc pas. Trois voies sûres sont implémentées :

- **Changement par l’utilisateur connecté** : bouton « Mot de passe » dans l’app → `POST /api/auth/change-password` vérifie le mot de passe actuel (`verifyPw`), impose 8 caractères minimum et un mot différent, puis réécrit le hash scrypt.
- **Réinitialisation par l’administrateur** : bouton « Mot de passe » par utilisateur dans `/admin.html` → `POST /api/admin/reset-password` (rôle admin requis) définit un mot de passe temporaire à transmettre à l’utilisateur par un canal sûr ; celui-ci le change ensuite via son compte.
- **Secours propriétaire** (`scripts/reset-password.js`, `npm run password:reset`) : si même l’admin est verrouillé, le script redéfinit le hash directement — dans Neon quand `DATABASE_URL` est présent, sinon dans `users.json` local. Sans argument, il génère un temporaire de 16 caractères affiché une seule fois dans le terminal.

Vérifications sur l’aperçu avec le compte de test promu admin : mauvais mot de passe actuel refusé ; changement OK puis ancien mot de passe refusé au login ; reset tenté par un non-admin → 403 ; reset admin d’un compte temporaire → connexion avec le temporaire OK ; script de secours local → connexion avec le nouveau mot de passe OK. Compte temporaire supprimé après essai, compte de test revenu à son mot de passe initial.

---

## 24. Correctif 502 Render au démarrage

Les erreurs console `502` sur toutes les API (avec `app.html` encore affichée depuis le cache du navigateur) s’expliquent par le démarrage : les tâches lourdes étaient lancées dans le callback `app.listen()`. Sur une instance Render lente, le backtest, l’auto-sauvegarde et surtout la rétro-génération des prédictions monopolisaient l’unique thread Node ; le proxy Render répondait alors `502` tant que l’event loop était bloquée.

Correctif appliqué :

- le serveur écoute immédiatement, puis les jobs lourds sont différés (`NACI_STARTUP_JOB_DELAY_MS`, 15 s par défaut) ;
- la rétro-génération devient asynchrone et cède la main au serveur entre chaque prédiction (`setImmediate`) ;
- ajout de `GET /healthz` et `healthCheckPath: /healthz` dans `render.yaml` ;
- délais explicites sur le pool Neon (`connectionTimeoutMillis`, `query_timeout`) pour ne pas retarder indéfiniment l’écoute si la base est lente à joindre.

Test local avec démarrage forcé (`NACI_STARTUP_JOB_DELAY_MS=1000`) : pendant la rétro-génération, `/healthz` et `/api/status` restent en `200` ; les endpoints signalés (`resultats-jour`, `tirages-du-jour`, `predictions`, `paires`, `semaine`, `historique`, `performance`, `paris-table`, `mes-paris`) répondent correctement (401 sans session, 200 avec session de test).
