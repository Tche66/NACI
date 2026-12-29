// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 15 — Diagnostic "au moins 3 bons numeros"
//  A) Baseline longue (Bot v6 walk-forward, 15,7k tirages): P(>=3) top5/top10
//  B) Structure jointe Digital 2024+ observee vs simulee (marginales seules)
//  C) Persistance des paires (lift train -> test)
//  D) Structures de tickets depuis le top10: P(au moins un ticket >=3)
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const ap = require("./apprentissage");
const NUM = 90, BASE = 5 / NUM;
const chrono = db.draws.slice().reverse(), N = chrono.length;
function mulberry32(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const pct = (x) => (100 * x).toFixed(2) + "%";

// ── A) Walk-forward Bot v6 sur toute la base ──
console.log("=== A) Baseline Bot v6 (walk-forward complet) ===");
const st = ap.newStatisticalState();
const scored = []; // {date,type,gagnants,machine,top20:[nums ranks 1..20]}
let processed = 0;
for (let i = 0; i < N; i++) {
  const d = chrono[i];
  if (processed >= 500 && Array.isArray(d.gagnants)) {
    const scores = ap.statisticalScoresFromState(st, d.type);
    const top20 = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (scores[b] - scores[a]) || (a - b)).slice(0, 20);
    scored.push({ date: d.date, type: d.type, gagnants: d.gagnants, machine: d.machine || [], top20, chronoIdx: i });
  }
  ap.updateStatisticalState(st, d); processed++;
}
function tailStats(label, rows, setFn, mode) {
  let n = 0, g3 = 0, hits = 0;
  for (const r of rows) {
    const set = new Set(setFn(r));
    let h = 0;
    if (mode === "G") { for (const x of r.gagnants) if (set.has(x)) h++; }
    else { for (const x of set) if (r.gagnants.includes(x) || r.machine.includes(x)) h++; }
    n++; hits += h; if (h >= 3) g3++;
  }
  console.log("  " + label.padEnd(34), "P>=3=" + pct(n ? g3 / n : 0) + " (" + g3 + "/" + n + ")  E[hits]=" + (n ? (hits / n).toFixed(3) : 0));
  return g3 / n;
}
const folds = { A: scored.filter(r => r.chronoIdx < Math.floor(N / 3)), B: scored.filter(r => r.chronoIdx >= Math.floor(N / 3) && r.chronoIdx < Math.floor(2 * N / 3)), C: scored.filter(r => r.chronoIdx >= Math.floor(2 * N / 3)) };
const dig = (arr) => arr.filter(r => ap.isDigitalType(r.type));
for (const mode of ["G", "GU"]) {
  console.log(" mode " + (mode === "G" ? "gagnants seuls" : "gagnants ∪ machine"));
  tailStats("Bot top5 tous", scored, r => r.top20.slice(0, 5), mode);
  tailStats("Bot top10 tous", scored, r => r.top20.slice(0, 10), mode);
  tailStats("Bot top10 Digital", dig(scored), r => r.top20.slice(0, 10), mode);
  tailStats("Bot top10 folds A/B/C", folds.A, r => r.top20.slice(0, 10), mode);
  tailStats("  fold B", folds.B, r => r.top20.slice(0, 10), mode);
  tailStats("  fold C", folds.C, r => r.top20.slice(0, 10), mode);
  tailStats("  fold C Digital", dig(folds.C), r => r.top20.slice(0, 10), mode);
}
function Cnk(n, k) { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; }
for (const [kset, K] of [[10, 5], [10, 10], [5, 5], [5, 10]]) {
  let p = 0; for (let h = 3; h <= Math.min(kset, K); h++) p += Cnk(kset, h) * Cnk(NUM - kset, K - h) / Cnk(NUM, K);
  console.log("  hasard k=" + kset + " K=" + K + " P>=3=" + pct(p));
}

