// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 14 — FUSION 10 numeros par heure (Bot + NN + LSTM)
//  Objectif: 10 numeros seulement par tirage/heure, sources confondues,
//  en gardant le rendement (precision par numero propose >= top5 Bot).
//
//  Protocole walk-forward: pour chaque tirage des 1860 plus recents,
//  Bot = scores v6 incrementaux (passe seul), NN/LSTM = predict* sur hist
//  (passe seul; modeles charges tels quels — voir limites dans le rapport).
//  Scores mis en cache dans /tmp/fusion10_cache.json pour iterer les poids.
// ═══════════════════════════════════════════════════════════
const fs = require("fs");
const path = require("path");
const db = require("./db").loadDB();
const ap = require("./apprentissage");
const { NeuralNet, predictNeural } = require("./neural");
const { LSTMNet, predictLSTM } = require("./lstm");

const NUM = 90, BASE = 5 / NUM;
const draws = db.draws;
const K = 1860;
const CACHE = "/tmp/fusion10_cache.json";

function jourOf(d) { const p = d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/); return p ? new Date(+p[3], +p[2] - 1, +p[1]).getDay() : null; }

let rows = null;
if (fs.existsSync(CACHE)) {
  try { rows = JSON.parse(fs.readFileSync(CACHE, "utf8")); console.log("cache charge:", rows.length, "lignes"); } catch (e) { rows = null; }
}
if (!rows || rows.length !== K) {
  console.log("calcul des scores sur", K, "tirages...");
  const nn = NeuralNet.load(path.join(__dirname, "neural_model.json"));
  const lstm = LSTMNet.load(path.join(__dirname, "lstm_model.json"));
  rows = new Array(K);
  const st = ap.newStatisticalState();
  let processed = 0;
  const t0 = Date.now();
  for (let idx = draws.length - 1; idx >= 0; idx--) {
    const d = draws[idx];
    if (idx < K && processed >= 500) {
      const hist = draws.slice(idx + 1);
      const sameDayBefore = [];
      for (let j = idx + 1; j < draws.length && draws[j].date === d.date; j++) sameDayBefore.push(draws[j]);
      const jour = jourOf(d);
      const bot = ap.statisticalScoresFromState(st, d.type); // index 1..90
      let nnS = null, lstmS = null;
      try { nnS = predictNeural(nn, hist, d.type, jour, sameDayBefore); } catch (e) {}
      try { lstmS = predictLSTM(lstm, hist, d.type, jour, sameDayBefore); } catch (e) {}
      const toArr = (s) => { const a = Array(NUM + 1).fill(0); if (s) for (const x of s) a[x.num] = x.prob; return a; };
      rows[idx] = { i: idx, date: d.date, type: d.type, gagnants: d.gagnants, bot: bot.slice(1), nn: toArr(nnS).slice(1), lstm: toArr(lstmS).slice(1), hasNN: !!nnS, hasLSTM: !!lstmS };
      if (idx % 300 === 0) console.log("  idx", idx, (Date.now() - t0) + "ms");
    }
    ap.updateStatisticalState(st, d);
    processed++;
  }
  fs.writeFileSync(CACHE, JSON.stringify(rows));
  console.log("cache ecrit:", CACHE, "en", Date.now() - t0, "ms");
}

// ---------- helpers ----------
function ranksOf(arr90) { // arr indexee 0..89 pour numeros 1..90 ; retourne ranks[1..90]
  const order = [...Array(NUM)].map((_, i) => i + 1).sort((a, b) => (arr90[b - 1] - arr90[a - 1]) || (a - b));
  const r = Array(NUM + 1).fill(0); order.forEach((n, pos) => r[n] = pos + 1); return r;
}
function normalize(arr90) { let s = 0; for (const v of arr90) s += Math.max(0, v); const a = Array(NUM + 1).fill(0); if (s > 0) for (let n = 1; n <= NUM; n++) a[n] = Math.max(0, arr90[n - 1]) / s; return a; }
function topK(scores91, k) { return [...Array(NUM)].map((_, i) => i + 1).sort((a, b) => (scores91[b] - scores91[a]) || (a - b)).slice(0, k); }

