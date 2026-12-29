// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 6 — Modele FINAL + validation 3 plis temporels
//  Modele: per-type freq shrinkee vers prior global + signal machine
//  score(n) = typeCount[n] + a*globalPrior*nTypeTotal
//           + b * typeMachineCount[n]   (machine du type, meme prior)
//  Tuning sur pli A (ancien) -> test sur B (milieu) et C (recent)
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const NUM = 90;
const draws = db.draws;
const N = draws.length;
const BASE = 5 / NUM;
const types = [...new Set(draws.map(d => d.type))];

function top5of(scores) { return [...Array(NUM)].map((_, i) => ({ n: i + 1, s: scores[i + 1] })).sort((a, b) => b.s - a.s).slice(0, 5).map(x => x.n); }

// Phase: evalue un modele (a,b) sur un intervalle [lo, hi) (indices), counts initialises a vide
// pour garantir que seul le passe est utilise, on remonte de hi-1 vers lo, en partant de compteurs vides
// -> mais il faut les compteurs du passe! On prefere: remonter de N-1 jusqu'a lo, en ignorant les predictions
//    avant d'atteindre hi. Donc on fait une seule passe de N-1 a 0; predictions seulement si lo<=i<hi.
function evalRange(lo, hi, a, b) {
  const typeCount = {}; const typeMach = {}; const typeDraws = {};
  for (const t of types) { typeCount[t] = Array(NUM + 1).fill(0); typeMach[t] = Array(NUM + 1).fill(0); typeDraws[t] = 0; }
  const globalCount = Array(NUM + 1).fill(0); const globalTotal = { v: 0 };
  let hits = 0, total = 0;
  const MINHIST = 50;
  for (let i = N - 1; i >= 0; i--) {
    const target = draws[i]; const t = target.type;
    const inRange = (i >= lo && i < hi);
    if (inRange) {
      if (typeDraws[t] >= MINHIST && target.gagnants) {
        const typeTotal = typeDraws[t];
        const gTot = globalTotal.v;
        const scores = Array(NUM + 1).fill(0);
        for (let n = 1; n <= NUM; n++) {
          const prior = gTot > 0 ? (globalCount[n] / gTot) * typeTotal : 0;
          scores[n] = typeCount[t][n] + a * prior + b * typeMach[t][n];
        }
        const top = top5of(scores);
        for (const n of target.gagnants) { total++; if (top.includes(n)) hits++; }
      }
    }
    // MAJ compteurs (toujours, pour construire le passe des cibles futures)
    if (target.gagnants) { for (const n of target.gagnants) { typeCount[t][n]++; globalCount[n]++; } globalTotal.v++; }
    if (target.machine) for (const n of target.machine) typeMach[t][n]++;
    typeDraws[t]++;
  }
  return { hits, total, rate: total ? hits / total : 0 };
}

// 3 plis temporels
const t1 = Math.floor(N * 0.34), t2 = Math.floor(N * 0.67);
// A = [t2, N) ancien ; B = [t1, t2) milieu ; C = [0, t1) recent
const A = [t2, N], B = [t1, t2], C = [0, t1];
console.log("Decoupage: A(ancien) n=" + (A[1]-A[0]) + "  B(milieu) n=" + (B[1]-B[0]) + "  C(recent) n=" + (C[1]-C[0]));

// Tuning sur A
console.log("\n=== TUNING sur A (ancien) ===");
let best = null, bestRate = -1; const cands = [];
for (const a of [0, 30, 60, 100, 200, 400]) for (const b of [0, 0.3, 0.6, 1.0]) {
  const r = evalRange(A[0], A[1], a, b);
  cands.push({ a, b, rate: r.rate });
  if (r.rate > bestRate) { bestRate = r.rate; best = { a, b }; }
}
cands.sort((x, y) => y.rate - x.rate);
for (const c of cands.slice(0, 6)) console.log("  a=" + c.a + " b=" + c.b, (c.rate * 100).toFixed(2) + "%", "x" + (c.rate / BASE).toFixed(3));
console.log("  -> meilleur:", JSON.stringify(best));

// Tests sur B et C (out-of-sample)
const rB = evalRange(B[0], B[1], best.a, best.b);
const rC = evalRange(C[0], C[1], best.a, best.b);
console.log("\n=== TEST OUT-OF-SAMPLE ===");
console.log("  B (milieu):  " + (rB.rate * 100).toFixed(2) + "%  x" + (rB.rate / BASE).toFixed(3) + "  (" + rB.hits + "/" + rB.total + ")");
console.log("  C (recent):  " + (rC.rate * 100).toFixed(2) + "%  x" + (rC.rate / BASE).toFixed(3) + "  (" + rC.hits + "/" + rC.total + ")");
console.log("  Base hasard: " + (BASE * 100).toFixed(2) + "%");
