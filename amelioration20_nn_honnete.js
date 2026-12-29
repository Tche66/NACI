// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 20 — le NN est-il reellement predicif ?
//  Les evaluations precedentes (amelioration14) utilisaient le modele
//  sauvegarde, entraine sur les tirages recents => fuite possible.
//  Ici: NN entraine UNIQUEMENT sur les tirages avant le fold C
//  (trainNeural sur le passe), evalue en aveugle sur un echantillon
//  du fold C (1 tirage sur 3). Compare Bot v7 seul vs NN seul vs
//  fusion Bot+NN (sans LSTM: pas d'evaluation honnete LSTM ici).
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const app = require("./apprentissage");
const { trainNeural, predictNeural } = require("./neural");
const NUM = 90, BASE = 5 / NUM;
const pct = (x) => (100 * x).toFixed(2) + "%";
const draws = db.draws; // newest-first
const N = draws.length, iC = Math.floor(2 * N / 3);
const foldC = draws.slice(0, N - iC);
const preC = draws.slice(N - iC);
console.log("Fold C:", foldC.length, "tirages;", foldC[foldC.length - 1].date, "->", foldC[0].date);
console.log("Entrainement NN honnete (passe avant fold C uniquement)...");
const t0 = Date.now();
const nn = trainNeural(preC, 5, 48, 24);
console.log("Entraine en", ((Date.now() - t0) / 1000).toFixed(1) + "s");

// Etat Bot v7 rejoue en ordre chronologique pour scores au moment de chaque tirage evalue
const chrono = draws.slice().reverse();
const st = app.newStatisticalState();
const botScoresAtIdx = new Map(); // index dans draws (newest-first) -> scores Bot
let processed = 0;
for (let i = chrono.length - 1; i >= 0; i--) {
  const d = chrono[i];
  if (processed >= 500 && d && Array.isArray(d.gagnants)) botScoresAtIdx.set(i, app.statisticalScoresFromState(st, d.type));
  app.updateStatisticalState(st, d);
  processed++;
}

// Echantillon: 1 tirage fold C sur 3
const SAMPLE = [];
for (let idx = 0; idx < foldC.length; idx += 3) SAMPLE.push(idx);
const acc = {};
const add = (k, grp, h5, h10) => { const a = acc[k + "|" + grp] = acc[k + "|" + grp] || { h5: 0, h10: 0, n: 0 }; a.h5 += h5; a.h10 += h10; a.n++; };
let nnMin = 1, nnMax = 0, evaluated = 0;
const t1 = Date.now();
for (const idx of SAMPLE) {
  const target = foldC[idx];
  const gIdx = idx; // meme index dans draws (newest-first)
  const hist = draws.slice(gIdx + 1);
  const parts = target.date.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  const jour = parts ? new Date(+parts[3], +parts[2] - 1, +parts[1]).getDay() : null;
  const todayBefore = [];
  for (let j = gIdx + 1; j < draws.length && draws[j].date === target.date; j++) todayBefore.push(draws[j]);
  let nnScores = null;
  try { nnScores = predictNeural(nn, hist, target.type, jour, todayBefore); } catch (e) {}
  if (!nnScores || nnScores.length < 10) continue;
  const botScores = botScoresAtIdx.get(gIdx);
  if (!botScores) continue;
  for (const s of nnScores) { if (s.prob < nnMin) nnMin = s.prob; if (s.prob > nnMax) nnMax = s.prob; }
  const win = new Set(target.gagnants);
  const grp = target.type.startsWith("Digital") ? "Dig" : "Non";
  const hits = (top) => { let h = 0; for (const n of top) if (win.has(n)) h++; return h; };
  const botOrder = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (botScores[b] - botScores[a]) || (a - b));
  const nnOrder = nnScores.map(s => s.num);
  add("bot", grp, hits(botOrder.slice(0, 5)), hits(botOrder.slice(0, 10)));
  add("bot", "ALL", hits(botOrder.slice(0, 5)), hits(botOrder.slice(0, 10)));
  add("nn", grp, hits(nnOrder.slice(0, 5)), hits(nnOrder.slice(0, 10)));
  add("nn", "ALL", hits(nnOrder.slice(0, 5)), hits(nnOrder.slice(0, 10)));
  // Fusion parts normalisees Bot+NN
  const shares = (ord, w) => { const s = Array(NUM + 1).fill(0); for (let k = 0; k < NUM; k++) s[ord[k]] = w[k] || 0; return s; };
  const botShares = (() => { let t = 0; for (let n = 1; n <= NUM; n++) t += Math.max(0, botScores[n]); const o = Array(NUM + 1).fill(0); if (t > 0) for (let n = 1; n <= NUM; n++) o[n] = Math.max(0, botScores[n]) / t; return o; })();
  const nnMap = Array(NUM + 1).fill(0); let nnTot = 0;
  for (const s of nnScores) { nnMap[s.num] = s.prob; nnTot += s.prob; }
  for (const wBot of [0.5, 0.67, 0.75]) {
    const comb = Array(NUM + 1).fill(0);
    for (let n = 1; n <= NUM; n++) comb[n] = wBot * botShares[n] + (1 - wBot) * (nnTot ? nnMap[n] / nnTot : 0);
    const top = [...Array(NUM)].map((_, k) => k + 1).sort((a, b) => (comb[b] - comb[a]) || (a - b)).slice(0, 10);
    add("fus" + wBot, grp, hits(top.slice(0, 5)), hits(top));
    add("fus" + wBot, "ALL", hits(top.slice(0, 5)), hits(top));
  }
  evaluated++;
}
console.log("Evalues:", evaluated, "en", ((Date.now() - t1) / 1000).toFixed(1) + "s; NN prob range honnete: " + nnMin.toFixed(3) + " - " + nnMax.toFixed(3));
console.log("\nvariante        grp   n      prec@5           prec@10");
for (const k of ["bot", "nn", "fus0.5", "fus0.67", "fus0.75"]) {
  for (const grp of ["ALL", "Dig", "Non"]) {
    const a = acc[k + "|" + grp]; if (!a || !a.n) continue;
    const p5 = a.h5 / (5 * a.n), p10 = a.h10 / (10 * a.n);
    console.log(k.padEnd(14), grp.padEnd(5), String(a.n).padStart(5), pct(p5) + " x" + (p5 / BASE).toFixed(3), " ", pct(p10) + " x" + (p10 / BASE).toFixed(3));
  }
}
console.log("\nRappel amelioration14 (modele NN sauvegarde, fuite possible): Bot10 6,06%, fusion50/25/25 6,11% sur 1860 tirages recents.");
