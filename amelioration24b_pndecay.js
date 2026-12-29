// PN avec frequences slot1 a decroissance (plus stables que l'argmax brut)
const db = require("./db").loadDB();
const NUM = 90;
const pct = (x) => (100 * x).toFixed(2) + "%";
const chrono = db.draws.slice().reverse(), N = chrono.length;
const isDig = (t) => t.startsWith("Digital");
const feeds = (t) => isDig(t) || t.startsWith("Special Weekend");
function foldOf(i) { return i < Math.floor(N / 3) ? "A" : (i < Math.floor(2 * N / 3) ? "B" : "C"); }
const mk = () => Array(NUM + 1).fill(0);
const dec = { 300: mk(), 1000: mk() };
const decSum = { 300: 0, 1000: 0 };
const F3 = { 300: Math.pow(0.5, 1 / 300), 1000: Math.pow(0.5, 1 / 1000) };
let poolW = mk(), poolWt = 0;
const acc = {};
const add = (k, fold, hit) => { const a = acc[k + "|" + fold] = acc[k + "|" + fold] || { h: 0, n: 0 }; a.h += hit; a.n++; };
function argmax(arr) { let bi = 1; for (let n = 2; n <= NUM; n++) if (arr[n] > arr[bi]) bi = n; return bi; }
let processed = 0;
for (let i = 0; i < N; i++) {
  const d = chrono[i];
  if (processed >= 500 && isDig(d.type) && Array.isArray(d.gagnants) && d.gagnants.length >= 5) {
    const fold = foldOf(i);
    const f300 = [...Array(NUM + 1)].map((_, n) => decSum[300] ? dec[300][n] / decSum[300] : 0);
    const f1000 = [...Array(NUM + 1)].map((_, n) => decSum[1000] ? dec[1000][n] / decSum[1000] : 0);
    const fPool = [...Array(NUM + 1)].map((_, n) => poolWt ? poolW[n] / poolWt : 0);
    const b1 = [...Array(NUM + 1)].map((_, n) => 0.5 * f300[n] + 0.5 * fPool[n]);
    const b2 = [...Array(NUM + 1)].map((_, n) => 0.5 * f1000[n] + 0.5 * fPool[n]);
    const b3 = [...Array(NUM + 1)].map((_, n) => 0.7 * f1000[n] + 0.3 * fPool[n]);
    add("PN dec300", fold, argmax(f300) === d.gagnants[0] ? 1 : 0);
    add("PN dec1000", fold, argmax(f1000) === d.gagnants[0] ? 1 : 0);
    add("PN dec300+pool", fold, argmax(b1) === d.gagnants[0] ? 1 : 0);
    add("PN dec1000+pool", fold, argmax(b2) === d.gagnants[0] ? 1 : 0);
    add("PN dec1000x0.7+pool", fold, argmax(b3) === d.gagnants[0] ? 1 : 0);
  }
  if (feeds(d.type) && Array.isArray(d.gagnants) && d.gagnants.length >= 5) {
    for (const hl of [300, 1000]) { for (let n = 1; n <= NUM; n++) dec[hl][n] *= F3[hl]; decSum[hl] *= F3[hl]; dec[hl][d.gagnants[0]]++; decSum[hl]++; }
    for (const n of d.gagnants) { poolW[n]++; poolWt++; }
    if (d.machine) for (const n of d.machine) { poolW[n]++; poolWt++; }
  }
  processed++;
}
console.log("PN decay — seuil rentabilite cote55: prec > 1,818%");
for (const k of ["PN dec300", "PN dec1000", "PN dec300+pool", "PN dec1000+pool", "PN dec1000x0.7+pool"]) {
  for (const fold of ["B", "C"]) {
    const a = acc[k + "|" + fold]; if (!a) continue;
    const p = a.h / a.n;
    console.log(k.padEnd(20), fold, "n=" + a.n, "hits=" + a.h, "prec=" + pct(p) + " x" + (p * 90).toFixed(3), "ROI@5500=" + ((5500 * p - 100)).toFixed(1) + "%");
  }
}
// Etat live: slot1 dec1000 top5 + pool top5
const top5 = (arr) => [...Array(NUM)].map((_, k2) => k2 + 1).sort((a, b) => (arr[b] - arr[a]) || (a - b)).slice(0, 5);
console.log("\nLive slot1 dec1000 top5:", top5(dec[1000]).join(","));
console.log("Live slot1 dec300 top5:", top5(dec[300]).join(","));
console.log("Live pool top5:", top5(poolW).join(","));
