// ═══════════════════════════════════════════════════════════
//  MOTEUR STATISTIQUE v6 — POOL DIGITAL + FREQUENCE GLOBALE
//  Valide en walk-forward strict sans fuite (amelioration13.js):
//   - tirages Digital: frequences poolées gagnants+machine (biais partage),
    //     ensemble tout-historique / depuis-2024 / decay HL=1000 tirages Digital
//   - autres tirages: frequence globale tous tirages
//  Les anciens criteres (computeCriteriaTops/convergenceScore) restent exportes
//  pour les endpoints d'analyse, mais ne pilotent plus la prediction principale.
// ═══════════════════════════════════════════════════════════

const fs = require("fs");
const path = require("path");
const { loadDB, IS_VERCEL, getDataPath } = require("./db");

const NUM_RANGE = 90;
const LEARN_PATH = getDataPath("apprentissage_state.json");

// Poids recalibres sur 15717 tirages (6 ans) — nov 2026
// terminaisons et paires = meilleurs criteres recents (17.7%, 17.5% hit rate)
// cycleOverdue et retard sous le hasard → desactives
const DEFAULT_WEIGHTS = {
  terminaisons: 30.0, paires: 30.0, markov2: 28.0, freqGlob: 27.0,
  conditionnel: 20.0, sameDayBoost: 20.0, jourAffinity: 18.0,
  antiRepet: 7.0, momentum: 5.0, freqRecent: 5.0,
  retard: 0, cycleOverdue: 0,
};

const DRAW_CATEGORIES = {
  digital: ["Digital Reveil 7h", "Digital Reveil 8h", "Digital 21h", "Digital 22h", "Digital 23h"],
  matin: ["Reveil", "La Matinale", "Premiere Heure", "Kado", "Cash", "Soutra", "Benediction"],
  midi: ["Etoile", "Emergence", "Fortune", "Privilege", "Solution", "Diamant", "Prestige"],
  aprem: ["Akwaba", "Sika", "Baraka", "Monni", "Wari", "Moaye", "Awale"],
  soir: ["Monday Special", "Lucky Tuesday", "Midweek", "Fortune Thursday", "Friday Bonanza", "National", "Espoir"],
  afterwork: ["Afterwork"],
  weekend: ["Special Weekend 1h", "Special Weekend 3h"],
};

function getCategoryForType(typeName) {
  for (const [cat, types] of Object.entries(DRAW_CATEGORIES)) {
    if (types.includes(typeName)) return cat;
  }
  return "global";
}

function loadLearnState() {
  if (!fs.existsSync(LEARN_PATH)) return {
    criteriaWeights: { ...DEFAULT_WEIGHTS },
    categoryWeights: {},
    topNPerCriteria: 15,
    lastBacktest: null,
    backtestHistory: [],
    version: 5,
  };
  const state = JSON.parse(fs.readFileSync(LEARN_PATH, "utf8"));
  if (!state.version || state.version < 4) {
    state.criteriaWeights = { ...DEFAULT_WEIGHTS };
    state.version = 5;
    state.backtestHistory = state.backtestHistory || [];
    saveLearnState(state);
  }
  if (!state.categoryWeights) state.categoryWeights = {};
  if (!state.comboPerf) state.comboPerf = { CONV: 1.0, EQ: 1.0, COND: 1.0, MARKOV: 1.0, JOUR: 1.0, NN: 0.3 };
  if (state.version < 5) state.version = 5;
  if (state.version < 6) state.version = 6;
  return state;
}

function getWeightsForType(state, typeName) {
  const cat = getCategoryForType(typeName);
  if (state.categoryWeights[cat]) {
    return state.categoryWeights[cat];
  }
  return state.criteriaWeights;
}

function saveLearnState(state) {
  try {
    fs.writeFileSync(LEARN_PATH, JSON.stringify(state, null, 2), "utf8");
  } catch (e) {
    if (!IS_VERCEL) throw e;
  }
}