// ── B) Structure jointe Digital 2024+ vs simulation marginales ──
console.log("\n=== B) Digital 2024+ : observe vs simule (marginales pool seules) ===");
const obs = chrono.filter(d => ap.isDigitalType(d.type) && +d.date.slice(6) >= 2024);
const w = Array(NUM + 1).fill(0);
for (const d of obs) { for (const n of d.gagnants) w[n]++; if (d.machine) for (const n of d.machine) w[n]++; }
const top10pool = [...Array(NUM)].map((_, i) => i + 1).sort((a, b) => (w[b] - w[a]) || (a - b)).slice(0, 10);
const top10set = new Set(top10pool);
const DOUBLES = new Set([11, 22, 33, 44, 55, 66, 77, 88]);
function drawStats(gagnants, machine) {
  const ten = [...gagnants, ...machine];
  let sameTerm = 0, sameDiz = 0, imp = 0, dbl = 0, end9 = 0, inTopG = 0, sum = 0;
  const terms = {}, dizs = {};
  for (const n of ten) { terms[n % 10] = (terms[n % 10] || 0) + 1; dizs[Math.floor((n - 1) / 10)] = (dizs[Math.floor((n - 1) / 10)] || 0) + 1; if (n % 2) imp++; if (DOUBLES.has(n)) dbl++; if (n % 10 === 9) end9++; sum += n; }
  for (const k in terms) sameTerm += terms[k] * (terms[k] - 1) / 2;
  for (const k in dizs) sameDiz += dizs[k] * (dizs[k] - 1) / 2;
  for (const n of gagnants) if (top10set.has(n)) inTopG++;
  return { sameTerm, sameDiz, imp, dbl, end9, sum, inTopG, topG3: inTopG >= 3 ? 1 : 0 };
}
function summarize(label, drawsObs, simStats) {
  const keys = ["sameTerm", "sameDiz", "imp", "dbl", "end9", "sum", "inTopG"];
  console.log(" " + label.padEnd(14), "moy obs/sim   ecart-type sim   Z");
  const obsStats = drawsObs.map(d => drawStats(d.gagnants, d.machine || []));
  for (const k of keys) {
    const mo = obsStats.reduce((s, x) => s + x[k], 0) / obsStats.length;
    const ms = simStats.reduce((s, x) => s + x[k], 0) / simStats.length;
    const sd = Math.sqrt(simStats.reduce((s, x) => s + (x[k] - ms) ** 2, 0) / simStats.length);
    console.log("  " + k.padEnd(10), mo.toFixed(3) + " / " + ms.toFixed(3), "  sd=" + sd.toFixed(3), " Z=" + (sd ? ((mo - ms) / sd * Math.sqrt(obsStats.length)).toFixed(1) : "-"));
  }
  const po = obsStats.reduce((s, x) => s + x.topG3, 0) / obsStats.length;
  const ps = simStats.reduce((s, x) => s + x.topG3, 0) / simStats.length;
  const sdp = Math.sqrt(simStats.reduce((s, x) => s + (x.topG3 - ps) ** 2, 0) / simStats.length);
  console.log("  P(top10 G>=3)", pct(po) + " / " + pct(ps), " Z~" + (sdp ? ((po - ps) / sdp * Math.sqrt(obsStats.length)).toFixed(1) : "-") + "  (n obs=" + obsStats.length + ")");
}
const rng = mulberry32(20261229);
const SIMS = 30000;
const simStats = [];
const simPairG = new Map(); // cle a*100+b (a<b) -> count en sims (gagnants)
let simPairDraws = 0;
for (let s = 0; s < SIMS; s++) {
  const weights = w.slice(); const picked = [];
  for (let pick = 0; pick < 10; pick++) {
    let tot = 0; for (let n = 1; n <= NUM; n++) tot += weights[n];
    let r = rng() * tot, chosen = NUM;
    for (let n = 1; n <= NUM; n++) { r -= weights[n]; if (r <= 0) { chosen = n; break; } }
    weights[chosen] = 0; picked.push(chosen);
  }
  const gagnants = picked.slice(0, 5), machine = picked.slice(5);
  simStats.push(drawStats(gagnants, machine));
  const gs = [...gagnants].sort((a, b) => a - b);
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) { const k = gs[i] * 100 + gs[j]; simPairG.set(k, (simPairG.get(k) || 0) + 1); }
  simPairDraws++;
}
summarize("pool 10", obs, simStats);
// Paires gagnants: z observes vs sim
const obsPairG = new Map();
for (const d of obs) { const gs = [...d.gagnants].sort((a, b) => a - b); for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) { const k = gs[i] * 100 + gs[j]; obsPairG.set(k, (obsPairG.get(k) || 0) + 1); } }
let maxZ = -99, nZ3 = 0, nZm3 = 0; const topPairs = [];
const simMeanPair = (k) => (simPairG.get(k) || 0) / simPairDraws * obs.length;
// sd approx Poisson/binomiale sur la sim: var(count_sim_scaled) ~ mean*(1-meanPerDraw)... approx par sqrt(mean * obs/SIMS * SIMS/obs) -> on calcule la var par tirage:
for (let a = 1; a <= NUM; a++) for (let b = a + 1; b <= NUM; b++) {
  const k = a * 100 + b;
  const mu = simMeanPair(k);
  const pPer = (simPairG.get(k) || 0) / simPairDraws;
  const sd = Math.sqrt(Math.max(1e-9, obs.length * pPer * (1 - pPer)));
  const ob = obsPairG.get(k) || 0;
  const z = (ob - mu) / sd;
  if (z > maxZ) maxZ = z;
  if (z > 3) nZ3++; if (z < -3) nZm3++;
  topPairs.push({ a, b, ob, mu, z });
}
topPairs.sort((x, y) => y.z - x.z);
console.log(" Paires gagnants Digital 2024+: maxZ=" + maxZ.toFixed(2) + "  nb Z>3: " + nZ3 + "  Z<-3: " + nZm3 + "  (attendu sous H0 ~4005*0,00135 ~5,4 par queue)");
console.log("  top paires:", topPairs.slice(0, 8).map(p => p.a + "-" + p.b + "(obs" + p.ob + "/exp" + p.mu.toFixed(1) + ",Z" + p.z.toFixed(1) + ")").join(" "));