function strategyScores(row, strat) {
  const { bot, nn, lstm } = row;
  if (strat === "Bot5" || strat === "Bot10") return normalize(bot);
  if (strat.startsWith("NN")) return normalize(nn);
  if (strat.startsWith("LSTM")) return normalize(lstm);
  const m = strat.match(/^(P|R):(\d+)\/(\d+)\/(\d+)$/);
  if (m) {
    const [, mode, wb, wn, wl] = m; const W = [+wb, +wn, +wl]; const tw = W[0] + W[1] + W[2];
    const out = Array(NUM + 1).fill(0);
    const parts = [normalize(bot), normalize(nn), normalize(lstm)];
    const ranks = mode === "R" ? [ranksOf(bot), ranksOf(nn), ranksOf(lstm)] : null;
    for (let n = 1; n <= NUM; n++) {
      let s = 0;
      for (let j = 0; j < 3; j++) {
        if (W[j] === 0) continue;
        s += (W[j] / tw) * (mode === "P" ? parts[j][n] : (NUM + 1 - ranks[j][n]) / NUM);
      }
      out[n] = s;
    }
    return out;
  }
  if (strat === "UNION") { // votes top5 (nb sources), puis score Bot
    const rb = ranksOf(bot), rn = ranksOf(nn), rl = ranksOf(lstm); const nb = normalize(bot);
    const out = Array(NUM + 1).fill(0);
    for (let n = 1; n <= NUM; n++) out[n] = ((rb[n] <= 5) + (rn[n] <= 5) + (rl[n] <= 5)) * 10 + nb[n] * 1000;
    return out;
  }
  throw new Error("strategie inconnue " + strat);
}

const STRATS = ["Bot5", "Bot10", "NN5", "NN10", "LSTM5", "LSTM10",
  "P:70/15/15", "P:50/25/25", "P:34/33/33", "P:80/10/10", "P:60/30/10", "P:60/10/30", "P:60/20/20",
  "R:70/15/15", "R:34/33/33", "R:50/25/25", "UNION"];
function kOf(s) { return s.endsWith("5") && !s.includes(":") ? 5 : 10; }

function evaluate(strat) {
  const k = kOf(strat);
  const buckets = {};
  const add = (b, hit) => { const a = buckets[b] = buckets[b] || { h: 0, t: 0 }; a.t++; if (hit) a.h++; };
  for (let rI = 0; rI < rows.length; rI++) {
    const row = rows[rI]; if (!row) continue;
    const scores = strategyScores(row, strat);
    const top = new Set(topK(scores, k));
    const grp = ap.isDigitalType(row.type) ? "Dig" : "Non";
    const demi = rI < K / 2 ? "H2-2026" : "H1-2026"; // rows[0] = plus recent
    for (const n of row.gagnants) {
      const hit = top.has(n);
      add("ALL", hit); add(grp, hit); add(demi, hit);
    }
  }
  return { k, buckets };
}
const fmt = (r) => (r * 100).toFixed(2) + "%";
console.log("\nPrecision par numero propose (= hits/(k*N)); hasard = 5,56% pour tout k.");
console.log("modele".padEnd(16), "k".padEnd(3), "ALL prec".padEnd(20), "ALL recall".padEnd(20), "Dig prec".padEnd(18), "Non prec".padEnd(18), "H1-26 prec".padEnd(18), "H2-26 prec");
for (const s of STRATS) {
  const { k, buckets } = evaluate(s);
  const g = (b) => buckets[b] ? buckets[b].h / buckets[b].t : 0; // recall (denom = numeros gagnants)
  const p = (b) => g(b) * 5 / k;                                  // precision (denom = k*N)
  console.log(s.padEnd(16), String(k).padEnd(3),
    (fmt(p("ALL")) + " x" + (p("ALL") / BASE).toFixed(3)).padEnd(20),
    (fmt(g("ALL")) + " x" + (g("ALL") / (k / NUM)).toFixed(3)).padEnd(20),
    (fmt(p("Dig")) + " x" + (p("Dig") / BASE).toFixed(2)).padEnd(18),
    (fmt(p("Non")) + " x" + (p("Non") / BASE).toFixed(2)).padEnd(18),
    (fmt(p("H1-2026")) + " x" + (p("H1-2026") / BASE).toFixed(2)).padEnd(18),
    fmt(p("H2-2026")) + " x" + (p("H2-2026") / BASE).toFixed(2));
}
// Distribution des probabilites NN/LSTM (confiance reelle)
let nnMin = 1e9, nnMax = 0, lMin = 1e9, lMax = 0, bMin = 1e9, bMax = 0;
for (const row of rows) { if (!row) continue;
  for (const v of row.nn) { if (v > 0) { nnMin = Math.min(nnMin, v); nnMax = Math.max(nnMax, v); } }
  for (const v of row.lstm) { if (v > 0) { lMin = Math.min(lMin, v); lMax = Math.max(lMax, v); } }
  for (const v of row.bot) { bMin = Math.min(bMin, v); bMax = Math.max(bMax, v); }
}
console.log("\nEtendues probabilites: Bot", bMin.toFixed(4), "-", bMax.toFixed(4), "| NN", nnMin.toFixed(4), "-", nnMax.toFixed(4), "| LSTM", lMin.toFixed(4), "-", lMax.toFixed(4));
