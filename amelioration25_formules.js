// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 25 — classement des formules par ROI reel
//  Tous les types de paris (cotes officielles lonaci.ci/lotobonheur.ci,
//  DC = deux cotes separees G/M, gain = max des deux) + PERM 2N/3N sur 10.
//  Segments: Digital fold C, heures ★ causales du fold C.
//  Ticket = top-pick du Bot v7.24000. Chance+ DC: ratios deduits (0,6/0,4 et 0,6/0,2).
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const app = require("./apprentissage");
const NUM = 90, BASE = 5 / NUM;
const chrono = db.draws.slice().reverse(), N = chrono.length;
const iC = Math.floor(2 * N / 3);
const isDig = (t) => t.startsWith("Digital");
const TYPES = [
  ["1n", 1, { 1: 1100 }, null],
  ["2n", 2, { 2: 24000 }, null],
  ["3n", 3, { 3: 200000 }, null],
  ["4n", 4, { 4: 500000 }, null],
  ["5n", 5, { 5: 4000000 }, null],
  ["ch3", 3, { 2: 6000, 3: 175000 }, null],
  ["ch4", 4, { 2: 3000, 3: 30000, 4: 1000000 }, null],
  ["ch5", 5, { 2: 2000, 3: 10000, 4: 200000, 5: 5000000 }, null],
  ["1ndc", 1, { 1: 600 }, { 1: 400 }],
  ["2ndc", 2, { 2: 14000 }, { 2: 10000 }],
  ["3ndc", 3, { 3: 120000 }, { 3: 80000 }],
  ["4ndc", 4, { 4: 300000 }, { 4: 200000 }],
  ["5ndc", 5, { 5: 3000000 }, { 5: 1000000 }],
  ["ch3dc", 3, { 2: 3600, 3: 105000 }, { 2: 2400, 3: 70000 }],
  ["ch4dc", 4, { 2: 1800, 3: 18000, 4: 600000 }, { 2: 1200, 3: 12000, 4: 400000 }],
  ["ch5dc", 5, { 2: 1200, 3: 6000, 4: 120000, 5: 3000000 }, { 2: 400, 3: 2000, 4: 40000, 5: 1000000 }],
  ["PERM2N/10", 10, null, null],
  ["PERM3N/10", 10, null, null],
];
const C2 = (n) => n < 2 ? 0 : n * (n - 1) / 2;
const C3 = (n) => n < 3 ? 0 : n * (n - 1) * (n - 2) / 6;
const stakes = { "PERM2N/10": 45 * 100, "PERM3N/10": 120 * 100 };

const st = app.newStatisticalState();
const profT = {}; let gSlots = 0, gH10 = 0;
function estFor(type) {
  const gp = gSlots ? gH10 / gSlots : BASE;
  const p = profT[type];
  return p ? (p.h10 + 2000 * gp) / (p.slots + 2000) : gp;
}
const segs = ["C-Dig", "★-C"];
const acc = {};
for (const s of segs) { acc[s] = {}; for (const [name] of TYPES) acc[s][name] = { g: 0, stake: 0, win: 0, n: 0 }; }
function addRes(seg, name, gain, stake) {
  const a = acc[seg][name]; a.g += gain; a.stake += stake; a.win += gain > 0 ? 1 : 0; a.n++;
}

let processed = 0;
for (let i = 0; i < N; i++) {
  const d = chrono[i];
  const est = estFor(d.type);
  if (processed >= 500 && Array.isArray(d.gagnants) && i >= iC && isDig(d.type)) {
    const scores = app.statisticalScoresFromState(st, d.type);
    const top10 = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (scores[b] - scores[a]) || (a - b)).slice(0, 10);
    const win = new Set(d.gagnants), mach = new Set(d.machine || []);
    const segList = ["C-Dig"];
    if (est >= 0.0611) segList.push("★-C");
    // hits par prefixe
    const hW = [0], hM = [0];
    for (let k = 0; k < 10; k++) { hW.push(hW[k] + (win.has(top10[k]) ? 1 : 0)); hM.push(hM[k] + (mach.has(top10[k]) ? 1 : 0)); }
    for (const seg of segList) {
      for (const [name, pick, gW, gM] of TYPES) {
        let gain;
        if (name === "PERM2N/10") gain = C2(hW[10]) * 24000;
        else if (name === "PERM3N/10") gain = C3(hW[10]) * 200000;
        else if (gM) gain = Math.max(gW[hW[pick]] || 0, gM[hM[pick]] || 0);
        else gain = gW[hW[pick]] || 0;
        addRes(seg, name, gain, stakes[name] || 100);
      }
    }
    // profil trailing (apres prediction), tous types
    const p = profT[d.type] = profT[d.type] || { h10: 0, slots: 0 };
    p.h10 += hW[10]; p.slots += 10; gH10 += hW[10]; gSlots += 10;
  } else if (processed >= 500 && Array.isArray(d.gagnants)) {
    // profil trailing pour tous les tirages (coherent avec backtest_v7)
    const scores = app.statisticalScoresFromState(st, d.type);
    const top10 = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (scores[b] - scores[a]) || (a - b)).slice(0, 10);
    const win = new Set(d.gagnants);
    let h10 = 0; for (const n of top10) if (win.has(n)) h10++;
    const p = profT[d.type] = profT[d.type] || { h10: 0, slots: 0 };
    p.h10 += h10; p.slots += 10; gH10 += h10; gSlots += 10;
  }
  app.updateStatisticalState(st, d);
  processed++;
}

for (const seg of segs) {
  console.log("\n=== " + seg + " — formules classées par ROI (ticket Bot, cotes officielles) ===");
  console.log("formule        ROI         P(gain>0)/tirage   gains totaux (FCFA)");
  const rows = TYPES.map(([name]) => {
    const a = acc[seg][name];
    return { name, roi: a.stake ? (a.g / a.stake - 1) * 100 : 0, pf: a.n ? a.win / a.n : 0, g: a.g, n: a.n };
  }).sort((x, y) => y.roi - x.roi);
  for (const r of rows) console.log(r.name.padEnd(12), (r.roi.toFixed(1) + "%").padEnd(11), (100 * r.pf).toFixed(2) + "%".padEnd(17), r.g.toLocaleString("fr-FR").replace(/,/g, " "));
  console.log("tirages:", rows[0].n);
}
console.log("\nLecture: ROI = gains/mises - 1 sur tout le segment. PERM = meme esperance/franc que le pari simple equiv.",);