// ═══ MOTEUR STATISTIQUE v6 (prediction principale) ═══
// Resultats honnetes (walk-forward, meme denominateur, amelioration13.js):
//  Digital: ~6,9% (x1,24) sur le tiers recent; Non-Digital (global): ~5,7% (x1,03)
//  Global: 6,29% (x1,13) sur les 5401 tirages recents vs 5,56% au hasard.
const STATISTICAL_MODEL = {
  digitalPrefix: "Digital",
  poolStartYear: 2024,
  decayHalfLifeDigitalDraws: 1000,
  weights: { poolAll: 1/3, pool24: 1/3, decay1000: 1/3 },
};
function isDigitalType(typeName) {
  return typeof typeName === "string" && typeName.startsWith(STATISTICAL_MODEL.digitalPrefix);
}
// Special Weekend alimente le pool Digital (donnees supplementaires du meme
// regime) mais reste predit par la frequence globale: valide en walk-forward
// (amelioration18, variante "upd"): precision@5 Digital fold B 6,83% vs 6,64%,
// fold C 6,96% vs 6,90%, sans degradation pour Special Weekend lui-meme.
function feedsDigitalPool(typeName) {
  return isDigitalType(typeName) || (typeof typeName === "string" && typeName.startsWith("Special Weekend"));
}
// Double Chance: deux chances separees (gagnants / machine), on paie le
// MEILLEUR des deux matchs — jamais leur somme (1 gagnant + 1 machine = 1).
function ticketMatchCount(ticket, draw, isDC) {
  const g = new Set((draw && draw.gagnants) || []);
  const m = new Set((draw && draw.machine) || []);
  let hg = 0, hm = 0;
  for (const n of ticket) { if (g.has(n)) hg++; else if (m.has(n)) hm++; }
  return isDC ? Math.max(hg, hm) : hg;
}
// Ordre chronologique vrai des tirages. db.draws est newest-first par date
// mais ASCENDANT dans la journee: un simple reverse donnait 23h avant 7h
// (99,8% d'inversions intra-journee mesurees, amelioration26) — fuite
// mineure dans les rejeux walk-forward. On trie par (date, heure de jeu).
function heureOfType(typeName) {
  const m = (typeName || "").match(/(\d+)h/g);
  return m ? parseInt(m[m.length - 1], 10) : 12;
}
function dateSortKey(s) {
  const p = (s || "").match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return p ? (+p[3]) * 10000 + (+p[2]) * 100 + (+p[1]) : 0;
}
function chronoOrder(draws) {
  const idx = draws.map((_, i) => i);
  idx.sort((a, b) => {
    const ka = dateSortKey(draws[a].date), kb = dateSortKey(draws[b].date);
    if (ka !== kb) return ka - kb;
    const ha = heureOfType(draws[a].type), hb = heureOfType(draws[b].type);
    if (ha !== hb) return ha - hb;
    return b - a;
  });
  return idx;
}
function drawYear(d) {
  const p = (d.date || "").match(/(\d{4})/);
  return p ? parseInt(p[1], 10) : 0;
}
function newStatisticalState() {
  return {
    gC: Array(NUM_RANGE + 1).fill(0), gD: 0,
    poolAll: Array(NUM_RANGE + 1).fill(0), poolAllTot: 0,
    pool24: Array(NUM_RANGE + 1).fill(0), pool24Tot: 0,
    decW: Array(NUM_RANGE + 1).fill(0), decSum: 0,
    decF: Math.pow(0.5, 1 / STATISTICAL_MODEL.decayHalfLifeDigitalDraws),
  };
}
function updateStatisticalState(st, d) {
  if (!d || !Array.isArray(d.gagnants)) return;
  for (const n of d.gagnants) st.gC[n]++;
  st.gD++;
  if (!feedsDigitalPool(d.type)) return;
  for (let n = 1; n <= NUM_RANGE; n++) st.decW[n] *= st.decF;
  st.decSum *= st.decF;
  const inPool24 = drawYear(d) >= STATISTICAL_MODEL.poolStartYear;
  for (const n of d.gagnants) {
    st.poolAll[n]++; st.poolAllTot++; st.decW[n]++; st.decSum++;
    if (inPool24) { st.pool24[n]++; st.pool24Tot++; }
  }
  if (Array.isArray(d.machine)) for (const n of d.machine) {
    st.poolAll[n]++; st.poolAllTot++; st.decW[n]++; st.decSum++;
    if (inPool24) { st.pool24[n]++; st.pool24Tot++; }
  }
}
function buildStatisticalState(draws) {
  const st = newStatisticalState();
  for (const i of chronoOrder(draws)) updateStatisticalState(st, draws[i]);
  return st;
}
function statisticalScoresFromState(st, typeFilter) {
  const scores = Array(NUM_RANGE + 1).fill(0);
  if (typeFilter && isDigitalType(typeFilter)) {
    const w = STATISTICAL_MODEL.weights;
    for (let n = 1; n <= NUM_RANGE; n++) {
      scores[n] = w.poolAll * (st.poolAllTot ? st.poolAll[n] / st.poolAllTot : 0)
                + w.pool24 * (st.pool24Tot ? st.pool24[n] / st.pool24Tot : 0)
                + w.decay1000 * (st.decSum ? st.decW[n] / st.decSum : 0);
    }
  } else {
    for (let n = 1; n <= NUM_RANGE; n++) scores[n] = st.gD ? st.gC[n] / (5 * st.gD) : 0;
  }
  return scores;
}
function rankedFromScores(scores, mode) {
  const ranked = [];
  for (let n = 1; n <= NUM_RANGE; n++) ranked.push({ num: n, raw: scores[n] });
  ranked.sort((a, b) => (b.raw - a.raw) || (a.num - b.num));
  return ranked.map(r => ({ num: r.num, score: +(r.raw * 1000).toFixed(2), votes: 0, criteria: [mode] }));
}
function statisticalRanked(draws, typeFilter) {
  const st = buildStatisticalState(draws);
  const mode = (typeFilter && isDigitalType(typeFilter)) ? "POOL_DIGITAL" : "GLOBAL";
  return rankedFromScores(statisticalScoresFromState(st, typeFilter), mode);
}
function top5SetFromScores(scores) {
  const best = [];
  for (let n = 1; n <= NUM_RANGE; n++) {
    const s = scores[n];
    if (best.length < 5) best.push([s, n]);
    else {
      let mi = 0;
      for (let j = 1; j < 5; j++) if (best[j][0] < best[mi][0]) mi = j;
      if (s > best[mi][0]) best[mi] = [s, n];
    }
  }
  return new Set(best.map(b => b[1]));
}