// ── C) Persistance des paires train->test ──
console.log("\n=== C) Persistance paires (residus co-occurrence) ===");
function pairResiduals(drawsArr) {
  const D = drawsArr.length; const cnt = Array(NUM + 1).fill(0); const pair = new Map();
  for (const d of drawsArr) { for (const n of d.gagnants) cnt[n]++; const gs = [...d.gagnants].sort((a, b) => a - b); for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) { const k = gs[i] * 100 + gs[j]; pair.set(k, (pair.get(k) || 0) + 1); } }
  const res = new Map();
  for (let a = 1; a <= NUM; a++) for (let b = a + 1; b <= NUM; b++) {
    const exp = D * (cnt[a] / D) * (cnt[b] / D) * (5 / 4); // approx sans-remise a 5/90: facteur grossier commun
    const ob = pair.get(a * 100 + b) || 0;
    res.set(a * 100 + b, (ob - exp) / Math.sqrt(Math.max(exp, 1e-9)));
  }
  return res;
}
function corrMaps(m1, m2) {
  const ks = [...m1.keys()]; const xs = ks.map(k => m1.get(k)), ys = ks.map(k => m2.get(k));
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length, my = ys.reduce((s, v) => s + v, 0) / ys.length;
  let num = 0, dx = 0, dy = 0; for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); dx += (xs[i] - mx) ** 2; dy += (ys[i] - my) ** 2; }
  return num / Math.sqrt(dx * dy);
}
const digPre26 = obs.filter(d => +d.date.slice(6) < 2026), dig26 = obs.filter(d => +d.date.slice(6) >= 2026);
const h1 = digPre26.slice(0, Math.floor(digPre26.length / 2)), h2 = digPre26.slice(Math.floor(digPre26.length / 2));
console.log(" corr residus paires moitie1->moitie2 (2024-25):", corrMaps(pairResiduals(h1), pairResiduals(h2)).toFixed(3));
console.log(" corr residus paires 2024-25 -> 2026:", corrMaps(pairResiduals(digPre26), pairResiduals(dig26)).toFixed(3));

