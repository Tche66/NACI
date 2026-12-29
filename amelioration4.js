// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 4 — Modele PER-TYPE strict (walk-forward)
//  On predit chaque type avec SA propre distribution de frequence.
//  On compare: (a) per-type brut, (b) per-type + shrinkage bayesien vers global
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const NUM = 90;
const draws = db.draws;
const N = draws.length;
const BASE = 5 / NUM;

function jourDe(d) { const p = d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/); return new Date(+p[3], +p[2] - 1, +p[1]).getDay(); }
const types = [...new Set(draws.map(d => d.type))];

// Compteurs suffixe par type + global, remontes du plus ancien
const typeCount = {}; const typeDraws = {};
for (const t of types) { typeCount[t] = Array(NUM + 1).fill(0); typeDraws[t] = 0; }
const allCount = Array(NUM + 1).fill(0);

const perTypeRes = { hits: 0, total: 0 };
const shrunkRes = { hits: 0, total: 0 };
const globalRes = { hits: 0, total: 0 };
const MINHIST = 50;
const typeMinDraws = 150; // on ne garde que les types avec assez de tirages

// plafond par type (calcule sur toutes les donnees, legerement optimiste)
const ceiling = {};
for (const t of types) {
  const ds = draws.filter(d => d.type === t);
  if (ds.length < typeMinDraws) continue;
  const f = Array(NUM + 1).fill(0);
  for (const d of ds) for (const n of d.gagnants) f[n]++;
  const tot = ds.length * 5;
  const top5 = f.slice(1).map(x => x / tot).sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0);
  ceiling[t] = top5;
}

let i_;
function top5of(scores) { return [...Array(NUM)].map((_, i) => ({ n: i + 1, s: scores[i + 1] })).sort((a, b) => b.s - a.s).slice(0, 5).map(x => x.n); }

for (let i = N - 1; i >= 0; i--) {
  i_ = i; const target = draws[i]; const t = target.type;
  if (!(t in ceiling)) { // update & skip
    if (target.gagnants) for (const n of target.gagnants) { typeCount[t][n]++; allCount[n]++; } typeDraws[t]++; continue;
  }
  if (typeDraws[t] < MINHIST) {
    if (target.gagnants) for (const n of target.gagnants) { typeCount[t][n]++; allCount[n]++; } typeDraws[t]++; continue;
  }

  // (a) per-type brut
  const tc = typeCount[t];
  const sA = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) sA[n] = tc[n];
  const topA = top5of(sA);
  for (const n of target.gagnants) { perTypeRes.total++; if (topA.includes(n)) perTypeRes.hits++; }

  // (b) shrinkage bayesien: freq_perType * lambda + freq_global * (1-lambda)
  // poids proportionnel a nb tirages du type
  const lam = Math.min(0.8, typeDraws[t] / (typeDraws[t] + 300));
  const sB = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) sB[n] = tc[n] * lam + allCount[n] * (1 - lam);
  const topB = top5of(sB);
  for (const n of target.gagnants) { shrunkRes.total++; if (topB.includes(n)) shrunkRes.hits++; }

  // (c) global seul
  const sC = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) sC[n] = allCount[n];
  const topC = top5of(sC);
  for (const n of target.gagnants) { globalRes.total++; if (topC.includes(n)) globalRes.hits++; }

  if (target.gagnants) for (const n of target.gagnants) { typeCount[t][n]++; allCount[n]++; }
  typeDraws[t]++;
}

function show(name, r) {
  const rate = r.hits / r.total;
  console.log(name.padEnd(22), (rate * 100).toFixed(2) + "%", "x" + (rate / BASE).toFixed(3), "(" + r.hits + "/" + r.total + ")");
}
console.log("Base hasard =", (BASE * 100).toFixed(2) + "%\n");
show("perType brut", perTypeRes);
show("perType+shrink", shrunkRes);
show("global seul", globalRes);

// Per-type breakdown du modele perType brut
console.log("\n--- Per-type (modele perType brut) vs plafond ---");
// re-run per-type breakdown simply by recording per type
const ptH = {}, ptT = {}, ce = {};
for (const t of Object.keys(ceiling)) { ptH[t] = 0; ptT[t] = 0; ce[t] = ceiling[t]; }
// reset counts
for (const t of types) { typeCount[t] = Array(NUM + 1).fill(0); typeDraws[t] = 0; }
for (let i = N - 1; i >= 0; i--) {
  const target = draws[i]; const t = target.type;
  if (!(t in ce)) { if (target.gagnants) for (const n of target.gagnants) { typeCount[t][n]++; } typeDraws[t]++; continue; }
  if (typeDraws[t] < MINHIST) { if (target.gagnants) for (const n of target.gagnants) { typeCount[t][n]++; } typeDraws[t]++; continue; }
  const tc = typeCount[t]; const top = top5of(tc);
  for (const n of target.gagnants) { ptT[t]++; if (top.includes(n)) ptH[t]++; }
  if (target.gagnants) for (const n of target.gagnants) typeCount[t][n]++;
  typeDraws[t]++;
}
const rows = Object.keys(ce).map(t => ({ t, rate: ptH[t] / ptT[t], ceil: ce[t], n: ptT[t] / 5 }))
  .sort((a, b) => b.ceil - a.ceil);
for (const r of rows.slice(0, 14)) {
  console.log(r.t.padEnd(22), "plafond x" + (r.ceil / BASE).toFixed(2), " atteint x" + (r.rate / BASE).toFixed(3), " (n=" + Math.round(r.n) + ")");
}
