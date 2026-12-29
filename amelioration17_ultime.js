// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 17 — Programme ULTIME v7 (candidats, walk-forward strict)
//  A) Experts probabilistes multiples + ponderation Hedge en ligne
//     (Digital / Non-Digital separes) vs ensemble fixe v6
//  B) Politique selective: ne jouer une heure que si la precision trailing
//     estimee (passe seul, shrinkage hierarchique) depasse un seuil
//  C) ROI empirique des tickets (roue core-3 vs ticket unique), modes ch5/ch5dc
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const ap = require("./apprentissage");
const NUM = 90, BASE = 5 / NUM;
const chrono = db.draws.slice().reverse(), N = chrono.length;
const pct = (x) => (100 * x).toFixed(2) + "%";
const mk = () => Array(NUM + 1).fill(0);
const types = [...new Set(chrono.map(d => d.type))];

// ---------- Etats experts ----------
const gC = mk(); let gD = 0;
function decState(hl) { return { f: Math.pow(0.5, 1 / hl), w: mk(), sum: 0 }; }
const gDec1000 = decState(1000), gDec2000 = decState(2000), gDec5000 = decState(5000);
const digPool = mk(); let digPoolTot = 0;
const digPool24 = mk(); let digPool24Tot = 0;
const digG = mk(); let digGD = 0;
const digDec300 = decState(300), digDec1000 = decState(1000), digDec2500 = decState(2500);
const nonPool = mk(); let nonPoolTot = 0;
const catC = {}, catD = {}, typeC = {}, typeD = {};
for (const t of types) { typeC[t] = mk(); typeD[t] = 0; const c = ap.getCategoryForType(t); catC[c] = catC[c] || mk(); catD[c] = catD[c] || 0; }

function distFromCounts(counts, totSlots) { const o = mk(); if (totSlots > 0) for (let n = 1; n <= NUM; n++) o[n] = counts[n] / totSlots; return o; }
function distFromDec(s) { const o = mk(); if (s.sum > 0) for (let n = 1; n <= NUM; n++) o[n] = s.w[n] / s.sum; return o; }
function distShrink(counts, draws, priorDist, k) {
  const o = mk(); let tot = 0;
  for (let n = 1; n <= NUM; n++) { o[n] = counts[n] + 5 * k * priorDist[n]; tot += o[n]; }
  if (tot > 0) for (let n = 1; n <= NUM; n++) o[n] /= tot;
  return o;
}
function expertDists(d) {
  const isDig = ap.isDigitalType(d.type);
  const pG = distFromCounts(gC, 5 * gD);
  if (isDig) {
    return [
      distFromCounts(digPool, digPoolTot),
      digPool24Tot ? distFromCounts(digPool24, digPool24Tot) : distFromCounts(digPool, digPoolTot),
      distFromDec(digDec1000),
      distFromDec(digDec300),
      distFromDec(digDec2500),
      distFromCounts(digG, 5 * digGD),
      pG,
    ];
  }
  const cat = ap.getCategoryForType(d.type);
  return [
    pG,
    distFromDec(gDec2000),
    distFromDec(gDec5000),
    distFromDec(gDec1000),
    distShrink(catC[cat] || mk(), catD[cat] || 0, pG, 100),
    distShrink(typeC[d.type], typeD[d.type], pG, 100),
    distFromCounts(nonPool, nonPoolTot),
  ];
}
const mixDist = (dists, weights) => { const o = mk(); for (let e = 0; e < dists.length; e++) { const w = weights[e]; if (!w) continue; for (let n = 1; n <= NUM; n++) o[n] += w * dists[e][n]; } return o; };
const ETAS = [0.01, 0.03, 0.08];
function newHedge(nExp) { return { wDig: Array(nExp).fill(1 / nExp), wNon: Array(nExp).fill(1 / nExp) }; }
const hedges = ETAS.map(() => newHedge(7));
const uni = Array(7).fill(1 / 7);
function hedgeUpdate(weights, dists, gagnants, eta) {
  const scores = dists.map(dist => { let s = 0; for (const n of gagnants) s += Math.log(Math.max(dist[n], 1e-9)); return s; });
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  let sum = 0; const nw = weights.map((w, e) => { const v = w * Math.exp(eta * (scores[e] - mean)); sum += v; return v; });
  return nw.map(v => 0.98 * (v / sum) + 0.02 / weights.length); // plancher 2% uniforme total
}
function topkSet(scores, k) {
  const best = [];
  for (let n = 1; n <= NUM; n++) { const s = scores[n]; if (best.length < k) best.push([s, n]); else { let mi = 0; for (let j = 1; j < k; j++) if (best[j][0] < best[mi][0]) mi = j; if (s > best[mi][0]) best[mi] = [s, n]; } }
  return new Set(best.map(b => b[1]));
}
function foldOf(i) { return i < Math.floor(N / 3) ? "A" : (i < Math.floor(2 * N / 3) ? "B" : "C"); }

