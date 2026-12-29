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
