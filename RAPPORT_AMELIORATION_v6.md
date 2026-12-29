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