// accumulateurs variantes
const VARIANTS = ["v6fixe", "uniforme", "hedge.01", "hedge.03", "hedge.08"];
const acc = {};
function accInit(v, f, g) { acc[v + "|" + f + "|" + g] = { h5: 0, h10: 0, g3: 0, ll: 0, n: 0 }; }
for (const v of VARIANTS) for (const f of ["A", "B", "C", "ALL"]) for (const g of ["Dig", "Non", "ALL"]) accInit(v, f, g);
function addAcc(v, f, g, scores, d) {
  const top5 = topkSet(scores, 5), top10 = topkSet(scores, 10);
  let h5 = 0, h10 = 0, ll = 0;
  for (const n of d.gagnants) { if (top5.has(n)) h5++; if (top10.has(n)) h10++; ll += Math.log(Math.max(scores[n], 1e-9)); }
  for (const ff of [f, "ALL"]) for (const gg of [g, "ALL"]) {
    const a = acc[v + "|" + ff + "|" + gg]; a.h5 += h5; a.h10 += h10; a.g3 += h10 >= 3 ? 1 : 0; a.ll += ll; a.n++;
  }
}
// pour la politique selective + ROI: tirages scores v6 (top10 classe + hits)
const scoredRows = [];
let processed = 0;
for (let i = 0; i < N; i++) {
  const d = chrono[i]; const isDig = ap.isDigitalType(d.type); const grp = isDig ? "Dig" : "Non"; const fold = foldOf(i);
  if (processed >= 500 && Array.isArray(d.gagnants)) {
    const dists = expertDists(d);
    const v6dist = isDig ? mixDist(dists, [1/3, 1/3, 1/3, 0, 0, 0, 0]) : dists[0];
    addAcc("v6fixe", fold, grp, v6dist, d);
    addAcc("uniforme", fold, grp, mixDist(dists, uni), d);
    ETAS.forEach((eta, hi) => {
      const wts = isDig ? hedges[hi].wDig : hedges[hi].wNon;
      addAcc(["hedge.01", "hedge.03", "hedge.08"][hi], fold, grp, mixDist(dists, wts), d);
    });
    // ligne scoree v6 pour B/C
    const top10 = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (v6dist[b] - v6dist[a]) || (a - b)).slice(0, 10);
    const set10 = new Set(top10), set5 = new Set(top10.slice(0, 5));
    let h10 = 0, h5 = 0;
    for (const n of d.gagnants) { if (set10.has(n)) h10++; if (set5.has(n)) h5++; }
    scoredRows.push({ i, date: d.date, type: d.type, cat: ap.getCategoryForType(d.type), grp, fold, top10, gagnants: d.gagnants, machine: d.machine || [], h10, h5 });
    // updates hedge apres prediction
    ETAS.forEach((eta, hi) => {
      if (isDig) hedges[hi].wDig = hedgeUpdate(hedges[hi].wDig, dists, d.gagnants, eta);
      else hedges[hi].wNon = hedgeUpdate(hedges[hi].wNon, dists, d.gagnants, eta);
    });
  }
  // ---- update etats ----
  const cat = ap.getCategoryForType(d.type);
  for (const n of d.gagnants) { gC[n]++; typeC[d.type][n]++; catC[cat][n]++; }
  gD++; typeD[d.type]++; catD[cat]++;
  for (const s of [gDec1000, gDec2000, gDec5000]) { for (let n = 1; n <= NUM; n++) s.w[n] *= s.f; s.sum *= s.f; for (const n of d.gagnants) s.w[n]++; s.sum += 5; }
  if (isDig) {
    for (const n of d.gagnants) { digPool[n]++; digPoolTot++; digG[n]++; if (+d.date.slice(6) >= 2024) { digPool24[n]++; digPool24Tot++; } }
    if (d.machine) for (const n of d.machine) { digPool[n]++; digPoolTot++; if (+d.date.slice(6) >= 2024) { digPool24[n]++; digPool24Tot++; } }
    for (const s of [digDec300, digDec1000, digDec2500]) {
      for (let n = 1; n <= NUM; n++) s.w[n] *= s.f; s.sum *= s.f;
      for (const n of d.gagnants) { s.w[n]++; s.sum++; }
      if (d.machine) for (const n of d.machine) { s.w[n]++; s.sum++; }
    }
    digGD++;
  } else {
    for (const n of d.gagnants) { nonPool[n]++; nonPoolTot++; }
    if (d.machine) for (const n of d.machine) { nonPool[n]++; nonPoolTot++; }
  }
  processed++;
}
console.log("=== A) Experts adaptatifs vs v6 fixe ===");
console.log("variante".padEnd(12), "fold/grp".padEnd(10), "prec@5".padEnd(16), "prec@10".padEnd(16), "P>=3@10".padEnd(12), "loglik/gagnant");
for (const v of VARIANTS) {
  for (const [f, g] of [["ALL", "ALL"], ["C", "ALL"], ["C", "Dig"], ["C", "Non"], ["B", "ALL"]]) {
    const a = acc[v + "|" + f + "|" + g]; if (!a || !a.n) continue;
    const p5 = a.h5 / (5 * a.n), p10 = a.h10 / (10 * a.n);
    console.log(v.padEnd(12), (f + "/" + g).padEnd(10), (pct(p5) + " x" + (p5 / BASE).toFixed(3)).padEnd(16), (pct(p10) + " x" + (p10 / BASE).toFixed(3)).padEnd(16), pct(a.g3 / a.n).padEnd(12), (a.ll / (5 * a.n)).toFixed(4));
  }
  console.log();
}
console.log("poids finaux hedge.03 Dig:", hedges[1].wDig.map(x => x.toFixed(2)).join("/"), " Non:", hedges[1].wNon.map(x => x.toFixed(2)).join("/"));
console.log("(experts Dig: poolAll pool24 dec1000 dec300 dec2500 digG global | Non: global dec2000 dec5000 dec1000 catShrink typeShrink nonPool)");