// ═══ CRITERES DE SCORING INDEPENDANTS ═══
// todayDraws: tirages deja sortis aujourd'hui (pour correlation intra-journee)
function computeCriteriaTops(filtered, allDraws, topN, jourSemaine, todayDraws) {
  if (filtered.length < 20) return null;

  const freq = Array(NUM_RANGE + 1).fill(0);
  const freqR = Array(NUM_RANGE + 1).fill(0);
  const lastSeen = Array(NUM_RANGE + 1).fill(filtered.length);
  const mom = Array(NUM_RANGE + 1).fill(0);

  for (const d of filtered) for (const n of d.gagnants) freq[n]++;
  for (const d of filtered.slice(0, 30)) for (const n of d.gagnants) freqR[n]++;
  for (let idx = 0; idx < filtered.length; idx++)
    for (const n of filtered[idx].gagnants) if (lastSeen[n] === filtered.length) lastSeen[n] = idx;
  for (const d of filtered.slice(0, 15)) for (const n of d.gagnants) mom[n]++;

  // Cycles
  const positions = {};
  for (let i = 1; i <= NUM_RANGE; i++) positions[i] = [];
  for (let idx = 0; idx < filtered.length; idx++)
    for (const n of filtered[idx].gagnants) positions[n].push(idx);
  const overdueRatio = Array(NUM_RANGE + 1).fill(0);
  for (let i = 1; i <= NUM_RANGE; i++) {
    const gaps = [];
    for (let j = 1; j < positions[i].length; j++) gaps.push(positions[i][j] - positions[i][j - 1]);
    if (gaps.length >= 3) {
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      overdueRatio[i] = lastSeen[i] / avg;
    }
  }

  // Markov ordre 2
  const markov = Array(NUM_RANGE + 1).fill(0);
  if (filtered.length > 2) {
    const l1 = new Set(filtered[0].gagnants);
    const l2 = new Set(filtered[1].gagnants);
    for (let idx = 2; idx < filtered.length; idx++) {
      const m1 = filtered[idx].gagnants.some(n => l1.has(n));
      const m2 = filtered[idx].gagnants.some(n => l2.has(n));
      if (m1 || m2) for (const n of filtered[idx - 1].gagnants) markov[n] += (m1 && m2 ? 2 : 1);
    }
  }

  // Paires
  const pairBoost = Array(NUM_RANGE + 1).fill(0);
  const paires = {};
  for (const d of filtered.slice(0, 200)) {
    const s = [...d.gagnants].sort((a, b) => a - b);
    for (let i = 0; i < s.length; i++)
      for (let j = i + 1; j < s.length; j++) {
        const k = `${s[i]}-${s[j]}`;
        paires[k] = (paires[k] || 0) + 1;
      }
  }
  for (const [k, c] of Object.entries(paires).sort((a, b) => b[1] - a[1]).slice(0, 50)) {
    const [a, b] = k.split("-").map(Number);
    pairBoost[a] += c;
    pairBoost[b] += c;
  }

  // Jour affinity
  const jourFreq = Array(NUM_RANGE + 1).fill(0);
  if (jourSemaine !== undefined && jourSemaine !== null) {
    for (const d of allDraws) {
      const parts = d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/);
      if (!parts) continue;
      const dt = new Date(parseInt(parts[3]), parseInt(parts[2]) - 1, parseInt(parts[1]));
      if (dt.getDay() === jourSemaine) for (const n of d.gagnants) jourFreq[n]++;
    }
  }

  // Terminaisons chaudes
  const termFreq = Array(10).fill(0);
  const termFreqR = Array(10).fill(0);
  for (const d of filtered) for (const n of d.gagnants) termFreq[n % 10]++;
  for (const d of filtered.slice(0, 30)) for (const n of d.gagnants) termFreqR[n % 10]++;
  const termScores = termFreq.map((f, i) => ({ term: i, score: f * 0.3 + termFreqR[i] * 0.7 }));
  termScores.sort((a, b) => b.score - a.score);
  const termBoost = Array(NUM_RANGE + 1).fill(0);
  const hotTerms = new Set(termScores.slice(0, 5).map(t => t.term));
  for (let i = 1; i <= NUM_RANGE; i++) if (hotTerms.has(i % 10)) termBoost[i] = freq[i];

  // ═══ PROBABILITES CONDITIONNELLES (nouveau critere v4) ═══
  const condScore = Array(NUM_RANGE + 1).fill(0);
  const lastDraw = filtered[0] ? filtered[0].gagnants : [];
  const lastDrawSet = new Set(lastDraw);

  // Cond 1: voisins du tirage precedent (+/-1 a +/-3)
  for (let idx = 1; idx < Math.min(filtered.length, 100); idx++) {
    for (const n of filtered[idx - 1].gagnants) {
      for (const p of filtered[idx].gagnants) {
        const diff = Math.abs(n - p);
        if (diff >= 1 && diff <= 3) condScore[n] += 1;
      }
    }
  }

  // Cond 2: meme terminaison que dernier tirage
  const lastTerms = new Set(lastDraw.map(n => n % 10));
  for (let i = 1; i <= NUM_RANGE; i++) if (lastTerms.has(i % 10)) condScore[i] += 3;

  // Cond 3: dizaines chaudes recentes
  const hotDiz = new Set();
  for (let n = 1; n <= NUM_RANGE; n++) if (freqR[n] >= 3) hotDiz.add(Math.floor((n - 1) / 10));
  for (let n = 1; n <= NUM_RANGE; n++) if (hotDiz.has(Math.floor((n - 1) / 10))) condScore[n] += 2;

  // Cond 4: pas dans dernier tirage (anti-repetition)
  for (const n of lastDraw) condScore[n] -= 5;

  // Cond 5: cycle conforme (0.8x a 2.0x du cycle moyen)
  for (let n = 1; n <= NUM_RANGE; n++) {
    if (overdueRatio[n] >= 0.8 && overdueRatio[n] <= 2.0) condScore[n] += 4;
  }

  // Cond 6: boost frequence recente dans le score conditionnel
  for (let n = 1; n <= NUM_RANGE; n++) condScore[n] += freqR[n] * 2;

  // ═══ SAME-DAY BOOST (correlation intra-journee ~19.75%) ═══
  const sameDayScore = Array(NUM_RANGE + 1).fill(0);
  if (todayDraws && todayDraws.length > 0) {
    // Frequence historique: quels numeros suivent les numeros du jour
    const todayNums = new Set(todayDraws.flatMap(d => d.gagnants));
    // Boost direct: numeros deja sortis aujourd'hui
    for (const n of todayNums) sameDayScore[n] += 5;
    // Boost voisins +/-2 des numeros du jour
    for (const n of todayNums) {
      for (let delta = -2; delta <= 2; delta++) {
        const v = n + delta;
        if (v >= 1 && v <= NUM_RANGE && !todayNums.has(v)) sameDayScore[v] += 2;
      }
    }
    // Boost par co-occurrence historique: si un numero sort souvent le meme jour qu'un des numeros du jour
    for (const d of allDraws.slice(0, 500)) {
      const dNums = new Set(d.gagnants);
      const overlap = [...todayNums].filter(n => dNums.has(n)).length;
      if (overlap >= 1) {
        for (const n of d.gagnants) {
          if (!todayNums.has(n)) sameDayScore[n] += overlap;
        }
      }
    }
  }

  const rank = (arr) => [...Array(NUM_RANGE)].map((_, i) => ({ n: i + 1, v: arr[i + 1] })).sort((a, b) => b.v - a.v).slice(0, topN).map(x => x.n);

  return {
    freqGlob: rank(freq),
    freqRecent: rank(freqR),
    cycleOverdue: rank(overdueRatio),
    momentum: rank(mom),
    retard: rank(lastSeen),
    markov2: rank(markov),
    paires: rank(pairBoost),
    terminaisons: rank(termBoost),
    conditionnel: rank(condScore),
    sameDayBoost: (todayDraws && todayDraws.length > 0) ? rank(sameDayScore) : null,
    jourAffinity: jourFreq.some(v => v > 0) ? rank(jourFreq) : null,
    lastDrawNums: lastDrawSet,
    _raw: { freq, freqR, overdueRatio, momentum: mom, lastSeen, markov, pairBoost, jourFreq, termBoost, condScore, sameDayScore },
  };
}

