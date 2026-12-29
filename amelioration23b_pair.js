// Test apparie base v7 vs weekday l=0.1 (discordances par tirage, Digital B+C)
const db = require("./db").loadDB();
const app = require("./apprentissage");
const NUM = 90;
const chrono = db.draws.slice().reverse(), N = chrono.length;
const iB = Math.floor(N / 3);
const isDig = (t) => t.startsWith("Digital");
const feeds = (t) => isDig(t) || t.startsWith("Special Weekend");
function weekdayOf(d) { const p = d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/); return p ? new Date(+p[3], +p[2] - 1, +p[1]).getDay() : 0; }
const st = app.newStatisticalState();
const mk = () => Array(NUM + 1).fill(0);
const wdPool = Array.from({ length: 7 }, () => ({ c: mk(), tot: 0 }));
function shares(raw) { let s = 0; for (let n = 1; n <= NUM; n++) s += Math.max(0, raw[n] || 0); const o = Array(NUM + 1).fill(0); if (s > 0) for (let n = 1; n <= NUM; n++) o[n] = Math.max(0, raw[n] || 0) / s; return o; }
function hits5(sc, win) { const top = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (sc[b] - sc[a]) || (a - b)).slice(0, 5); let h = 0; for (const n of top) if (win.has(n)) h++; return h; }
let both = 0, baseOnly = 0, wdOnly = 0, neither = 0, sumBase = 0, sumWd = 0, nTot = 0;
for (let i = 0; i < N; i++) {
  const d = chrono[i];
  if (i >= iB && i >= 500 && isDig(d.type) && Array.isArray(d.gagnants)) {
    const baseShares = shares(app.statisticalScoresFromState(st, d.type));
    const wd = weekdayOf(d); const wp = wdPool[wd];
    const rawWd = Array(NUM + 1).fill(0);
    for (let n = 1; n <= NUM; n++) { const pf = st.poolAllTot ? st.poolAll[n] / st.poolAllTot : 0; rawWd[n] = (wp.c[n] + 1000 * pf) / (wp.tot + 1000); }
    const wdSh = shares(rawWd);
    const comb = Array(NUM + 1).fill(0);
    for (let n = 1; n <= NUM; n++) comb[n] = 0.9 * baseShares[n] + 0.1 * wdSh[n];
    const win = new Set(d.gagnants);
    const hb = hits5(baseShares, win), hw = hits5(comb, win);
    sumBase += hb; sumWd += hw; nTot++;
    if (hb > 0 && hw > 0) both++; else if (hb > 0) baseOnly++; else if (hw > 0) wdOnly++; else neither++;
  }
  app.updateStatisticalState(st, d);
  if (feeds(d.type) && Array.isArray(d.gagnants)) {
    const wd = weekdayOf(d);
    const appeared = new Set(d.gagnants);
    if (Array.isArray(d.machine)) for (const n of d.machine) appeared.add(n);
    for (const n of appeared) { wdPool[wd].c[n]++; wdPool[wd].tot++; }
  }
}
const discord = baseOnly + wdOnly;
const zHits = discord ? (wdOnly - baseOnly) / Math.sqrt(discord) : 0;
console.log("Digital B+C tirages:", nTot);
console.log("hits@5 totaux: base=" + sumBase + " weekday0.1=" + sumWd + " (delta +" + (sumWd - sumBase) + ")");
console.log("tirages avec >=1 hit: les deux=" + both + " base seul=" + baseOnly + " weekday seul=" + wdOnly + " aucun=" + neither);
console.log("McNemar (presence hit): z=" + zHits.toFixed(2) + " (|z|<1,96 => non significatif)");