// ---------- B) Politique selective ----------
console.log("\n=== B) Politique selective (precision@10 trailing, shrinkage) ===");
function runPolicy(tau, mSlots) {
  const stG = { h: 0, s: 0 }, stGrp = {}, stCat = {}, stType = {};
  const get = (m, k) => m[k] || (m[k] = { h: 0, s: 0 });
  const est = (r) => {
    const gp = stG.s ? stG.h / stG.s : BASE;
    const lvl = (stt) => { const slots = stt.s; return gp + (slots ? (stt.h / slots - gp) : 0) * (slots / (slots + mSlots)); };
    const eGrp = lvl(get(stGrp, r.grp)), eCat = lvl(get(stCat, r.cat)), eType = lvl(get(stType, r.type));
    // hierarchie: type si beaucoup de donnees, sinon cat, sinon groupe
    const sType = get(stType, r.type).s;
    return sType >= 1000 ? eType : (get(stCat, r.cat).s >= 1000 ? eCat : eGrp);
  };
  let played = 0, n = 0, ph10 = 0, ph5 = 0, pg3 = 0;
  let playedC = 0, nC = 0, ph10C = 0, pg3C = 0;
  for (const r of scoredRows) {
    const e = est(r);
    if (e >= tau) {
      played++; ph10 += r.h10; ph5 += r.h5; if (r.h10 >= 3) pg3++;
      if (r.fold === "C") { playedC++; ph10C += r.h10; if (r.h10 >= 3) pg3C++; }
    }
    if (r.fold === "C") nC++;
    n++;
    const upd = (stt) => { stt.h += r.h10; stt.s += 10; };
    upd(stG); upd(get(stGrp, r.grp)); upd(get(stCat, r.cat)); upd(get(stType, r.type));
  }
  return { frac: played / n, p10: played ? ph10 / (10 * played) : 0, p5: played ? ph5 / (5 * played) : 0, g3: played ? pg3 / played : 0, fracC: nC ? playedC / nC : 0, p10C: playedC ? ph10C / (10 * playedC) : 0, g3C: playedC ? pg3C / playedC : 0 };
}
for (const tau of [0, BASE, 0.058, 0.06, 0.0611, 0.065]) {
  const r = runPolicy(tau, 2000);
  console.log(" tau=" + (tau * 100).toFixed(2) + "%  joue=" + pct(r.frac) + " des tirages  prec@10 joue=" + pct(r.p10) + " x" + (r.p10 / BASE).toFixed(3) + "  prec@5=" + pct(r.p5) + " x" + (r.p5 / BASE).toFixed(3) + "  P>=3@10 joue=" + pct(r.g3) + " | foldC: joue=" + pct(r.fracC) + " prec@10=" + pct(r.p10C) + " x" + (r.p10C / BASE).toFixed(3) + " P>=3=" + pct(r.g3C));
}
// reference: toujours jouer Digital seulement
{
  const rows = scoredRows.filter(r => r.grp === "Dig");
  const h10 = rows.reduce((s, r) => s + r.h10, 0), g3 = rows.filter(r => r.h10 >= 3).length;
  const rowsC = rows.filter(r => r.fold === "C");
  const h10C = rowsC.reduce((s, r) => s + r.h10, 0), g3C = rowsC.filter(r => r.h10 >= 3).length;
  console.log(" Digital seul: frac=" + pct(rows.length / scoredRows.length) + " prec@10=" + pct(h10 / (10 * rows.length)) + " x" + (h10 / (10 * rows.length) / BASE).toFixed(3) + " P>=3=" + pct(g3 / rows.length) + " | foldC prec@10=" + pct(h10C / (10 * rowsC.length)) + " x" + (h10C / (10 * rowsC.length) / BASE).toFixed(3) + " P>=3=" + pct(g3C / rowsC.length));
}

