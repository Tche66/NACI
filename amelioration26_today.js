// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 26 — features testees dans le VRAI ordre chronologique
//  (date + heure de jeu). L'ordre db inverse (23h avant 7h) invalidait
//  le test "aujourd'hui" d'exp21. Features: todayPool, todayWin,
//  slot1W (frequence 1ere boule), slot1Both (gagnants+machine slot1),
//  trend2026 (frequence 2026 moins avant 2026). Blend lambda sur base v7.
//  Adoption si gain prec@5 folds B ET C (Digital), sans degrader @10.
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const app = require("./apprentissage");
const NUM = 90, BASE = 5 / NUM;
const pct = (x) => (100 * x).toFixed(2) + "%";
const isDig = (t) => t.startsWith("Digital");
const feeds = (t) => isDig(t) || t.startsWith("Special Weekend");
function heureOf(t) { const m = t.match(/(\d+)h/g); return m ? parseInt(m[m.length - 1], 10) : 12; }
function dateKey(s) { const p = s.match(/(\d{2})\/(\d{2})\/(\d{4})/); return p ? (+p[3]) * 10000 + (+p[2]) * 100 + (+p[1]) : 0; }
// Ordre chronologique vrai: date asc, heure asc (stable)
const ordered = db.draws.slice().reverse()
  .map((d, idx) => ({ d, idx }))
  .sort((a, b) => (dateKey(a.d.date) - dateKey(b.d.date)) || (heureOf(a.d.type) - heureOf(b.d.type)) || (a.idx - b.idx))
  .map(x => x.d);
const N = ordered.length;
function foldOf(i) { return i < Math.floor(N / 3) ? "A" : (i < Math.floor(2 * N / 3) ? "B" : "C"); }

const st = app.newStatisticalState();
const mk = () => Array(NUM + 1).fill(0);
const slot1W = mk(), slot1M = mk();
let slot1WT = 0, slot1MT = 0;
const pool26 = mk(), poolPre = mk();
let t26 = 0, tPre = 0;
let todayDate = null, todayPoolSet = new Set(), todayWinSet = new Set();

const LAMBDAS = [0.05, 0.1, 0.2, 0.35];
const FEATS = ["todayPool", "todayWin", "slot1W", "slot1Both", "trend"];
const CONFIGS = [{ key: "base v7", feat: null, lam: 0 }];
for (const f of FEATS) for (const l of LAMBDAS) CONFIGS.push({ key: f + " l=" + l, feat: f, lam: l });
const acc = {};
for (const c of CONFIGS) acc[c.key] = {};
const add = (key, fold, h5, h10) => { const a = acc[key][fold] = acc[key][fold] || { h5: 0, h10: 0, n: 0 }; a.h5 += h5; a.h10 += h10; a.n++; };
function shares(raw) { let s = 0; for (let n = 1; n <= NUM; n++) s += Math.max(0, raw[n] || 0); const o = Array(NUM + 1).fill(0); if (s > 0) for (let n = 1; n <= NUM; n++) o[n] = Math.max(0, raw[n] || 0) / s; return o; }
function top10from(sc) { return [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (sc[b] - sc[a]) || (a - b)).slice(0, 10); }

let processed = 0;
for (let i = 0; i < N; i++) {
  const d = ordered[i];
  if (d.date !== todayDate) { todayDate = d.date; todayPoolSet = new Set(); todayWinSet = new Set(); }
  if (processed >= 500 && isDig(d.type) && Array.isArray(d.gagnants)) {
    const baseShares = shares(app.statisticalScoresFromState(st, d.type));
    const rawF = {};
    rawF.todayPool = mk(); for (const n of todayPoolSet) rawF.todayPool[n] = 1;
    rawF.todayWin = mk(); for (const n of todayWinSet) rawF.todayWin[n] = 1;
    rawF.slot1W = [...Array(NUM + 1)].map((_, n) => slot1WT ? slot1W[n] / slot1WT : 0);
    rawF.slot1Both = [...Array(NUM + 1)].map((_, n) => ((slot1WT ? slot1W[n] / slot1WT : 0) + (slot1MT ? slot1M[n] / slot1MT : 0)) / 2);
    rawF.trend = [...Array(NUM + 1)].map((_, n) => Math.max(0, (t26 ? pool26[n] / t26 : 0) - (tPre ? poolPre[n] / tPre : 0)));
    const featShares = {};
    for (const f of FEATS) featShares[f] = shares(rawF[f]);
    const win = new Set(d.gagnants);
    const fold = foldOf(i);
    for (const c of CONFIGS) {
      let sc = baseShares;
      if (c.feat) { sc = Array(NUM + 1).fill(0); const fs = featShares[c.feat]; for (let n = 1; n <= NUM; n++) sc[n] = (1 - c.lam) * baseShares[n] + c.lam * fs[n]; }
      const top = top10from(sc);
      let h5 = 0, h10 = 0;
      for (let k = 0; k < 10; k++) if (win.has(top[k])) { h10++; if (k < 5) h5++; }
      add(c.key, fold, h5, h10);
    }
  }
  app.updateStatisticalState(st, d);
  if (feeds(d.type) && Array.isArray(d.gagnants)) {
    const yr = +d.date.slice(6);
    if (d.gagnants[0]) { slot1W[d.gagnants[0]]++; slot1WT++; }
    if (d.machine && d.machine[0]) { slot1M[d.machine[0]]++; slot1MT++; }
    const appeared = new Set(d.gagnants);
    if (d.machine) for (const n of d.machine) appeared.add(n);
    for (const n of appeared) {
      todayPoolSet.add(n);
      if (yr >= 2026) { pool26[n]++; t26++; } else { poolPre[n]++; tPre++; }
    }
    for (const n of d.gagnants) todayWinSet.add(n);
    if (d.machine && d.machine[0] && yr >= 2026) { /* machine deja comptee via appeared */ }
  }
  processed++;
}

console.log("config              B prec@5      B prec@10     C prec@5      C prec@10     B+C prec@5");
for (const c of CONFIGS) {
  const aB = acc[c.key].B, aC = acc[c.key].C;
  if (!aB || !aC) continue;
  const p5B = aB.h5 / (5 * aB.n), p10B = aB.h10 / (10 * aB.n), p5C = aC.h5 / (5 * aC.n), p10C = aC.h10 / (10 * aC.n);
  const p5BC = (aB.h5 + aC.h5) / (5 * (aB.n + aC.n));
  console.log(c.key.padEnd(20), (pct(p5B) + " x" + (p5B / BASE).toFixed(3)).padEnd(14), (pct(p10B) + " x" + (p10B / BASE).toFixed(3)).padEnd(14), (pct(p5C) + " x" + (p5C / BASE).toFixed(3)).padEnd(14), (pct(p10C) + " x" + (p10C / BASE).toFixed(3)).padEnd(14), pct(p5BC) + " x" + (p5BC / BASE).toFixed(3));
}