// ── D) Tickets depuis le top10 Bot ──
console.log("\n=== D) Structures de tickets (depuis Bot top10, walk-forward) ===");
const FAMILIES = {
  "1 ticket top5": [[0, 1, 2, 3, 4]],
  "2 tickets split top5/next5": [[0, 1, 2, 3, 4], [5, 6, 7, 8, 9]],
  "2 tickets snake": [[0, 3, 4, 7, 8], [1, 2, 5, 6, 9]],
  "2 tickets core3+faibles": [[0, 1, 2, 8, 9], [3, 4, 5, 6, 7]],
  "2 tickets core4+1": [[0, 1, 2, 3, 9], [4, 5, 6, 7, 8]],
  "3 tickets wheel core3": [[0, 1, 2, 3, 4], [0, 1, 2, 5, 6], [0, 1, 2, 7, 8]],
  "3 tickets wheel core2": [[0, 1, 2, 3, 4], [0, 1, 5, 6, 7], [0, 1, 8, 9, 3]],
  "1 ticket pick4 (top4)": [[0, 1, 2, 3]],
  "2 tickets pick4 split": [[0, 1, 2, 3], [4, 5, 6, 7]],
};
function evalFamily(rows, ticketsIdx, mode) {
  let n = 0, any3 = 0;
  for (const r of rows) {
    const top10 = r.top20.slice(0, 10);
    let ok = false;
    for (const tIdx of ticketsIdx) {
      const ticket = new Set(tIdx.map(i => top10[i]));
      let h = 0;
      if (mode === "G") { for (const x of r.gagnants) if (ticket.has(x)) h++; }
      else { for (const x of ticket) if (r.gagnants.includes(x) || r.machine.includes(x)) h++; }
      if (h >= 3) { ok = true; break; }
    }
    n++; if (ok) any3++;
  }
  return n ? any3 / n : 0;
}
for (const mode of ["G", "GU"]) {
  console.log(" mode " + (mode === "G" ? "gagnants" : "gagnants ∪ machine (comptage DC union)"));
  for (const [name, tix] of Object.entries(FAMILIES)) {
    const pAll = evalFamily(scored, tix, mode), pDig = evalFamily(dig(scored), tix, mode), pC = evalFamily(folds.C, tix, mode);
    console.log("  " + name.padEnd(30), "cout=" + tix.length + " ticket(s)  P(any>=3) tous=" + pct(pAll) + "  Digital=" + pct(pDig) + "  foldC=" + pct(pC));
  }
  console.log("  (ref: les 10 en une liste — P(pool>=3) tous=" + pct(evalFamily(scored, [[0,1,2,3,4,5,6,7,8,9]], mode)) + ")");
}
// Variantes de set size10 (tail G) sur fold C + Digital recents
console.log("\n=== Variantes de set-10 (mode G, P>=3 + precision) ===");
function evalSet(rows, setFn) {
  let n = 0, g3 = 0, hits = 0;
  for (const r of rows) { const s = new Set(setFn(r)); let h = 0; for (const x of r.gagnants) if (s.has(x)) h++; n++; hits += h; if (h >= 3) g3++; }
  return { p3: n ? g3 / n : 0, prec: n ? hits / (10 * n) : 0 };
}
const SETS10 = {
  "Bot top10": (r) => r.top20.slice(0, 10),
  "Doubles8+top2": (r) => { const dbl = [11,22,33,44,55,66,77,88].sort((a,b)=>r.top20.indexOf(a)-r.top20.indexOf(b)); const rest = r.top20.filter(n=>!dbl.includes(n)).slice(0,2); return [...dbl.slice(0,8), ...rest]; },
  "Terminaison9+top1": (r) => { const t9 = r.top20.filter(n=>n%10===9); const rest = r.top20.filter(n=>n%10!==9).slice(0, Math.max(0,10-t9.length)); const extra=[9,19,29,39,49,59,69,79,89].filter(n=>!t9.includes(n)&&!rest.includes(n)).slice(0,10-t9.length-rest.length); return [...t9, ...rest, ...extra].slice(0,10); },
};
for (const [name, fn] of Object.entries(SETS10)) {
  const a = evalSet(folds.C, fn), b = evalSet(dig(folds.C), fn), c = evalSet(scored, fn);
  console.log("  " + name.padEnd(20), "foldC P>=3=" + pct(a.p3) + " prec=" + pct(a.prec) + " | DigitalC P>=3=" + pct(b.p3) + " prec=" + pct(b.prec) + " | tous P>=3=" + pct(c.p3));
}
console.log("\nDone. n scored=" + scored.length + "  periodes: A " + chrono[0].date + "->" + chrono[Math.floor(N/3)-1].date + " B ... C ->" + chrono[N-1].date);
