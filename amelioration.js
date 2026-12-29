// ═══════════════════════════════════════════════════════════
//  HARNAIS D'EXPERIMENTATION — Amelioration >10% vs hasard
//  Toute mesure est OUT-OF-SAMPLE (walk-forward strict):
//  pour un tirage cible, on n'utilise QUE les tirages plus anciens.
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const NUM = 90;
const draws = db.draws; // nouveau -> ancien
const BASE = 5 / NUM; // 5.56% par numero

// date -> jour de semaine
function jourDe(d) {
  const p = d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return new Date(+p[3], +p[2] - 1, +p[1]).getDay();
}

// ─── Construction de l'historique par type ───
// Pour chaque tirage cible d'index i, hist = draws[i+1 ..] (plus ancien)
// On calcule un score de FREQUENCE A DECAY (plus recent = plus fort)
// decayHalfLife en "tirages de ce type"
function freqDecay(histFilt, halfLife) {
  const score = Array(NUM + 1).fill(0);
  const lam = Math.log(2) / halfLife;
  for (let k = 0; k < histFilt.length; k++) {
    const w = Math.exp(-lam * k);
    for (const n of histFilt[k].gagnants) score[n] += w;
  }
  return score;
}

function freqGlobal(histFilt) {
  const score = Array(NUM + 1).fill(0);
  for (const d of histFilt) for (const n of d.gagnants) score[n]++;
  return score;
}

// Markov ordre 1 sur ce type (successeur direct)
function markov1(histFilt) {
  const score = Array(NUM + 1).fill(0);
  for (let k = 1; k < histFilt.length; k++) {
    const prev = new Set(histFilt[k - 1].gagnants);
    for (const n of histFilt[k].gagnants) if (prev.size) score[n] += 1;
  }
  return score;
}

// Terminaisons recentes
function terminaisons(histFilt, recent) {
  const term = Array(10).fill(0);
  for (const d of histFilt.slice(0, recent)) for (const n of d.gagnants) term[n % 10]++;
  const boost = Array(NUM + 1).fill(0);
  const sorted = term.map((f, i) => ({ i, f })).sort((a, b) => b.f - a.f);
  const hot = new Set(sorted.slice(0, 4).map(t => t.i));
  for (let n = 1; n <= NUM; n++) if (hot.has(n % 10)) boost[n] = 1;
  return boost;
}

// Jour affinity (tous tirages de ce jour)
function jourAff(histAll, jour) {
  const score = Array(NUM + 1).fill(0);
  for (const d of histAll) if (jourDe(d) === jour) for (const n of d.gagnants) score[n]++;
  return score;
}

// ─── Evaluation honnete ───
// opts: { useFreqDecay, halfLife, useGlobal, useMarkov, useTerm, useJour, topN }
function evalModel(opts, maxTest) {
  let hits = 0, total = 0;
  const minHist = 30;
  for (let i = 0; i < Math.min(maxTest, draws.length - 60); i++) {
    const target = draws[i];
    const hist = draws.slice(i + 1);
    const filt = hist.filter(d => d.type === target.type);
    if (filt.length < minHist) continue;
    const jour = jourDe(target);

    const scores = Array(NUM + 1).fill(0);
    if (opts.useGlobal) {
      const f = freqGlobal(filt); const mx = Math.max(...f);
      for (let n = 1; n <= NUM; n++) scores[n] += f[n] / mx * (opts.wGlobal || 1);
    }
    if (opts.useFreqDecay) {
      const f = freqDecay(filt, opts.halfLife);
      const mx = Math.max(...f);
      for (let n = 1; n <= NUM; n++) scores[n] += f[n] / mx * (opts.wDecay || 1);
    }
    if (opts.useMarkov) {
      const m = markov1(filt); const mx = Math.max(...m, 1);
      for (let n = 1; n <= NUM; n++) scores[n] += m[n] / mx * (opts.wMarkov || 1);
    }
    if (opts.useTerm) {
      const t = terminaisons(filt, 60);
      for (let n = 1; n <= NUM; n++) scores[n] += t[n] * (opts.wTerm || 1);
    }
    if (opts.useJour) {
      const j = jourAff(hist, jour); const mx = Math.max(...j, 1);
      for (let n = 1; n <= NUM; n++) scores[n] += j[n] / mx * (opts.wJour || 1);
    }

    const ranked = [...Array(NUM)].map((_, i) => ({ n: i + 1, s: scores[i + 1] }))
      .sort((a, b) => b.s - a.s).slice(0, opts.topN || 5).map(x => x.n);
    for (const n of target.gagnants) { total++; if (ranked.includes(n)) hits++; }
  }
  return { rate: hits / total, ratio: (hits / total) / BASE, hits, total };
}

function label(o) {
  return JSON.stringify(o);
}

console.log("Base hasard =", (BASE * 100).toFixed(2) + "%  |  tirages dispo:", draws.length);
console.log("");

const plan = [
  { name: "A: Freq GLOBALE (6 ans, systeme actuel)", o: { useGlobal: true, wGlobal: 1, topN: 5 } },
  { name: "B: Freq DECAY hl=60", o: { useFreqDecay: true, halfLife: 60, wDecay: 1, topN: 5 } },
  { name: "C: Freq DECAY hl=150", o: { useFreqDecay: true, halfLife: 150, wDecay: 1, topN: 5 } },
  { name: "D: Freq DECAY hl=300", o: { useFreqDecay: true, halfLife: 300, wDecay: 1, topN: 5 } },
  { name: "E: DECAY(150)+MARKOV+TERM+JOUR", o: { useFreqDecay: true, halfLife: 150, wDecay: 1, useMarkov: true, wMarkov: 1, useTerm: true, wTerm: 1, useJour: true, wJour: 1, topN: 5 } },
  { name: "F: DECAY(60)+MARKOV+TERM+JOUR", o: { useFreqDecay: true, halfLife: 60, wDecay: 1, useMarkov: true, wMarkov: 1, useTerm: true, wTerm: 1, useJour: true, wJour: 1, topN: 5 } },
];

for (const p of plan) {
  const r = evalModel(p.o, 4000);
  console.log(p.name.padEnd(40), "=>", (r.rate * 100).toFixed(2) + "%", "x" + r.ratio.toFixed(3),
    "(" + r.hits + "/" + r.total + ")");
}
