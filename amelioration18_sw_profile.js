// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 18 — v7: pool Special Weekend ? + profil d'avantage par type
//  Variante SW: les tirages "Special Weekend" entrent dans le pool Digital
//  (comme Digital*) et sont predits par le pool. Compare au v6 actuel.
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const NUM = 90, BASE = 5 / NUM;
const chrono = db.draws.slice().reverse(), N = chrono.length;
const pct = (x) => (100 * x).toFixed(2) + "%";
const isDigPrefix = (t) => t.startsWith("Digital");
const isSW = (t) => t.startsWith("Special Weekend");
function foldOf(i) { return i < Math.floor(N / 3) ? "A" : (i < Math.floor(2 * N / 3) ? "B" : "C"); }

function run(mode) { // mode: "off" | "both" | "upd" (SW alimente le pool, predit par global)
  const inPoolUpdate = (t) => isDigPrefix(t) || (mode !== "off" && isSW(t));
  const inPool = (t) => isDigPrefix(t) || (mode === "both" && isSW(t));
  const mk = () => Array(NUM + 1).fill(0);
  const gC = mk(); let gD = 0;
  const pool = mk(); let poolTot = 0;
  const pool24 = mk(); let pool24Tot = 0;
  const dec = { f: Math.pow(0.5, 1 / 1000), w: mk(), sum: 0 };
  const acc = {};
  const add = (k, h5, h10, g3) => { const a = acc[k] = acc[k] || { h5: 0, h10: 0, g3: 0, n: 0 }; a.h5 += h5; a.h10 += h10; a.g3 += g3 >= 3 ? 1 : 0; a.n++; };
  const perType = {};
  let processed = 0;
  for (let i = 0; i < N; i++) {
    const d = chrono[i];
    if (processed >= 500 && Array.isArray(d.gagnants)) {
      const scores = mk();
      if (inPool(d.type)) {
        for (let n = 1; n <= NUM; n++) scores[n] = (poolTot ? pool[n] / poolTot : 0) / 3 + (pool24Tot ? pool24[n] / pool24Tot : 0) / 3 + (dec.sum ? dec.w[n] / dec.sum : 0) / 3;
      } else {
        for (let n = 1; n <= NUM; n++) scores[n] = gD ? gC[n] / (5 * gD) : 0;
      }
      const ranked = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (scores[b] - scores[a]) || (a - b));
      const s5 = new Set(ranked.slice(0, 5)), s10 = new Set(ranked.slice(0, 10));
      let h5 = 0, h10 = 0; for (const n of d.gagnants) { if (s5.has(n)) h5++; if (s10.has(n)) h10++; }
      const grp = isDigPrefix(d.type) ? "Dig" : isSW(d.type) ? "SW" : "Non";
      add("ALL", h5, h10, h10); add(grp, h5, h10, h10); add(foldOf(i) + "-" + grp, h5, h10, h10); add(foldOf(i), h5, h10, h10);
      const pt = perType[d.type] = perType[d.type] || { h10: 0, h5: 0, n: 0, h10C: 0, nC: 0 };
      pt.h10 += h10; pt.h5 += h5; pt.n++;
      if (foldOf(i) === "C") { pt.h10C += h10; pt.nC++; }
    }
    for (const n of d.gagnants) gC[n]++;
    gD++;
    if (inPoolUpdate(d.type)) {
      const in24 = +d.date.slice(6) >= 2024;
      for (let n = 1; n <= NUM; n++) dec.w[n] *= dec.f; dec.sum *= dec.f;
      for (const n of d.gagnants) { pool[n]++; poolTot++; dec.w[n]++; dec.sum++; if (in24) { pool24[n]++; pool24Tot++; } }
      if (d.machine) for (const n of d.machine) { pool[n]++; poolTot++; dec.w[n]++; dec.sum++; if (in24) { pool24[n]++; pool24Tot++; } }
    }
    processed++;
  }
  return { acc, perType };
}
for (const mode of ["off", "both", "upd"]) {
  const { acc } = run(mode);
  console.log("\n=== Pool " + (mode === "off" ? "Digital seul (v6 actuel)" : mode === "both" ? "Digital + SW (predits par pool)" : "Digital + SW alimentent, SW predits par global") + " ===");
  for (const k of ["ALL", "C", "Dig", "SW", "Non", "C-Dig", "C-SW", "C-Non", "B-Dig", "B-SW"]) {
    const a = acc[k]; if (!a || !a.n) continue;
    const p10 = a.h10 / (10 * a.n), p5 = a.h5 / (5 * a.n);
    console.log(" " + k.padEnd(8), "n=" + String(a.n).padStart(5), "prec@5=" + pct(p5) + " x" + (p5 / BASE).toFixed(3), " prec@10=" + pct(p10) + " x" + (p10 / BASE).toFixed(3), " P>=3@10=" + pct(a.g3 / a.n));
  }
}
// Profil par type (v6 actuel)
const { perType, acc } = run("off");
const gAll = acc["ALL"]; const globalPrec10 = gAll.h10 / (10 * gAll.n);
console.log("\n=== Profil trailing par type (v6, shrinkage m=2000 slots vers global " + pct(globalPrec10) + ") ===");
const rows = Object.entries(perType).map(([t, v]) => {
  const slots = v.n * 10;
  const est = (v.h10 + 2000 * globalPrec10) / (slots + 2000);
  const estC = v.nC ? (v.h10C + 2000 * globalPrec10) / (v.nC * 10 + 2000) : null;
  return { t, n: v.n, prec10: v.h10 / slots, prec10C: v.nC ? v.h10C / (10 * v.nC) : null, est, estC };
}).sort((a, b) => b.est - a.est);
for (const r of rows) console.log(" " + r.t.padEnd(22), "n=" + String(r.n).padStart(5), "prec@10=" + pct(r.prec10) + " x" + (r.prec10 / BASE).toFixed(2), " foldC=" + (r.prec10C === null ? "-" : pct(r.prec10C) + " x" + (r.prec10C / BASE).toFixed(2)), " estShrink=" + pct(r.est) + " x" + (r.est / BASE).toFixed(3) + (r.est >= 0.0611 ? "  <-- seuil 6,11% atteint" : ""));
