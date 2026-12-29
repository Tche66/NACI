// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 22b — LR restreinte: 6 composantes du pool separees
//  W/M uniquement + constante. Fenetre recente (5000 derniers tirages
//  avant fold C), L2 forte, SGD melange lr faible. Test aveugle fold C.
//  Si encore <= Bot v7: piste "modele appris" fermee definitivement.
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const app = require("./apprentissage");
const NUM = 90, BASE = 5 / NUM;
const pct = (x) => (100 * x).toFixed(2) + "%";
const chrono = db.draws.slice().reverse(), N = chrono.length;
const iC = Math.floor(2 * N / 3);
const isDig = (t) => t.startsWith("Digital");
const feeds = (t) => isDig(t) || t.startsWith("Special Weekend");
function weekdayOf(d) { const p = d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/); return p ? new Date(+p[3], +p[2] - 1, +p[1]).getDay() : 0; }
// RNG reproductible
let seed = 123456789;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

const mk = () => Array(NUM + 1).fill(0);
const S = {
  gC: mk(), gD: 0,
  pAW: mk(), pAM: mk(), pAWt: 0, pAMt: 0,
  p24W: mk(), p24M: mk(), p24Wt: 0, p24Mt: 0, sy: 2024,
  decW: {}, decM: {},
  lastSeen: mk(), poolIdx: 0,
  typePool: {}, wdPool: Array.from({ length: 7 }, () => ({ c: mk(), tot: 0 })),
  termC: Array(10).fill(0), dizC: Array(10).fill(0), termTot: 0, dizTot: 0,
};
for (const hl of [1000, 500]) { S.decW[hl] = mk(); S.decM[hl] = mk(); }
const decF = { 1000: Math.pow(0.5, 1 / 1000), 500: Math.pow(0.5, 1 / 500) };
const decSum = { W: { 1000: 0, 500: 0 }, M: { 1000: 0, 500: 0 } };

function updateS(d) {
  for (const n of d.gagnants) S.gC[n]++;
  S.gD++;
  if (!feeds(d.type)) return;
  S.poolIdx++;
  const yr = +d.date.slice(6), wd = weekdayOf(d);
  for (const hl of [1000, 500]) {
    const f = decF[hl];
    for (let n = 1; n <= NUM; n++) { S.decW[hl][n] *= f; S.decM[hl][n] *= f; }
    decSum.W[hl] *= f; decSum.M[hl] *= f;
  }
  const tp = S.typePool[d.type] = S.typePool[d.type] || { c: mk(), tot: 0 };
  const addN = (n, isW) => {
    if (isW) { S.pAW[n]++; S.pAWt++; if (yr >= S.sy) { S.p24W[n]++; S.p24Wt++; } }
    else { S.pAM[n]++; S.pAMt++; if (yr >= S.sy) { S.p24M[n]++; S.p24Mt++; } }
    for (const hl of [1000, 500]) { if (isW) { S.decW[hl][n]++; decSum.W[hl]++; } else { S.decM[hl][n]++; decSum.M[hl]++; } }
    S.lastSeen[n] = S.poolIdx;
    tp.c[n]++; tp.tot++;
    S.wdPool[wd].c[n]++; S.wdPool[wd].tot++;
    S.termC[n % 10]++; S.termTot++; S.dizC[Math.floor((n - 1) / 10)]++; S.dizTot++;
  };
  for (const n of d.gagnants) addN(n, true);
  if (d.machine) for (const n of d.machine) addN(n, false);
}
const fr = (c, t) => (t ? c / t : 0);
function features(n, type, wd) {
  const tp = S.typePool[type];
  const typeF = tp ? (tp.c[n] + 500 * fr(S.pAW[n] + S.pAM[n], S.pAWt + S.pAMt)) / (tp.tot + 500) : fr(S.pAW[n] + S.pAM[n], S.pAWt + S.pAMt);
  const wp = S.wdPool[wd];
  const wdF = (wp.c[n] + 1000 * fr(S.pAW[n] + S.pAM[n], S.pAWt + S.pAMt)) / (wp.tot + 1000);
  const gap = S.poolIdx - S.lastSeen[n];
  return [
    90 * fr(S.pAW[n], S.pAWt), 90 * fr(S.pAM[n], S.pAMt),
    90 * fr(S.p24W[n], S.p24Wt), 90 * fr(S.p24M[n], S.p24Mt),
    90 * fr(S.decW[1000][n], decSum.W[1000]), 90 * fr(S.decM[1000][n], decSum.M[1000]),
    90 * fr(S.decW[500][n] + S.decM[500][n], decSum.W[500] + decSum.M[500]),
    90 * fr(S.gC[n], 5 * S.gD),
    90 * typeF, 90 * wdF,
    gap / (gap + 50),
    90 * fr(S.termC[n % 10], S.termTot) / 9, 90 * fr(S.dizC[Math.floor((n - 1) / 10)], S.dizTot) / 9,
    1,
  ];
}
const NF = 14;

