// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 21 — features additionnelles au-dela du pool v7
//  Base = scores de production v7 (apprentissage.js). Chaque feature
//  candidate est normalisee en parts (somme=1) et ajoutee:
//    score = (1-lambda)*base + lambda*feature
//  Features: gap (tirages pool depuis derniere apparition), typePool
//  (frequence du type exact, retrecie), today (apparu plus tot aujourd'hui
//  dans le pool), term (terminaisons du pool), diz (collections du pool),
//  trans (transitions depuis les gagnants du tirage pool precedent).
//  Adoption: gain precision@5 sur B ET C (Digital), sans degrader @10.
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const app = require("./apprentissage");
const NUM = 90, BASE = 5 / NUM;
const pct = (x) => (100 * x).toFixed(2) + "%";
const chrono = db.draws.slice().reverse(), N = chrono.length;
const isDig = (t) => t.startsWith("Digital");
const feeds = (t) => isDig(t) || t.startsWith("Special Weekend");
function foldOf(i) { return i < Math.floor(N / 3) ? "A" : (i < Math.floor(2 * N / 3) ? "B" : "C"); }

// Verification d'ordre intra-journee (chronologie reelle de la base)
{
  const byDate = {};
  for (const d of db.draws) { byDate[d.date] = byDate[d.date] || []; byDate[d.date].push(d.type); }
  const sample = Object.keys(byDate).slice(0, 3).map(k => k + ": [" + byDate[k].slice(0, 6).join(", ") + "...]");
  console.log("Ordre intra-journee dans db.draws (newest-first):", sample.join(" | "));
}

const LAMBDAS = [0.05, 0.1, 0.2, 0.35];
const FEATS = ["gap", "typePool", "today", "term", "diz", "trans"];
const CONFIGS = [{ key: "base v7", feat: null, lam: 0 }];
for (const f of FEATS) for (const l of LAMBDAS) CONFIGS.push({ key: f + " l=" + l, feat: f, lam: l });

const st = app.newStatisticalState();
const lastSeenPool = Array(NUM + 1).fill(0); // index compteur pool
let poolIdx = 0;
const typePool = {}; // type -> {c:[], tot}
const termC = Array(10).fill(0), dizC = Array(10).fill(0);
let termTot = 0, dizTot = 0;
const trans = Array.from({ length: NUM + 1 }, () => new Int32Array(NUM + 1));
const transRowTot = Array(NUM + 1).fill(0);
let prevPoolWinners = [];
let todayDate = null, todaySet = new Set();

const acc = {};
for (const c of CONFIGS) acc[c.key] = {};
const add = (key, fold, h5, h10, g3) => { const a = acc[key][fold] = acc[key][fold] || { h5: 0, h10: 0, g3: 0, n: 0 }; a.h5 += h5; a.h10 += h10; a.g3 += g3; a.n++; };
function shares(raw) {
  let s = 0; for (let n = 1; n <= NUM; n++) s += Math.max(0, raw[n] || 0);
  const o = Array(NUM + 1).fill(0);
  if (s > 0) for (let n = 1; n <= NUM; n++) o[n] = Math.max(0, raw[n] || 0) / s;
  return o;
}
function top10from(scores) {
  return [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (scores[b] - scores[a]) || (a - b)).slice(0, 10);
}

