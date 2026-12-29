// ═══════════════════════════════════════════════════════════
//  BACKTEST v7 — programme actuel (Bot pool Digital + global),
//  walk-forward strict sur toute la base (16 201 tirages).
//  - prediction avant mise a jour, chauffe 500 tirages
//  - Double Chance = max(gagnants, machine), jamais la somme
//  - selection des heures: profil trailing causal (retrecissement
//    m=2000 slots), joue si estimation >= 6,11%
//  - ROI: mise 100/ticket, gains PARIS_TABLE (ch5 / ch5dc)
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const app = require("./apprentissage");
const NUM = 90, BASE = 5 / NUM;
const pct = (x) => (100 * x).toFixed(2) + "%";
const chrono = db.draws.slice().reverse(), N = chrono.length;
const isDig = (t) => t.startsWith("Digital");
function foldOf(i) { return i < Math.floor(N / 3) ? "A" : (i < Math.floor(2 * N / 3) ? "B" : "C"); }
// Cotes DC officielles separees gagnants/machines (lonaci.ci, verifiees 29/12/2026):
// on paie le meilleur des deux gains. ch5dc: ratios 0,6/0,2 deduits des cotes 5N DC.
const GAINS = { ch5: { 2: 2000, 3: 10000, 4: 200000, 5: 5000000 }, ch5dcW: { 2: 1200, 3: 6000, 4: 120000, 5: 3000000 }, ch5dcM: { 2: 400, 3: 2000, 4: 40000, 5: 1000000 } };
function gainDC(ticket, d, kind) {
  const g = new Set(d.gagnants || []), m = new Set(d.machine || []);
  let hg = 0, hm = 0;
  for (const n of ticket) { if (g.has(n)) hg++; else if (m.has(n)) hm++; }
  if (kind === "ch5dc") return Math.max(GAINS.ch5dcW[hg] || 0, GAINS.ch5dcM[hm] || 0);
  return GAINS.ch5[hg] || 0;
}

const st = app.newStatisticalState();
// Profil trailing causal
const profT = {}; let gSlots = 0, gH10 = 0;
function estFor(type) {
  const gp = gSlots ? gH10 / gSlots : BASE;
  const p = profT[type];
  if (!p) return gp;
  return (p.h10 + 2000 * gp) / (p.slots + 2000);
}

const SUBS = ["ALL", "Dig", "Non", "A", "B", "B-Dig", "C", "C-Dig", "C-Non", "played★", "played★-C", "played★-Dig"];
const acc = {};
for (const s of SUBS) acc[s] = { n: 0, h5: 0, h10: 0, g3top10: 0, g3wheelDC: 0, gainCh5: 0, gainCh5dc: 0, gainWheelDC: 0 };
function add(sub, r) {
  const a = acc[sub]; a.n++; a.h5 += r.h5; a.h10 += r.h10;
  a.g3top10 += r.h10 >= 3 ? 1 : 0;
  a.g3wheelDC += r.wheelDC3 ? 1 : 0;
  a.gainCh5 += r.gainCh5; a.gainCh5dc += r.gainCh5dc; a.gainWheelDC += r.gainWheel;
}

const order = app.chronoOrder(db.draws); // vrai ordre chronologique (date+heure)
let processed = 0;
for (let i = 0; i < N; i++) {
  const d = db.draws[order[i]];
  const est = estFor(d.type); // avant observation de d (causal)
  if (processed >= 500 && Array.isArray(d.gagnants)) {
    const scores = app.statisticalScoresFromState(st, d.type);
    const top10 = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (scores[b] - scores[a]) || (a - b)).slice(0, 10);
    const win = new Set(d.gagnants);
    let h5 = 0, h10 = 0;
    for (let k = 0; k < 10; k++) if (win.has(top10[k])) { h10++; if (k < 5) h5++; }
    const top5 = top10.slice(0, 5);
    const wheel = app.buildTicketWheels(top10).tickets3;
    const gCh5 = gainDC(top5, d, "ch5");
    const gCh5dc = gainDC(top5, d, "ch5dc");
    let gWheel = 0, wheelDC3 = false;
    const mSet = new Set(d.machine || []);
    for (const t of wheel) {
      gWheel += gainDC(t, d, "ch5dc");
      let hg = 0, hm = 0;
      for (const n of t) { if (win.has(n)) hg++; else if (mSet.has(n)) hm++; }
      if (Math.max(hg, hm) >= 3) wheelDC3 = true;
    }
    const r = { h5, h10, gainCh5: gCh5, gainCh5dc: gCh5dc, gainWheel: gWheel, wheelDC3 };
    const fold = foldOf(i), dig = isDig(d.type);
    add("ALL", r);
    add(dig ? "Dig" : "Non", r);
    add(fold, r);
    if (fold === "C") add(dig ? "C-Dig" : "C-Non", r);
    if (fold === "B" && dig) add("B-Dig", r);
    if (est >= 0.0611) {
      add("played★", r);
      if (fold === "C") add("played★-C", r);
      if (dig) add("played★-Dig", r);
    }
    // Mise a jour profil trailing APRES prediction
    const p = profT[d.type] = profT[d.type] || { h10: 0, slots: 0 };
    p.h10 += h10; p.slots += 10; gH10 += h10; gSlots += 10;
  }
  app.updateStatisticalState(st, d);
  processed++;
}

console.log("BACKTEST v7 — tirages scores (apres chauffe 500):", acc.ALL.n, "sur", N);
console.log("\nsous-ensemble   n      prec@5            prec@10           P(>=3 top10 G)  P(roue>=3 DC)   ROI ch5 1tick  ROI ch5dc 1tick  ROI roue3 ch5dc");
for (const s of SUBS) {
  const a = acc[s];
  if (!a.n) continue;
  const p5 = a.h5 / (5 * a.n), p10 = a.h10 / (10 * a.n);
  const roi = (g, stakes) => (((g / stakes) - 1) * 100).toFixed(1) + "%";
  console.log(
    s.padEnd(14),
    String(a.n).padStart(6),
    (pct(p5) + " x" + (p5 / BASE).toFixed(3)).padEnd(18),
    (pct(p10) + " x" + (p10 / BASE).toFixed(3)).padEnd(18),
    pct(a.g3top10 / a.n).padEnd(13),
    pct(a.g3wheelDC / a.n).padEnd(13),
    roi(a.gainCh5, 100 * a.n).padEnd(13),
    roi(a.gainCh5dc, 100 * a.n).padEnd(15),
    roi(a.gainWheelDC, 300 * a.n)
  );
}
console.log("\nLecture: prec@k = hits par numero propose (hasard 5,56%). ROI = gains/mises - 1 (mise 100/ticket).");
console.log("DC = max(gagnants, machine). Selection ★ = profil trailing >= 6,11% (causal, sans fuite).");
