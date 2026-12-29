// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 23 — courbe precision@k du Bot v7 (Digital)
//  + features residuelles: weekdayPool (meme jour de semaine),
//  recency hl=50, hot30 (apparitions 30 derniers tirages pool).
//  Question: l'objectif x1,30 est-il atteint sur les premiers numeros ?
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const app = require("./apprentissage");
const NUM = 90, BASE = 5 / NUM;
const pct = (x) => (100 * x).toFixed(2) + "%";
const chrono = db.draws.slice().reverse(), N = chrono.length;
const isDig = (t) => t.startsWith("Digital");
const feeds = (t) => isDig(t) || t.startsWith("Special Weekend");
function foldOf(i) { return i < Math.floor(N / 3) ? "A" : (i < Math.floor(2 * N / 3) ? "B" : "C"); }
function weekdayOf(d) { const p = d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/); return p ? new Date(+p[3], +p[2] - 1, +p[1]).getDay() : 0; }

const st = app.newStatisticalState();
const mk = () => Array(NUM + 1).fill(0);
// weekday pool
const wdPool = Array.from({ length: 7 }, () => ({ c: mk(), tot: 0 }));
// recency hl=50 (combine W+M), decay par tirage pool
const rec = mk(); let recSum = 0; const recF = Math.pow(0.5, 1 / 50);
// hot30: file des apparitions pool recentes
const hotQ = []; const hotC = mk();

const LAMBDAS = [0.05, 0.1, 0.2];
const CONFIGS = [{ key: "base v7", feat: null, lam: 0 }];
for (const f of ["weekday", "recency50", "hot30"]) for (const l of LAMBDAS) CONFIGS.push({ key: f + " l=" + l, feat: f, lam: l });
const acc = {}; const accK = {};
for (const c of CONFIGS) acc[c.key] = {};
const add = (key, fold, h5, h10) => { const a = acc[key][fold] = acc[key][fold] || { h5: 0, h10: 0, n: 0 }; a.h5 += h5; a.h10 += h10; a.n++; };
function shares(raw) { let s = 0; for (let n = 1; n <= NUM; n++) s += Math.max(0, raw[n] || 0); const o = Array(NUM + 1).fill(0); if (s > 0) for (let n = 1; n <= NUM; n++) o[n] = Math.max(0, raw[n] || 0) / s; return o; }
function top10from(sc) { return [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (sc[b] - sc[a]) || (a - b)).slice(0, 10); }

let processed = 0;
for (let i = 0; i < N; i++) {
  const d = chrono[i];
  if (processed >= 500 && isDig(d.type) && Array.isArray(d.gagnants)) {
    const baseScores = app.statisticalScoresFromState(st, d.type);
    const baseShares = shares(baseScores);
    const wd = weekdayOf(d);
    const wp = wdPool[wd];
    const rawWd = Array(NUM + 1).fill(0);
    for (let n = 1; n <= NUM; n++) { const pf = st.poolAllTot ? st.poolAll[n] / st.poolAllTot : 0; rawWd[n] = (wp.c[n] + 1000 * pf) / (wp.tot + 1000); }
    const featShares = { weekday: shares(rawWd), recency50: shares(rec), hot30: shares(hotC) };
    const win = new Set(d.gagnants);
    const fold = foldOf(i);
    const baseTop = top10from(baseShares);
    // Courbe precision@k (base)
    const ak = accK[fold] = accK[fold] || { hits: Array(11).fill(0), n: 0 };
    ak.n++;
    for (let k = 1; k <= 10; k++) if (win.has(baseTop[k - 1])) ak.hits[k]++;
    for (const c of CONFIGS) {
      let sc = baseShares;
      if (c.feat) { sc = Array(NUM + 1).fill(0); const fs = featShares[c.feat]; for (let n = 1; n <= NUM; n++) sc[n] = (1 - c.lam) * baseShares[n] + c.lam * fs[n]; }
      const top = c.feat ? top10from(sc) : baseTop;
      let h5 = 0, h10 = 0;
      for (let k = 0; k < 10; k++) if (win.has(top[k])) { h10++; if (k < 5) h5++; }
      add(c.key, fold, h5, h10);
    }
  }
  app.updateStatisticalState(st, d);
  if (feeds(d.type) && Array.isArray(d.gagnants)) {
    const wd = weekdayOf(d);
    const appeared = new Set(d.gagnants);
    if (Array.isArray(d.machine)) for (const n of d.machine) appeared.add(n);
    for (let n = 1; n <= NUM; n++) rec[n] *= recF; recSum *= recF;
    for (const n of appeared) { rec[n]++; recSum++; wdPool[wd].c[n]++; wdPool[wd].tot++; }
    hotQ.push([...appeared]);
    for (const n of appeared) hotC[n]++;
    if (hotQ.length > 30) { const old = hotQ.shift(); for (const n of old) hotC[n]--; }
  }
  processed++;
}

console.log("=== Courbe precision@k — Bot v7, Digital ===");
console.log("k     B prec@k        B x      C prec@k        C x      (chance = 5,56% par numero, x1,30 = 7,22%)");
for (let k = 1; k <= 10; k++) {
  const B = accK.B, C = accK.C;
  const pB = B.hits[k] / B.n, pC = C.hits[k] / C.n;
  console.log(String(k).padEnd(6), (pct(pB)).padEnd(16), (pB / BASE).toFixed(3).padEnd(9), pct(pC).padEnd(16), (pC / BASE).toFixed(3));
}
console.log("\n=== Features residuelles (B+C prec@5, Digital) ===");
for (const c of CONFIGS) {
  const aB = acc[c.key].B, aC = acc[c.key].C;
  if (!aB || !aC) continue;
  const p5B = aB.h5 / (5 * aB.n), p5C = aC.h5 / (5 * aC.n), p10C = aC.h10 / (10 * aC.n);
  const p5BC = (aB.h5 + aC.h5) / (5 * (aB.n + aC.n));
  console.log(c.key.padEnd(18), "B@5 " + pct(p5B), " C@5 " + pct(p5C) + " x" + (p5C / BASE).toFixed(3), " C@10 " + pct(p10C), " B+C@5 " + pct(p5BC) + " x" + (p5BC / BASE).toFixed(3));
}