// ---------- C) ROI tickets ----------
console.log("\n=== C) ROI empirique (gains PARIS_TABLE, mise 100/ticket) ===");
const PARIS = {
  ch5: { pick: 5, gains: { 2: 2000, 3: 10000, 4: 200000, 5: 5000000 } },
  ch5dc: { pick: 5, gains: { 2: 1000, 3: 5000, 4: 100000, 5: 2500000 } },
  ch4: { pick: 4, gains: { 2: 3000, 3: 30000, 4: 1000000 } },
  ch4dc: { pick: 4, gains: { 2: 1500, 3: 15000, 4: 500000 } },
  ch3: { pick: 3, gains: { 2: 6000, 3: 175000 } },
};
function hitsOf(ticketSet, r, mode) {
  if (mode === "G") { let h = 0; for (const n of ticketSet) if (r.gagnants.includes(n)) h++; return h; }
  if (mode === "DCmax") { let hg = 0, hm = 0; for (const n of ticketSet) { if (r.gagnants.includes(n)) hg++; else if (r.machine.includes(n)) hm++; } return Math.max(hg, hm); }
  let h = 0; for (const n of ticketSet) if (r.gagnants.includes(n) || r.machine.includes(n)) h++; return h; // DCunion
}
function roiEval(rows, modeParis, modeCount, ticketSetsFn) {
  const pari = PARIS[modeParis]; let mise = 0, gain = 0, plays = 0;
  for (const r of rows) {
    for (const tk of ticketSetsFn(r)) {
      const h = hitsOf(new Set(tk), r, modeCount);
      gain += (pari.gains[Math.min(h, pari.pick)] || 0); mise += 100; plays++;
    }
  }
  return { roi: mise ? (gain / mise - 1) * 100 : 0, gain, mise, plays };
}
const wheel3 = (r) => [[r.top10[0], r.top10[1], r.top10[2], r.top10[3], r.top10[4]], [r.top10[0], r.top10[1], r.top10[2], r.top10[5], r.top10[6]], [r.top10[0], r.top10[1], r.top10[2], r.top10[7], r.top10[8]]];
const single5 = (r) => [r.top10.slice(0, 5)];
const single4 = (r) => [r.top10.slice(0, 4)];
for (const [label, rows] of [["tous", scoredRows], ["Digital", scoredRows.filter(r => r.grp === "Dig")], ["foldC", scoredRows.filter(r => r.fold === "C")], ["foldC-Dig", scoredRows.filter(r => r.fold === "C" && r.grp === "Dig")]]) {
  console.log(" -- " + label + " (n=" + rows.length + ") --");
  for (const [mp, mc, fn, fnLabel] of [
    ["ch5", "G", single5, "1x top5 ch5"], ["ch5", "G", wheel3, "roue3 ch5"],
    ["ch5dc", "DCmax", single5, "1x top5 ch5dc(max)"], ["ch5dc", "DCmax", wheel3, "roue3 ch5dc(max)"],
    ["ch5dc", "DCunion", single5, "1x top5 ch5dc(union)"], ["ch5dc", "DCunion", wheel3, "roue3 ch5dc(union)"],
    ["ch4dc", "DCmax", single4, "1x top4 ch4dc(max)"],
  ]) {
    const o = roiEval(rows, mp, mc, fn);
    console.log("   " + fnLabel.padEnd(24), "ROI=" + o.roi.toFixed(1) + "%  (gain " + o.gain + " / mise " + o.mise + ")");
  }
}
console.log("\nDone.");
