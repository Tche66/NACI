// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 24 — paris de position (PN, Turbo) + vraies cotes DC
//  1) Frequences par slot de tirage (gagnants[0..4], machine[0..4]) Digital:
//     le 1er numero tire a-t-il son propre biais ? Persistance moitie/moitie.
//  2) PN walk-forward: precision@1 du numero predit en 1ere position
//     (hasard 1/90 = 1,11%). ROI cote 55 (5500/100) et cote 40 (4000/100).
//  3) Turbo2 walk-forward: 2 numeros dans les 2 premiers (hasard 0,0250%).
//  4) ROI ch5dc/5ndc avec cotes DC officielles separees gagnants/machine:
//     gain = max(gainGagnants, gainMachines) [variante: priorite gagnants].
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const app = require("./apprentissage");
const NUM = 90;
const pct = (x) => (100 * x).toFixed(2) + "%";
const chrono = db.draws.slice().reverse(), N = chrono.length;
const isDig = (t) => t.startsWith("Digital");
const feeds = (t) => isDig(t) || t.startsWith("Special Weekend");
function foldOf(i) { return i < Math.floor(N / 3) ? "A" : (i < Math.floor(2 * N / 3) ? "B" : "C"); }

// ── 1) Analyse slots (Digital 2024+) ──
{
  const dig24 = chrono.filter(d => isDig(d.type) && +d.date.slice(6) >= 2024 && Array.isArray(d.gagnants));
  const half = Math.floor(dig24.length / 2);
  console.log("Digital 2024+: " + dig24.length + " tirages. Hasard par slot: " + pct(1 / NUM) + " par numero.");
  for (let s = 0; s < 5; s++) {
    const cnt = Array(NUM + 1).fill(0), c1 = Array(NUM + 1).fill(0), c2 = Array(NUM + 1).fill(0);
    dig24.forEach((d, i) => { const n = d.gagnants[s]; cnt[n]++; (i < half ? c1 : c2)[n]++; });
    const top = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => cnt[b] - cnt[a]).slice(0, 5);
    // correlation split-half des frequences
    let m1 = 0, m2 = 0; for (let n = 1; n <= NUM; n++) { m1 += c1[n]; m2 += c2[n]; }
    m1 /= NUM; m2 /= NUM;
    let cov = 0, v1 = 0, v2 = 0;
    for (let n = 1; n <= NUM; n++) { cov += (c1[n] - m1) * (c2[n] - m2); v1 += (c1[n] - m1) ** 2; v2 += (c2[n] - m2) ** 2; }
    const corr = cov / Math.sqrt(v1 * v2);
    let chi2 = 0; const exp = dig24.length / NUM;
    for (let n = 1; n <= NUM; n++) chi2 += (cnt[n] - exp) ** 2 / exp;
    console.log(" slot " + (s + 1) + " gagnants: top5 " + top.map(n => n + "(" + pct(cnt[n] / dig24.length) + ")").join(" ") + " | chi2=" + chi2.toFixed(0) + " (seuil ~112) | corr split-half=" + corr.toFixed(3));
  }
  // machine slot 1
  const cntM = Array(NUM + 1).fill(0);
  for (const d of dig24) if (d.machine && d.machine[0]) cntM[d.machine[0]]++;
  const topM = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => cntM[b] - cntM[a]).slice(0, 5);
  console.log(" slot 1 machine: top5 " + topM.map(n => n + "(" + pct(cntM[n] / dig24.length) + ")").join(" "));
}

// ── 2+3+4) Walk-forward ──
const st = app.newStatisticalState();
const mk = () => Array(NUM + 1).fill(0);
const slot1W = mk(), slot1M = mk();
const first2 = mk(); // apparitions dans les 2 premiers slots gagnants
let slot1Tot = 0, slot1MTot = 0, first2Tot = 0;
let poolW = mk(), poolWt = 0; // pool gagnants+machine (reference Bot-ish overall freq)
function updSlots(d) {
  if (!feeds(d.type) || !Array.isArray(d.gagnants)) return;
  slot1W[d.gagnants[0]]++; slot1Tot++;
  if (d.machine && d.machine[0]) { slot1M[d.machine[0]]++; slot1MTot++; }
  for (let s = 0; s < 2 && s < d.gagnants.length; s++) { first2[d.gagnants[s]]++; first2Tot++; }
  for (const n of d.gagnants) { poolW[n]++; poolWt++; }
  if (d.machine) for (const n of d.machine) { poolW[n]++; poolWt++; }
}
const pnAcc = {}, turboAcc = {}, dcAcc = {};
const addPN = (k, fold, hit) => { const a = pnAcc[k + "|" + fold] = pnAcc[k + "|" + fold] || { h: 0, n: 0 }; a.h += hit; a.n++; };
const addT = (k, fold, hit) => { const a = turboAcc[k + "|" + fold] = turboAcc[k + "|" + fold] || { h: 0, n: 0 }; a.h += hit; a.n++; };
const CH5DC_W = { 2: 1200, 3: 6000, 4: 120000, 5: 3000000 };
const CH5DC_M = { 2: 400, 3: 2000, 4: 40000, 5: 1000000 };
const addDC = (k, seg, gain) => { const a = dcAcc[k + "|" + seg] = dcAcc[k + "|" + seg] || { g: 0, n: 0 }; a.g += gain; a.n++; };
function argmax(arr) { let bi = 1; for (let n = 2; n <= NUM; n++) if (arr[n] > arr[bi]) bi = n; return bi; }
function top2(arr) { return [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (arr[b] - arr[a]) || (a - b)).slice(0, 2); }

