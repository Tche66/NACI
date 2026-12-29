// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 19 — composition du pool Digital
//  Actuel v7: tiers(poolAll, pool24>=2024, decay hl=1000), gagnants+machine 50/50.
//  Grille: alpha = part gagnants dans les frequences du pool (machine = 1-alpha),
//  demi-vie du decay, annee de depart du pool24, poids des 3 composantes.
//  Adoption seulement si gain sur folds B ET C (Digital), precision@5/@10.
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const NUM = 90, BASE = 5 / NUM;
const chrono = db.draws.slice().reverse(), N = chrono.length;
const pct = (x) => (100 * x).toFixed(2) + "%";
const isDig = (t) => t.startsWith("Digital");
const feeds = (t) => isDig(t) || t.startsWith("Special Weekend");
function foldOf(i) { return i < Math.floor(N / 3) ? "A" : (i < Math.floor(2 * N / 3) ? "B" : "C"); }

// Etat partage: global + poolAll W/M + pool24 W/M par annee de depart
function newState() {
  const mk = () => Array(NUM + 1).fill(0);
  return {
    gC: mk(), gD: 0,
    pAW: mk(), pAM: mk(), pAWt: 0, pAMt: 0,
    p24: { 2023: { w: mk(), m: mk(), wt: 0, mt: 0 }, 2024: { w: mk(), m: mk(), wt: 0, mt: 0 }, 2025: { w: mk(), m: mk(), wt: 0, mt: 0 } },
    dec: {}, // hl -> {w,m,ws,ms,f} (initialise ci-dessous)
  };
}
const HLS = [500, 1000, 2000];
function ensureDec(st, hl) {
  if (!st.dec[hl]) st.dec[hl] = { w: Array(NUM + 1).fill(0), m: Array(NUM + 1).fill(0), ws: 0, ms: 0, f: Math.pow(0.5, 1 / hl) };
  return st.dec[hl];
}
function update(st, d) {
  for (const n of d.gagnants) st.gC[n]++;
  st.gD++;
  if (!feeds(d.type)) return;
  const yr = +d.date.slice(6);
  for (const hl of HLS) { const dc = ensureDec(st, hl); for (let n = 1; n <= NUM; n++) { dc.w[n] *= dc.f; dc.m[n] *= dc.f; } dc.ws *= dc.f; dc.ms *= dc.f; }
  for (const n of d.gagnants) {
    st.pAW[n]++; st.pAWt++;
    for (const sy of [2023, 2024, 2025]) if (yr >= sy) { st.p24[sy].w[n]++; st.p24[sy].wt++; }
    for (const hl of HLS) { const dc = st.dec[hl]; dc.w[n]++; dc.ws++; }
  }
  if (d.machine) for (const n of d.machine) {
    st.pAM[n]++; st.pAMt++;
    for (const sy of [2023, 2024, 2025]) if (yr >= sy) { st.p24[sy].m[n]++; st.p24[sy].mt++; }
    for (const hl of HLS) { const dc = st.dec[hl]; dc.m[n]++; dc.ms++; }
  }
}
function mixFreq(st, kind, n, alpha, sy, hl) {
  let W, M;
  if (kind === "all") { W = st.pAWt ? st.pAW[n] / st.pAWt : 0; M = st.pAMt ? st.pAM[n] / st.pAMt : 0; }
  else if (kind === "24") { const p = st.p24[sy]; W = p.wt ? p.w[n] / p.wt : 0; M = p.mt ? p.m[n] / p.mt : 0; }
  else { const dc = st.dec[hl]; W = dc.ws ? dc.w[n] / dc.ws : 0; M = dc.ms ? dc.m[n] / dc.ms : 0; }
  return alpha * W + (1 - alpha) * M;
}
function rankedDig(st, alpha, sy, hl, wts) {
  const s = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s[n] = wts[0] * mixFreq(st, "all", n, alpha, sy, hl) + wts[1] * mixFreq(st, "24", n, alpha, sy, hl) + wts[2] * mixFreq(st, "dec", n, alpha, sy, hl);
  return [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (s[b] - s[a]) || (a - b));
}
function runGrid(configs, label) {
  const st = newState();
  for (const hl of HLS) ensureDec(st, hl);
  const acc = {};
  for (const c of configs) acc[c.key] = {};
  const add = (key, fold, h5, h10) => { const a = acc[key][fold] = acc[key][fold] || { h5: 0, h10: 0, n: 0 }; a.h5 += h5; a.h10 += h10; a.n++; };
  for (let i = 0; i < N; i++) {
    const d = chrono[i];
    if (i >= 500 && isDig(d.type)) {
      const win = new Set(d.gagnants);
      for (const c of configs) {
        const r = rankedDig(st, c.alpha, c.sy, c.hl, c.wts);
        let h5 = 0, h10 = 0;
        for (let k = 0; k < 10; k++) if (win.has(r[k])) { h10++; if (k < 5) h5++; }
        add(c.key, foldOf(i), h5, h10);
      }
    }
    update(st, d);
  }
  console.log("\n=== " + label + " (Digital uniquement) ===");
  console.log("config".padEnd(34), "B prec@5      B prec@10     C prec@5      C prec@10     B+C prec@5");
  for (const c of configs) {
    const aB = acc[c.key].B, aC = acc[c.key].C;
    const p5B = aB.h5 / (5 * aB.n), p10B = aB.h10 / (10 * aB.n), p5C = aC.h5 / (5 * aC.n), p10C = aC.h10 / (10 * aC.n);
    const p5BC = (aB.h5 + aC.h5) / (5 * (aB.n + aC.n));
    console.log(c.key.padEnd(34), (pct(p5B) + " x" + (p5B / BASE).toFixed(3)).padEnd(14), (pct(p10B) + " x" + (p10B / BASE).toFixed(3)).padEnd(14), (pct(p5C) + " x" + (p5C / BASE).toFixed(3)).padEnd(14), (pct(p10C) + " x" + (p10C / BASE).toFixed(3)).padEnd(14), pct(p5BC) + " x" + (p5BC / BASE).toFixed(3));
  }
  return acc;
}
const T = [1 / 3, 1 / 3, 1 / 3];
const stage1 = [];
for (const alpha of [0, 0.25, 0.5, 0.75, 1]) for (const hl of HLS) stage1.push({ key: "a=" + alpha.toFixed(2) + " hl=" + hl, alpha, sy: 2024, hl, wts: T });
// Stage 1
runGrid(stage1, "ETAPE 1: alpha (part gagnants) x demi-vie decay — reference v7: a=0.50 hl=1000");
// Stage 2: poids des composantes x annee de depart pool24, a alpha=0.5 hl=1000 fixes
const WTS = {
  "tiers 33/33/33 (v7)": [1 / 3, 1 / 3, 1 / 3],
  "50/25/25": [0.5, 0.25, 0.25],
  "25/50/25": [0.25, 0.5, 0.25],
  "25/25/50": [0.25, 0.25, 0.5],
  "60/20/20": [0.6, 0.2, 0.2],
  "20/60/20": [0.2, 0.6, 0.2],
  "20/20/60": [0.2, 0.2, 0.6],
  "100/0/0 poolAll": [1, 0, 0],
  "0/100/0 pool24": [0, 1, 0],
  "0/0/100 decay": [0, 0, 1],
};
const stage2 = [];
for (const sy of [2023, 2024, 2025]) for (const wn in WTS) stage2.push({ key: "sy=" + sy + " " + wn, alpha: 0.5, sy, hl: 1000, wts: WTS[wn] });
runGrid(stage2, "ETAPE 2: poids composantes x depart pool24 — reference v7: sy=2024 tiers");
