// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 16 — "Au moins 3 bons" : mecanisme + tickets optimaux
//  B2) Simulation corrigee (10 tires ponderes puis melanges, partage 5/5 aleatoire)
//      + distribution conditionnelle sachant X = nb top10pool dans le 10-set
//  D2) Recherche de structures de tickets depuis le top10 classe:
//      P(au moins un ticket >=3) en modes G (gagnants) et GU (gagnants ∪ machine)
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const ap = require("./apprentissage");
const NUM = 90;
const chrono = db.draws.slice().reverse(), N = chrono.length;
const pct = (x) => (100 * x).toFixed(2) + "%";
function mulberry32(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function Cnk(n, k) { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; }

// ---------- B2) Mecanisme Digital 2024+ ----------
console.log("=== B2) Mecanisme de partage G/M (Digital 2024+) ===");
const obs = chrono.filter(d => ap.isDigitalType(d.type) && +d.date.slice(6) >= 2024);
const wPool = Array(NUM + 1).fill(0), wG = Array(NUM + 1).fill(0), wM = Array(NUM + 1).fill(0);
for (const d of obs) { for (const n of d.gagnants) { wPool[n]++; wG[n]++; } if (d.machine) for (const n of d.machine) { wPool[n]++; wM[n]++; } }
const topBy = (w, k) => [...Array(NUM)].map((_, i) => i + 1).sort((a, b) => (w[b] - w[a]) || (a - b)).slice(0, k);
const top10pool = topBy(wPool, 10), setPool = new Set(top10pool);
const top10G = topBy(wG, 10), setG = new Set(top10G);
const top10M = topBy(wM, 10), setM = new Set(top10M);
console.log(" top10 pool:", top10pool.join(","));
console.log(" top10 G   :", top10G.join(","), " recoupement pool:", top10G.filter(n => setPool.has(n)).length + "/10");
console.log(" top10 M   :", top10M.join(","), " recoupement pool:", top10M.filter(n => setPool.has(n)).length + "/10");
// X = nb top10pool dans le 10-set; Y = nb dans G
const cond = {}; let obsTail = 0;
for (const d of obs) {
  const ten = [...d.gagnants, ...(d.machine || [])];
  const X = ten.filter(n => setPool.has(n)).length;
  const Y = d.gagnants.filter(n => setPool.has(n)).length;
  (cond[X] = cond[X] || { n: 0, dist: [0, 0, 0, 0, 0, 0], sY: 0 });
  cond[X].n++; cond[X].dist[Y]++; cond[X].sY += Y;
  if (Y >= 3) obsTail++;
}
console.log(" n=" + obs.length + "  P(Y>=3) obs=" + pct(obsTail / obs.length));
let predTailRandomSplit = 0;
for (let x = 0; x <= 10; x++) {
  const c = cond[x]; if (!c) continue;
  // partage aleatoire: Y ~ Hypergeometrique(pop=10, K=x dans le 10-set... tirer 5 gagnants parmi 10 dont x "top")
  let pge3 = 0; for (let y = 3; y <= Math.min(5, x); y++) pge3 += Cnk(x, y) * Cnk(10 - x, 5 - y) / Cnk(10, 5);
  predTailRandomSplit += (c.n / obs.length) * pge3;
  console.log("  X=" + x + " n=" + String(c.n).padStart(5) + " (" + pct(c.n / obs.length) + ")  E[Y]=" + (c.sY / c.n).toFixed(2) + " (attendu " + (x / 2).toFixed(2) + ")  P(Y>=3|X) obs=" + pct(c.dist.slice(3).reduce((a, b) => a + b, 0) / c.n) + " aleatoire=" + pct(pge3) + "  distY=" + c.dist.slice(0, 6).join("/"));
}
console.log(" P(Y>=3) predite sous partage aleatoire (meme X):", pct(predTailRandomSplit));
// Sets fixes diagnostiques (in-sample, juste pour comparer les marginales G vs pool)
for (const [label, set] of [["pool top10", setPool], ["G-only top10", setG], ["M-only top10", setM]]) {
  let t = 0, hits = 0;
  for (const d of obs) { const h = d.gagnants.filter(n => set.has(n)).length; hits += h; if (h >= 3) t++; }
  console.log("  set fixe " + label.padEnd(14), "P>=3 G=" + pct(t / obs.length) + " prec=" + pct(hits / (10 * obs.length)));
}
// Simulation corrigee (melange avant partage)
const rng = mulberry32(777);
const SIMS = 30000; let simTail = 0, simHits = 0;
for (let s = 0; s < SIMS; s++) {
  const weights = wPool.slice(); const picked = [];
  for (let pick = 0; pick < 10; pick++) {
    let tot = 0; for (let n = 1; n <= NUM; n++) tot += weights[n];
    let r = rng() * tot, chosen = NUM;
    for (let n = 1; n <= NUM; n++) { r -= weights[n]; if (r <= 0) { chosen = n; break; } }
    weights[chosen] = 0; picked.push(chosen);
  }
  for (let i = 9; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [picked[i], picked[j]] = [picked[j], picked[i]]; }
  const gagnants = picked.slice(0, 5);
  const h = gagnants.filter(n => setPool.has(n)).length;
  simHits += h; if (h >= 3) simTail++;
}
console.log(" Simulation corrigee (marginales pool, partage aleatoire): P>=3=" + pct(simTail / SIMS) + " E[hits]=" + (simHits / SIMS).toFixed(3) + "  (obs P>=3=" + pct(obsTail / obs.length) + ")");

// ---------- D2) Recherche tickets ----------
console.log("\n=== D2) Structures de tickets depuis le top10 classe ===");
const st = ap.newStatisticalState(); const scored = []; let processed = 0;
for (let i = 0; i < N; i++) {
  const d = chrono[i];
  if (processed >= 500 && Array.isArray(d.gagnants)) {
    const scores = ap.statisticalScoresFromState(st, d.type);
    const top20 = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (scores[b] - scores[a]) || (a - b)).slice(0, 20);
    scored.push({ date: d.date, type: d.type, gagnants: d.gagnants, machine: d.machine || [], top20, chronoIdx: i });
  }
  ap.updateStatisticalState(st, d); processed++;
}
const digRows = scored.filter(r => ap.isDigitalType(r.type));
const foldC = scored.filter(r => r.chronoIdx >= Math.floor(2 * N / 3));
function wheel(core, groupSize, useAll = true) {
  const tickets = []; const rest = [];
  for (let i = core; i < 10; i++) rest.push(i);
  for (let s = 0; s < rest.length; s += groupSize) {
    const g = rest.slice(s, s + groupSize);
    if (!useAll && tickets.length >= 3) break;
    const t = [];
    for (let i = 0; i < core; i++) t.push(i);
    for (const x of g) t.push(x);
    tickets.push(t);
  }
  return tickets;
}
const FAMILIES = {
  "1x top5": [[0, 1, 2, 3, 4]],
  "2x split 5/5": [[0, 1, 2, 3, 4], [5, 6, 7, 8, 9]],
  "2x snake": [[0, 3, 4, 7, 8], [1, 2, 5, 6, 9]],
  "2x core3+weak": [[0, 1, 2, 8, 9], [3, 4, 5, 6, 7]],
  "2x core4+1": [[0, 1, 2, 3, 9], [4, 5, 6, 7, 8]],
  "wheel c3 (3x, paires 4-5/6-7/8-9)": wheel(3, 2, false),
  "wheel c3 (4x, +rank10 seul)": wheel(3, 2, true),
  "wheel c2 (3x)": wheel(2, 3, true),
  "wheel c4 (6x)": wheel(4, 1, true),
  "wheel c4 (3x premiers)": (() => { const t = wheel(4, 1, true); return t.slice(0, 3); })(),
  "wheel c1 (2x: top1+3/4... )": [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 1, 2, 3]],
  "3x decalees": [[0, 1, 2, 3, 4], [2, 3, 4, 5, 6], [5, 6, 7, 8, 9]],
  "1x pick4 top4": [[0, 1, 2, 3]],
  "3x pick4 wheel c2": [[0, 1, 2, 3], [0, 1, 4, 5], [0, 1, 6, 7], [0, 1, 8, 9]],
};
function evalFam(rows, ticketsIdx, mode) {
  let n = 0, any = 0, ev = 0;
  for (const r of rows) {
    const top10 = r.top20.slice(0, 10); let ok = false; let best = 0;
    for (const tIdx of ticketsIdx) {
      const ticket = tIdx.map(i => top10[i]); let h = 0;
      if (mode === "G") { for (const x of r.gagnants) if (ticket.includes(x)) h++; }
      else { for (const x of ticket) if (r.gagnants.includes(x) || r.machine.includes(x)) h++; }
      if (h > best) best = h;
      if (h >= 3) ok = true;
    }
    n++; if (ok) any++; ev += best;
  }
  return { p: n ? any / n : 0, ev: n ? ev / n : 0 };
}
for (const mode of ["G", "GU"]) {
  console.log(" mode " + (mode === "G" ? "gagnants" : "gagnants ∪ machine"));
  const lines = [];
  for (const [name, tix] of Object.entries(FAMILIES)) {
    const all = evalFam(scored, tix, mode), dg = evalFam(digRows, tix, mode), fc = evalFam(foldC, tix, mode);
    lines.push({ name, cost: tix.length, all: all.p, dg: dg.p, fc: fc.p });
  }
  lines.sort((a, b) => b.all - a.all);
  for (const L of lines) console.log("  " + L.name.padEnd(38), "cout=" + L.cost, " P(any>=3) tous=" + pct(L.all) + " (x" + (L.all / lines[lines.length-1].all).toFixed(1) + ") Digital=" + pct(L.dg) + " foldC=" + pct(L.fc));
  console.log("   ref pool10: tous=" + pct(evalFam(scored, [[0,1,2,3,4,5,6,7,8,9]], mode).p));
}
console.log("\nDone.");