let processed = 0;
for (let i = 0; i < N; i++) {
  const d = chrono[i];
  if (processed >= 500 && isDig(d.type) && Array.isArray(d.gagnants) && d.gagnants.length >= 5) {
    const fold = foldOf(i);
    // PN variantes
    const fSlot1 = [...Array(NUM + 1)].map((_, n) => slot1Tot ? slot1W[n] / slot1Tot : 0);
    const fPool = [...Array(NUM + 1)].map((_, n) => poolWt ? poolW[n] / poolWt : 0);
    const fSlot1M = [...Array(NUM + 1)].map((_, n) => slot1MTot ? slot1M[n] / slot1MTot : 0);
    const blend = [...Array(NUM + 1)].map((_, n) => 0.5 * fSlot1[n] + 0.5 * fPool[n]);
    const blendM = [...Array(NUM + 1)].map((_, n) => 0.34 * fSlot1[n] + 0.33 * fSlot1M[n] + 0.33 * fPool[n]);
    addPN("PN slot1W", fold, argmax(fSlot1) === d.gagnants[0] ? 1 : 0);
    addPN("PN poolTop1", fold, argmax(fPool) === d.gagnants[0] ? 1 : 0);
    addPN("PN blend s1+pool", fold, argmax(blend) === d.gagnants[0] ? 1 : 0);
    addPN("PN blend s1+s1M+pool", fold, argmax(blendM) === d.gagnants[0] ? 1 : 0);
    // Turbo2 variantes
    const t1 = top2(first2), t2 = top2(poolW);
    const first2set = new Set(d.gagnants.slice(0, 2));
    addT("Turbo2 first2freq", fold, (first2set.has(t1[0]) && first2set.has(t1[1])) ? 1 : 0);
    addT("Turbo2 poolTop2", fold, (first2set.has(t2[0]) && first2set.has(t2[1])) ? 1 : 0);
    // DC corrige sur ticket Bot top5 (production)
    const scores = app.statisticalScoresFromState(st, d.type);
    const top5 = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (scores[b] - scores[a]) || (a - b)).slice(0, 5);
    const win = new Set(d.gagnants), mach = new Set(d.machine || []);
    let hW = 0, hM = 0;
    for (const n of top5) { if (win.has(n)) hW++; else if (mach.has(n)) hM++; }
    const gMax = Math.max(CH5DC_W[hW] || 0, CH5DC_M[hM] || 0);
    const gPrio = hW >= 2 ? (CH5DC_W[hW] || 0) : (CH5DC_M[hM] || 0);
    const gOld = ({ 2: 1000, 3: 5000, 4: 100000, 5: 2500000 })[Math.max(hW, hM)] || 0;
    for (const [k, seg] of [["max", "Dig"], ["prio", "Dig"], ["ancien", "Dig"]]) { /* placeholder */ }
    addDC("DC max", "Dig", gMax);
    addDC("DC priorite", "Dig", gPrio);
    addDC("DC ancien code", "Dig", gOld);
    if (fold === "C") { addDC("DC max", "C-Dig", gMax); addDC("DC priorite", "C-Dig", gPrio); addDC("DC ancien code", "C-Dig", gOld); }
  }
  updSlots(d);
  app.updateStatisticalState(st, d);
  processed++;
}

console.log("\n=== PN (1er numero tire) — hasard 1,111% ; ROI+ si prec > " + pct(100 / 5500) + " (cote55) ou > " + pct(100 / 4000) + " (cote40) ===");
for (const k of ["PN slot1W", "PN poolTop1", "PN blend s1+pool", "PN blend s1+s1M+pool"]) {
  for (const fold of ["B", "C"]) {
    const a = pnAcc[k + "|" + fold]; if (!a) continue;
    const p = a.h / a.n;
    console.log(k.padEnd(20), fold, "n=" + a.n, "prec=" + pct(p) + " x" + (p * 90).toFixed(3), " ROI@5500=" + ((5500 * p - 100) / 100 * 100).toFixed(1) + "% ROI@4000=" + ((4000 * p - 100)).toFixed(1) + "%");
  }
}
console.log("\n=== Turbo2 (2 numeros = 2 premiers) — hasard 0,0250% ; ROI+ si taux > " + pct(100 / 240000) + " ===");
for (const k of ["Turbo2 first2freq", "Turbo2 poolTop2"]) {
  for (const fold of ["B", "C"]) {
    const a = turboAcc[k + "|" + fold]; if (!a) continue;
    const p = a.h / a.n;
    console.log(k.padEnd(20), fold, "n=" + a.n, "hits=" + a.h, "taux=" + pct(p), " x" + (p / (1 / 4005)).toFixed(2), " ROI=" + ((240000 * p - 100)).toFixed(1) + "%");
  }
}
console.log("\n=== ROI ch5dc corrige (cotes officielles G/M separees), ticket Bot top5, mise 100 ===");
for (const k in dcAcc) { const a = dcAcc[k]; console.log(k.padEnd(22), "ROI=" + ((a.g / (100 * a.n) - 1) * 100).toFixed(1) + "% (n=" + a.n + ")"); }