// ═══ SCORING PAR CONVERGENCE ═══
function convergenceScore(tops, weights) {
  const scores = Array(NUM_RANGE + 1).fill(0);
  const votes = Array(NUM_RANGE + 1).fill(0);
  const inCriteria = {};
  for (let i = 1; i <= NUM_RANGE; i++) inCriteria[i] = [];

  for (const [critere, topList] of Object.entries(tops)) {
    if (!topList || critere.startsWith("_") || critere === "lastDrawNums") continue;
    const w = critere in weights ? weights[critere] : 10;
    if (w <= 0) continue;
    for (let rank = 0; rank < topList.length; rank++) {
      const n = topList[rank];
      const rankBonus = 1 - rank / topList.length;
      scores[n] += w * rankBonus;
      votes[n]++;
      inCriteria[n].push(critere);
    }
  }

  // Anti-repetition
  if (tops.lastDrawNums) {
    for (const n of tops.lastDrawNums) scores[n] -= (weights.antiRepet || 7);
  }

  // Bonus de convergence multiplicatif
  for (let i = 1; i <= NUM_RANGE; i++) {
    if (votes[i] >= 5) scores[i] *= 1.6;
    else if (votes[i] >= 4) scores[i] *= 1.4;
    else if (votes[i] >= 3) scores[i] *= 1.2;
    else if (votes[i] >= 2) scores[i] *= 1.05;
    else scores[i] *= 0.6;
  }

  // Bonus impair (les impairs gagnent plus souvent — prouve par backtest)
  for (let i = 1; i <= NUM_RANGE; i++) {
    if (i % 2 === 1) scores[i] *= 1.03;
  }

  const ranked = [];
  for (let i = 1; i <= NUM_RANGE; i++) {
    ranked.push({ num: i, score: +scores[i].toFixed(2), votes: votes[i], criteria: inCriteria[i] });
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked;
}

// ═══ WALK-FORWARD LEARNING v5 ═══
// startWeights: poids de depart (poids actuels appris, pas DEFAULT_WEIGHTS)
function walkForwardLearn(draws, blockSize, nBlocks, startWeights) {
  blockSize = blockSize || 200;
  nBlocks = nBlocks || 5;
  const TOP_N = 15;
  let weights = { ...(startWeights || DEFAULT_WEIGHTS) };
  const criteriaSucc = {};
  const criteriaFail = {};

  for (let block = 0; block < nBlocks; block++) {
    const start = block * blockSize;
    const end = Math.min(start + blockSize, draws.length - 100);
    if (start >= draws.length - 100) break;

    for (const k of Object.keys(weights)) { criteriaSucc[k] = 0; criteriaFail[k] = 0; }

    for (let i = start; i < end; i++) {
      const target = draws[i];
      const hist = draws.slice(i + 1);
      const filt = hist.filter(d => d.type === target.type);
      if (filt.length < 20) continue;

      const parts = target.date.match(/(\d{2})\/(\d{2})\/(\d{4})/);
      let jour = null;
      if (parts) { const dt = new Date(parseInt(parts[3]), parseInt(parts[2]) - 1, parseInt(parts[1])); jour = dt.getDay(); }

      const tops = computeCriteriaTops(filt, hist, TOP_N, jour);
      if (!tops) continue;

      for (const n of target.gagnants) {
        for (const [critere, topList] of Object.entries(tops)) {
          if (!topList || critere.startsWith("_") || critere === "lastDrawNums") continue;
          if (topList.includes(n)) criteriaSucc[critere] = (criteriaSucc[critere] || 0) + 1;
          else criteriaFail[critere] = (criteriaFail[critere] || 0) + 1;
        }
      }
    }

    for (const k of Object.keys(weights)) {
      if (k === "antiRepet") continue;
      const succ = criteriaSucc[k] || 0;
      const fail = criteriaFail[k] || 0;
      const total = succ + fail;
      if (total === 0) continue;
      const rate = succ / total;
      const baseline = TOP_N / NUM_RANGE;
      const lift = rate / baseline;
      weights[k] = Math.max(3, Math.min(30, weights[k] + (lift - 1) * 2.5));
    }
  }

  return weights;
}

// ═══ BACKTEST SCORING v6 (modele statistique, sans les anciens poids) ═══
// Une seule passe chronologique incrementale: predit les nTest tirages les plus
// recents en n'utilisant que leur passe (aucune fuite). Retourne hits/numeros.
function backtestScore(draws, weights, nTest) {
  nTest = nTest || 300;
  if (!draws || draws.length < 600) return 0;
  const st = newStatisticalState();
  const order = chronoOrder(draws);
  let hits = 0, total = 0, processed = 0;
  for (let p = 0; p < order.length; p++) {
    const target = draws[order[p]];
    if (p >= order.length - nTest && processed >= 500 && target && Array.isArray(target.gagnants)) {
      const top = top5SetFromScores(statisticalScoresFromState(st, target.type));
      for (const n of target.gagnants) { total++; if (top.has(n)) hits++; }
    }
    updateStatisticalState(st, target);
    processed++;
  }
  return total > 0 ? hits / total : 0;
}

// Top5 walk-forward pour TOUS les tirages en une passe chronologique (index = meme ordre que draws, newest-first).
function walkForwardTop5(draws) {
  const out = new Array(draws.length).fill(null);
  const st = newStatisticalState();
  let processed = 0;
  for (const idx of chronoOrder(draws)) {
    if (processed >= 500 && draws[idx] && Array.isArray(draws[idx].gagnants)) {
      const scores = statisticalScoresFromState(st, draws[idx].type);
      out[idx] = [...Array(NUM_RANGE)].map((_, k) => k + 1)
        .sort((a, b) => (scores[b] - scores[a]) || (a - b)).slice(0, 5);
    }
    updateStatisticalState(st, draws[idx]);
    processed++;
  }
  return out;
}

// ═══ PROFILS PAR TYPE (avantage mesure, selection des heures a jouer) ═══
// Rejeu walk-forward stricte (predire avant mise a jour, 500 tirages de chauffe)
// accumulant precision@5/@10 par type de tirage. L'estimation "est" retrecit
// chaque type vers la precision globale (m=2000 slots) pour ne pas sur-jouer
// les petits effectifs. Seuils: FORT si est >= 6,11% (chance 5,56% x1,10,
// l'objectif historique), MODERE si >= 5,80%, sinon FAIBLE.
// Valide (amelioration17/18): jouer seulement les heures FORTES monte la
// precision@10 jouee a ~6,5-6,6% (x1,18) contre x1,05 en jouant partout.
const PROFIL_SEUIL_FORT = 0.0611, PROFIL_SEUIL_MODERE = 0.058, PROFIL_SHRINK_M = 2000;
let _profilesCache = null;
function computeTypeProfiles(draws) {
  if (!draws || draws.length === 0) return { global: { n: 0, prec5: 0, prec10: 0 }, types: {} };
  const key = draws.length + "|" + (draws[0].date || "") + "|" + (draws[0].type || "");
  if (_profilesCache && _profilesCache.key === key) return _profilesCache.value;
  const st = newStatisticalState();
  const types = {};
  let gN = 0, gH5 = 0, gH10 = 0, processed = 0;
  for (const idx of chronoOrder(draws)) {
    const d = draws[idx];
    if (processed >= 500 && d && Array.isArray(d.gagnants)) {
      const scores = statisticalScoresFromState(st, d.type);
      const order = [...Array(NUM_RANGE)].map((_, k) => k + 1).sort((a, b) => (scores[b] - scores[a]) || (a - b));
      const s5 = new Set(order.slice(0, 5)), s10 = new Set(order.slice(0, 10));
      let h5 = 0, h10 = 0;
      for (const n of d.gagnants) { if (s5.has(n)) h5++; if (s10.has(n)) h10++; }
      const pt = types[d.type] = types[d.type] || { n: 0, h5: 0, h10: 0 };
      pt.n++; pt.h5 += h5; pt.h10 += h10;
      gN++; gH5 += h5; gH10 += h10;
    }
    updateStatisticalState(st, d);
    processed++;
  }
  const globalPrec10 = gN ? gH10 / (10 * gN) : 5 / NUM_RANGE;
  const out = {
    global: { n: gN, prec5: +(gN ? gH5 / (5 * gN) : 0).toFixed(4), prec10: +globalPrec10.toFixed(4) },
    seuils: { fort: PROFIL_SEUIL_FORT, modere: PROFIL_SEUIL_MODERE },
    types: {},
  };
  for (const t in types) {
    const pt = types[t];
    const prec10 = pt.h10 / (10 * pt.n);
    const est = (pt.h10 + PROFIL_SHRINK_M * globalPrec10) / (10 * pt.n + PROFIL_SHRINK_M);
    out.types[t] = {
      n: pt.n,
      prec5: +(pt.h5 / (5 * pt.n)).toFixed(4),
      prec10: +prec10.toFixed(4),
      est: +est.toFixed(4),
      niveau: est >= PROFIL_SEUIL_FORT ? "fort" : est >= PROFIL_SEUIL_MODERE ? "modere" : "faible",
    };
  }
  _profilesCache = { key, value: out };
  return out;
}

// ═══ FUSION 10 NUMEROS (Bot + NN + LSTM) ═══
// Une seule liste de 10 numeros par tirage/heure, sources confondues.
// Fusion par PROBABILITES normalisees: chaque source est convertie en parts
// sommant a 1 (poids renormalises selon les sources disponibles). Les
// probabilites NN/LSTM sont quasi plates (etendues mesurees sur 1860 tirages:
// NN 0,340-0,352, LSTM 0,375-0,415 — amelioration14_fusion10.js), donc elles
// ne departagent que les numeros proches et le rendement est preserve:
// precision par numero propose 6,11% (x1,100) en fusion 50/25/25, contre
// x1,058 pour l'union des trois top-5 separes (~13,9 numeros distincts).
// La fusion par rangs, elle, degrade le rendement (x1,05 a x1,09): rejetee.
const FUSION10_WEIGHTS = { bot: 0.50, nn: 0.25, lstm: 0.25 };

function sharesFromBotArray(botScores) {
  let s = 0;
  for (let n = 1; n <= NUM_RANGE; n++) s += Math.max(0, botScores[n] || 0);
  const out = Array(NUM_RANGE + 1).fill(0);
  if (s > 0) for (let n = 1; n <= NUM_RANGE; n++) out[n] = Math.max(0, botScores[n] || 0) / s;
  return out;
}
function sharesFromScoreList(list) {
  const out = Array(NUM_RANGE + 1).fill(0);
  if (!Array.isArray(list) || list.length === 0) return null;
  let s = 0;
  for (const x of list) { const v = Math.max(0, x.prob || 0); if (x.num >= 1 && x.num <= NUM_RANGE) { out[x.num] = v; s += v; } }
  if (s <= 0) return null;
  for (let n = 1; n <= NUM_RANGE; n++) out[n] /= s;
  return out;
}
function ranksFromShares(shares) {
  const order = [...Array(NUM_RANGE)].map((_, i) => i + 1).sort((a, b) => (shares[b] - shares[a]) || (a - b));
  const r = Array(NUM_RANGE + 1).fill(0);
  order.forEach((n, pos) => { r[n] = pos + 1; });
  return r;
}
function fusionRanking10(botScores, nnScores, lstmScores, weights) {
  const W = weights || FUSION10_WEIGHTS;
  const botShares = sharesFromBotArray(botScores);
  const nnShares = sharesFromScoreList(nnScores);
  const lstmShares = sharesFromScoreList(lstmScores);
  const avail = { bot: true, nn: !!nnShares, lstm: !!lstmShares };
  const wSum = (avail.bot ? W.bot : 0) + (avail.nn ? W.nn : 0) + (avail.lstm ? W.lstm : 0);
  const used = {
    bot: avail.bot ? W.bot / wSum : 0,
    nn: avail.nn ? W.nn / wSum : 0,
    lstm: avail.lstm ? W.lstm / wSum : 0,
  };
  const rBot = ranksFromShares(botShares);
  const rNN = nnShares ? ranksFromShares(nnShares) : Array(NUM_RANGE + 1).fill(0);
  const rLSTM = lstmShares ? ranksFromShares(lstmShares) : Array(NUM_RANGE + 1).fill(0);
  const combined = Array(NUM_RANGE + 1).fill(0);
  for (let n = 1; n <= NUM_RANGE; n++) {
    combined[n] = used.bot * botShares[n]
      + (nnShares ? used.nn * nnShares[n] : 0)
      + (lstmShares ? used.lstm * lstmShares[n] : 0);
  }
  const order = [...Array(NUM_RANGE)].map((_, i) => i + 1)
    .sort((a, b) => (combined[b] - combined[a]) || (a - b));
  const ranked = order.slice(0, 10).map(n => {
    const sources = [];
    if (rBot[n] <= 10) sources.push("BOT");
    if (avail.nn && rNN[n] <= 10) sources.push("NN");
    if (avail.lstm && rLSTM[n] <= 10) sources.push("LSTM");
    return {
      num: n,
      score: +(combined[n] * 100).toFixed(3),
      ranks: { bot: rBot[n] || null, nn: avail.nn ? rNN[n] : null, lstm: avail.lstm ? rLSTM[n] : null },
      sources,
    };
  });
  return { ranked, weightsUsed: used };
}
// Tickets construits depuis les 10 numeros classes (objectif: au moins
// un ticket avec >=3 bons numeros). Roue "core": les meilleurs numeros sont
// communs a tous les tickets, les autres tournent. Valide en walk-forward
// (amelioration15/16, 15 701 tirages): la roue core3 multiplie x2,5 la
// probabilite d'au moins un ticket >=3 vs un ticket unique (gagnants:
// 0,27% vs 0,11%; gagnants ∪ machine: 2,11% vs 0,81%), pour 3x le cout.
function buildTicketWheels(rankedNums) {
  const n = rankedNums;
  const sortAsc = (t) => [...t].sort((a, b) => a - b);
  return {
    tickets2: [sortAsc(n.slice(0, 5)), sortAsc(n.slice(5, 10))],
    tickets3: [
      sortAsc([n[0], n[1], n[2], n[3], n[4]]),
      sortAsc([n[0], n[1], n[2], n[5], n[6]]),
      sortAsc([n[0], n[1], n[2], n[7], n[8]]),
    ],
    tickets6: [n[4], n[5], n[6], n[7], n[8], n[9]].map(x => sortAsc([n[0], n[1], n[2], n[3], x])),
  };
}
function predictFusion10(draws, typeFilter, nnScores, lstmScores, weights) {
  if (!draws || draws.length < 500) return null;
  const st = buildStatisticalState(draws);
  const botScores = statisticalScoresFromState(st, typeFilter);
  const { ranked, weightsUsed } = fusionRanking10(botScores, nnScores, lstmScores, weights);
  const nums = ranked.map(r => r.num);
  const wheels = buildTicketWheels(nums);
  return {
    nums, // ordre de classement: meilleur d'abord (Mon Jeu prend les pick premiers)
    numsSorted: [...nums].sort((a, b) => a - b),
    ranked,
    tickets2: wheels.tickets2,
    tickets3: wheels.tickets3,
    tickets6: wheels.tickets6,
    weightsUsed,
    mode: (typeFilter && isDigitalType(typeFilter)) ? "POOL_DIGITAL" : "GLOBAL",
    model: "FUSION10_v1",
  };
}

// ═══ PREDICTION v6 (moteur statistique) ═══
// combos[0] = top5 statistique PUR (sans ajustement de somme/parite qui
// degradent le hit-rate par numero). Les scores NN, s'ils sont fournis,
// sont proposes en combo separe et ne diluent plus le combo principal.
function predictConvergence(draws, typeFilter, jourSemaine, todayDraws, nnScores) {
  if (!draws || draws.length < 500) return null;
  const filtered = typeFilter ? draws.filter(d => d.type === typeFilter) : draws;
  if (typeFilter && filtered.length === 0) return null;

  const st = buildStatisticalState(draws);
  const mode = (typeFilter && isDigitalType(typeFilter)) ? "POOL_DIGITAL" : "GLOBAL";
  const ranked = rankedFromScores(statisticalScoresFromState(st, typeFilter), mode);
  const top5 = ranked.slice(0, 5).map(r => r.num);

  const nnTop5 = (nnScores && nnScores.length >= 5) ? nnScores.slice(0, 5).map(s => s.num) : [];
  const commonNums = top5.filter(n => nnTop5.includes(n));

  const combos = [];
  combos.push({
    key: "SUPER", nom: "SUPER COMBO v6 (statistique)",
    nums: [...top5].sort((a, b) => a - b),
    confiance: "MAXIMALE", isSuper: true,
    classicTop5: top5, nnTop5, commonNums,
    detail: ranked.slice(0, 5).map(r => "N" + r.num + "(" + (r.score / 10).toFixed(2) + "%)").join(", "),
  });

  const evens = ranked.filter(r => r.num % 2 === 0).slice(0, 2).map(r => r.num);
  const odds = ranked.filter(r => r.num % 2 === 1).slice(0, 3).map(r => r.num);
  if (evens.length === 2 && odds.length === 3) {
    combos.push({
      key: "EQ", nom: "SUPER EQ (2P+3I)",
      nums: [...evens, ...odds].sort((a, b) => a - b),
      confiance: "HAUTE",
    });
  }
  combos.push({
    key: "RESERVE", nom: "RESERVE (rangs 6-10)",
    nums: ranked.slice(5, 10).map(r => r.num).sort((a, b) => a - b),
    confiance: "MOYENNE",
    detail: ranked.slice(5, 10).map(r => "N" + r.num).join(", "),
  });
  if (nnTop5.length === 5) {
    combos.push({
      key: "NN", nom: "IA - RESEAU NEURONAL",
      nums: [...nnTop5].sort((a, b) => a - b),
      confiance: "IA",
    });
  }

  const state = loadLearnState();
  return {
    top20: ranked.slice(0, 20),
    combos,
    nbTirages: filtered.length,
    dernier: filtered[0] || draws[0],
    weights: state.criteriaWeights,
    mode,
    model: "STATISTICAL_v6",
    poolStats: {
      tiragesGlobal: st.gD,
      slotsPoolDigital: st.poolAllTot,
      slotsPoolDigital2024: st.pool24Tot,
    },
  };
}

// ═══ LEARN AND ADAPT v6 (validation du modele statistique) ═══
// Le modele v6 n'a pas de poids libres a apprendre: on mesure son backtest
// walk-forward sur les 300 derniers tirages et on journalise la performance.
function learnAndAdapt() {
  const db = loadDB();
  if (db.draws.length < 500) return null;
  const state = loadLearnState();
  const score = backtestScore(db.draws, state.criteriaWeights, 300);
  const base = 5 / NUM_RANGE;
  console.log("[LEARN v6] Modele statistique (pool Digital + global) - backtest 300 tirages: "
    + (score * 100).toFixed(2) + "% (x" + (score / base).toFixed(2) + " vs hasard "
    + (base * 100).toFixed(2) + "%)");

  state.lastBacktest = new Date().toISOString();
  state.backtestHistory = state.backtestHistory || [];
  state.backtestHistory.push({ date: state.lastBacktest, model: "STATISTICAL_v6", score, nTest: 300 });
  if (state.backtestHistory.length > 50) state.backtestHistory = state.backtestHistory.slice(-50);
  state.performanceLog = state.performanceLog || [];
  state.performanceLog.push({ date: state.lastBacktest, globalScore: score, model: "STATISTICAL_v6", trainedOn: db.draws.length });
  if (state.performanceLog.length > 100) state.performanceLog = state.performanceLog.slice(-100);
  state.version = 6;
  state.model = "STATISTICAL_v6";
  state.trainedOn = db.draws.length;
  state.trainedPeriod = db.draws[db.draws.length - 1]?.date + " - " + db.draws[0]?.date;
  saveLearnState(state);
  return state;
}

module.exports = {
  loadLearnState, saveLearnState, getWeightsForType,
  computeCriteriaTops, convergenceScore, backtestScore,
  walkForwardLearn, predictConvergence, learnAndAdapt,
  statisticalRanked, walkForwardTop5, predictFusion10, fusionRanking10, buildTicketWheels, FUSION10_WEIGHTS,
  computeTypeProfiles, ticketMatchCount, feedsDigitalPool, chronoOrder,
  isDigitalType, STATISTICAL_MODEL,
  newStatisticalState, updateStatisticalState, statisticalScoresFromState,
  DEFAULT_WEIGHTS, DRAW_CATEGORIES, getCategoryForType,
};
