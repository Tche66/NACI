// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 5 — Recherche shrinkage (2 phases honnetes)
//  Phase 1: tuning sur OLD (index >= split), choisit meilleur alpha
//  Phase 2: test sur NEW (index < split), out-of-sample strict
//  Modele: p_type(n) shrinke vers prior global
//    score(n) = typeCount[n] + alpha * (globalCount[n]/globalTotal)*typeTotal
//  + option decay recency (poids exponentiel sur tirages recents du type)
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const NUM = 90;
const draws = db.draws;
const N = draws.length;
const BASE = 5 / NUM;
function jourDe(d) { const p = d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/); return new Date(+p[3], +p[2] - 1, +p[1]).getDay(); }
const types = [...new Set(draws.map(d => d.type))];

const SPLIT = Math.floor(N * 0.4); // 40% les plus anciens = tuning, 60% recents = test
const MINHIST = 50;

function top5of(scores) { return [...Array(NUM)].map((_, i) => ({ n: i + 1, s: scores[i + 1] })).sort((a, b) => b.s - a.s).slice(0, 5).map(x => x.n); }

// Modele: shrinkage + decay
// counts type: typeCount[t] = array; on peut aussi stocker un ring de poids recents
// Pour decay simple, on maintient typeW[t][n] = somme de poids recents
// A chaque ajout d'un tirage de type t, on decay tous les poids existants (*decayFactor) puis +1 par numero.
// Attention: decay seulement sur le type t, pas les autres.

function runPhase(tuning, alphas, decays, split) {
  const typeCount = {}; const typeW = {}; const typeDraws = {};
  for (const t of types) { typeCount[t] = Array(NUM + 1).fill(0); typeW[t] = Array(NUM + 1).fill(0); typeDraws[t] = 0; }
  const globalCount = Array(NUM + 1).fill(0);
  const globalTotal = { v: 0 };

  // accumulateurs par (alpha,decay)
  const acc = {};
  for (const a of alphas) for (const d of decays) acc[a + "|" + d] = { hits: 0, total: 0 };

  const start = tuning ? (N - 1) : (split - 1);
  const end = tuning ? split : -1;

  for (let i = start; i > end; i--) {
    const target = draws[i]; const t = target.type;
    const inTune = i >= split;
    if (!tuning && inTune) continue; // ne devrait pas arriver

    if (typeDraws[t] < MINHIST || !target.gagnants) {
      // update counts (no prediction)
      if (target.gagnants) {
        for (const n of target.gagnants) { typeCount[t][n]++; globalCount[n]++; }
        globalTotal.v++;
        // decay
        for (const dd of decays) { const f = Math.pow(0.5, 1 / (dd)); for (const k of types) for (let n = 1; n <= NUM; n++) typeW[k][n] *= f; for (const n of target.gagnants) typeW[t][n] += 1; }
      }
      typeDraws[t]++; continue;
    }

    const typeTotal = typeDraws[t];
    const gTot = globalTotal.v;
    for (const a of alphas) for (const dd of decays) {
      const key = a + "|" + dd;
      const scores = Array(NUM + 1).fill(0);
      for (let n = 1; n <= NUM; n++) {
        const prior = gTot > 0 ? (globalCount[n] / gTot) * typeTotal : 0;
        const tc = dd <= 0 ? typeCount[t][n] : typeW[t][n];
        scores[n] = tc + a * prior;
      }
      const top = top5of(scores);
      for (const n of target.gagnants) { acc[key].total++; if (top.includes(n)) acc[key].hits++; }
    }

    // update counts
    if (target.gagnants) {
      for (const n of target.gagnants) { typeCount[t][n]++; globalCount[n]++; }
      globalTotal.v++;
      for (const dd of decays) { const f = Math.pow(0.5, 1 / dd); for (const k of types) for (let n = 1; n <= NUM; n++) typeW[k][n] *= f; for (const n of target.gagnants) typeW[t][n] += 1; }
    }
    typeDraws[t]++;
  }
  return acc;
}

const alphas = [0, 30, 50, 100, 200, 400, 800];
const decays = [0, 100, 300, 1000]; // 0 = pas de decay

console.log("=== PHASE 1 : TUNING (anciens, index >= " + SPLIT + ") ===");
const tune = runPhase(true, alphas, decays, SPLIT);
let bestKey = null, bestRate = -1;
const rows = [];
for (const k of Object.keys(tune)) {
  const r = tune[k]; const rate = r.hits / r.total;
  rows.push({ k, rate });
  if (rate > bestRate) { bestRate = rate; bestKey = k; }
}
rows.sort((a, b) => b.rate - a.rate);
for (const r of rows.slice(0, 8)) console.log("  alpha|decay=" + r.k.padEnd(12), (r.rate * 100).toFixed(2) + "%", "x" + (r.rate / BASE).toFixed(3));
console.log("  -> meilleur:", bestKey, (bestRate * 100).toFixed(2) + "%\n");

console.log("=== PHASE 2 : TEST OUT-OF-SAMPLE (recents, index < " + SPLIT + ") ===");
const [ba, bd] = bestKey.split("|");
const testAcc = runPhase(false, [+ba], [+bd], SPLIT);
const tr = testAcc[bestKey];
console.log("  modele " + bestKey + " => " + (tr.hits / tr.total * 100).toFixed(2) + "%", "x" + (tr.hits / tr.total / BASE).toFixed(3), "(" + tr.hits + "/" + tr.total + ")");
console.log("  Base hasard = " + (BASE * 100).toFixed(2) + "%");