// ── Phase 1: collecte des échantillons d'entraînement (folds A+B, tirages pool) ──
const samples = [];
const stProd = app.newStatisticalState();
const IDX = [0, 1, 2, 3, 4, 5, 13]; // poolAllW/M, pool24W/M, dec1000W/M, const
for (let i = 0; i < iC; i++) {
  const d = chrono[i];
  if (i >= iC - 5000 && i >= 500 && feeds(d.type) && Array.isArray(d.gagnants)) {
    const wd = weekdayOf(d);
    const win = new Set(d.gagnants);
    for (const n of d.gagnants) samples.push({ x: IDX.map(j => features(n, d.type, wd)[j]), y: 1 });
    let neg = 0;
    while (neg < 15) { const n = 1 + Math.floor(rnd() * NUM); if (!win.has(n)) { samples.push({ x: IDX.map(j => features(n, d.type, wd)[j]), y: 0 }); neg++; } }
  }
  updateS(d);
  app.updateStatisticalState(stProd, d);
}
console.log("Echantillons entrainement:", samples.length);

// ── Phase 2: SGD logistique (melange, lr faible, L2 forte) ──
const NF2 = IDX.length;
let w = Array(NF2).fill(0);
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
for (let ep = 0; ep < 3; ep++) {
  const lr = 0.08 / (1 + ep * 0.5);
  let loss = 0;
  for (let a = samples.length - 1; a > 0; a--) { const b = Math.floor(rnd() * (a + 1)); const t = samples[a]; samples[a] = samples[b]; samples[b] = t; }
  for (const s of samples) {
    let z = 0; for (let j = 0; j < NF2; j++) z += w[j] * s.x[j];
    const p = sigmoid(z);
    const g = p - s.y;
    loss += -(s.y * Math.log(p + 1e-12) + (1 - s.y) * Math.log(1 - p + 1e-12));
    for (let j = 0; j < NF2; j++) w[j] -= lr * (g * s.x[j] + 1e-3 * w[j]);
  }
  console.log("Epoch", ep + 1, "loss", (loss / samples.length).toFixed(4));
}
const FNAMES = ["poolAllW", "poolAllM", "pool24W", "pool24M", "dec1000W", "dec1000M", "const"];
console.log("Poids appris:", FNAMES.map((f, j) => f + "=" + w[j].toFixed(3)).join("  "));

// ── Phase 3: évaluation aveugle fold C ──
const acc = {};
const add = (k, h5, h10, g3) => { const a = acc[k] = acc[k] || { h5: 0, h10: 0, g3: 0, n: 0 }; a.h5 += h5; a.h10 += h10; a.g3 += g3; a.n++; };
function sharesList(vals) { let s = 0; for (let n = 1; n <= NUM; n++) s += Math.max(0, vals[n]); const o = Array(NUM + 1).fill(0); if (s > 0) for (let n = 1; n <= NUM; n++) o[n] = Math.max(0, vals[n]) / s; return o; }
function evalTop(sc, win) {
  const top = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (sc[b] - sc[a]) || (a - b)).slice(0, 10);
  let h5 = 0, h10 = 0;
  for (let k = 0; k < 10; k++) if (win.has(top[k])) { h10++; if (k < 5) h5++; }
  return { h5, h10 };
}
for (let i = iC; i < N; i++) {
  const d = chrono[i];
  if (isDig(d.type) && Array.isArray(d.gagnants)) {
    const wd = weekdayOf(d);
    const win = new Set(d.gagnants);
    const botScores = app.statisticalScoresFromState(stProd, d.type);
    const botSh = sharesList(botScores);
    const lrSc = Array(NUM + 1).fill(0);
    for (let n = 1; n <= NUM; n++) { const xf = features(n, d.type, wd); let z = 0; for (let j = 0; j < NF2; j++) z += w[j] * xf[IDX[j]]; lrSc[n] = sigmoid(z); }
    const lrSh = sharesList(lrSc);
    let r = evalTop(botScores, win); add("bot v7", r.h5, r.h10, r.h10 >= 3 ? 1 : 0);
    r = evalTop(lrSc, win); add("LR appris", r.h5, r.h10, r.h10 >= 3 ? 1 : 0);
    for (const wb of [0.5, 0.7]) {
      const comb = Array(NUM + 1).fill(0);
      for (let n = 1; n <= NUM; n++) comb[n] = wb * botSh[n] + (1 - wb) * lrSh[n];
      r = evalTop(comb, win); add("fus bot" + wb, r.h5, r.h10, r.h10 >= 3 ? 1 : 0);
    }
  }
  updateS(d);
  app.updateStatisticalState(stProd, d);
}
console.log("\nFold C Digital (n=" + acc["bot v7"].n + "):");
for (const k in acc) {
  const a = acc[k];
  const p5 = a.h5 / (5 * a.n), p10 = a.h10 / (10 * a.n);
  console.log(k.padEnd(12), "prec@5=" + pct(p5) + " x" + (p5 / BASE).toFixed(3), " prec@10=" + pct(p10) + " x" + (p10 / BASE).toFixed(3), " P>=3@10=" + pct(a.g3 / a.n));
}
console.log("\nObjectif x1,30: precision@5 = " + pct(BASE * 1.3) + " / precision@10 = " + pct(BASE * 1.3));