let processed = 0;
for (let i = 0; i < N; i++) {
  const d = chrono[i];
  if (d.date !== todayDate) { todayDate = d.date; todaySet = new Set(); }
  if (processed >= 500 && isDig(d.type) && Array.isArray(d.gagnants)) {
    const baseScores = app.statisticalScoresFromState(st, d.type);
    let bs = 0; for (let n = 1; n <= NUM; n++) bs += Math.max(0, baseScores[n]);
    const baseShares = Array(NUM + 1).fill(0);
    if (bs > 0) for (let n = 1; n <= NUM; n++) baseShares[n] = Math.max(0, baseScores[n]) / bs;
    // Features brutes
    const rawF = {};
    rawF.gap = Array(NUM + 1).fill(0);
    for (let n = 1; n <= NUM; n++) rawF.gap[n] = poolIdx - lastSeenPool[n];
    const tp = typePool[d.type];
    rawF.typePool = Array(NUM + 1).fill(0);
    const M = 500;
    for (let n = 1; n <= NUM; n++) {
      const pf = st.poolAllTot ? st.poolAll[n] / st.poolAllTot : 0;
      rawF.typePool[n] = tp ? (tp.c[n] + M * pf) / (tp.tot + M) : pf;
    }
    rawF.today = Array(NUM + 1).fill(0);
    for (const n of todaySet) rawF.today[n] = 1;
    rawF.term = Array(NUM + 1).fill(0); rawF.diz = Array(NUM + 1).fill(0);
    for (let n = 1; n <= NUM; n++) { rawF.term[n] = termTot ? termC[n % 10] / termTot : 0; rawF.diz[n] = dizTot ? dizC[Math.floor((n - 1) / 10)] / dizTot : 0; }
    rawF.trans = Array(NUM + 1).fill(0);
    for (const a of prevPoolWinners) for (let n = 1; n <= NUM; n++) rawF.trans[n] += trans[a][n] / (transRowTot[a] + 1);
    const featShares = {};
    for (const f of FEATS) featShares[f] = shares(rawF[f]);

    const win = new Set(d.gagnants);
    const fold = foldOf(i);
    for (const c of CONFIGS) {
      let sc;
      if (!c.feat) sc = baseShares;
      else { sc = Array(NUM + 1).fill(0); const fs = featShares[c.feat]; for (let n = 1; n <= NUM; n++) sc[n] = (1 - c.lam) * baseShares[n] + c.lam * fs[n]; }
      const top = top10from(sc);
      let h5 = 0, h10 = 0;
      for (let k = 0; k < 10; k++) if (win.has(top[k])) { h10++; if (k < 5) h5++; }
      add(c.key, fold, h5, h10, h10 >= 3 ? 1 : 0);
    }
  }
  // Mise a jour etat production + features (apres prediction)
  app.updateStatisticalState(st, d);
  if (feeds(d.type) && Array.isArray(d.gagnants)) {
    poolIdx++;
    const appeared = new Set(d.gagnants);
    if (Array.isArray(d.machine)) for (const n of d.machine) appeared.add(n);
    for (const n of appeared) { lastSeenPool[n] = poolIdx; todaySet.add(n); }
    const tp = typePool[d.type] = typePool[d.type] || { c: Array(NUM + 1).fill(0), tot: 0 };
    for (const n of appeared) { tp.c[n]++; tp.tot++; termC[n % 10]++; termTot++; dizC[Math.floor((n - 1) / 10)]++; dizTot++; }
    for (const a of prevPoolWinners) { for (const b of d.gagnants) trans[a][b]++; transRowTot[a] += d.gagnants.length; }
    prevPoolWinners = d.gagnants.slice();
  }
  processed++;
}

console.log("\nconfig              B prec@5      B prec@10     C prec@5      C prec@10     B+C prec@5    C P>=3@10");
for (const c of CONFIGS) {
  const aB = acc[c.key].B, aC = acc[c.key].C;
  if (!aB || !aC) continue;
  const p5B = aB.h5 / (5 * aB.n), p10B = aB.h10 / (10 * aB.n), p5C = aC.h5 / (5 * aC.n), p10C = aC.h10 / (10 * aC.n);
  const p5BC = (aB.h5 + aC.h5) / (5 * (aB.n + aC.n));
  console.log(c.key.padEnd(20), (pct(p5B) + " x" + (p5B / BASE).toFixed(3)).padEnd(14), (pct(p10B) + " x" + (p10B / BASE).toFixed(3)).padEnd(14), (pct(p5C) + " x" + (p5C / BASE).toFixed(3)).padEnd(14), (pct(p10C) + " x" + (p10C / BASE).toFixed(3)).padEnd(14), (pct(p5BC) + " x" + (p5BC / BASE).toFixed(3)).padEnd(13), pct(aC.g3 / aC.n));
}
