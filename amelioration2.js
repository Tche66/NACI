// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 2 — recherche du plafond de signal
//  Mesure OUT-OF-SAMPLE stricte (walk-forward).
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const NUM = 90;
const draws = db.draws;
const BASE = 5 / NUM;

function jourDe(d) {
  const p = d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return new Date(+p[3], +p[2] - 1, +p[1]).getDay();
}
const norm = (arr) => { const m = Math.max(...arr.slice(1)); return arr.map(x => m ? x / m : 0); };

// Variables pre-calculees
const allGlob = Array(NUM + 1).fill(0);
for (const d of draws) for (const n of d.gagnants) allGlob[n]++;
const allGlobN = norm(allGlob);
const jourGlob = Array.from({ length: 7 }, () => Array(NUM + 1).fill(0));
for (const d of draws) for (const n of d.gagnants) jourGlob[jourDe(d)][n]++;
const jourGlobN = jourGlob.map(norm);

// Machine numbers signal: recent machines of same type -> gagnants
function buildSignals() {
  // per-type history index
  return null;
}

function evalModel(opts, maxTest) {
  let hits = 0, total = 0;
  for (let i = 0; i < Math.min(maxTest, draws.length - 60); i++) {
    const target = draws[i];
    const jour = jourDe(target);
    const scores = Array(NUM + 1).fill(0);

    // Same-type history
    const filt = [];
    for (let k = i + 1; k < draws.length; k++) if (draws[k].type === target.type) filt.push(draws[k]);
    if (filt.length < 30) continue;

    if (opts.usePerType) {
      const f = Array(NUM + 1).fill(0);
      for (const d of filt) for (const n of d.gagnants) f[n]++;
      const fn = norm(f);
      for (let n = 1; n <= NUM; n++) scores[n] += fn[n] * opts.wPerType;
    }
    if (opts.useAllType) {
      for (let n = 1; n <= NUM; n++) scores[n] += allGlobN[n] * opts.wAllType;
    }
    if (opts.useJour) {
      for (let n = 1; n <= NUM; n++) scores[n] += jourGlobN[jour][n] * opts.wJour;
    }
    if (opts.useMachine) {
      // machines des 'lookback' derniers tirages de meme type -> boost gagnants probables
      const lb = opts.machineLookback || 60;
      const mfreq = Array(NUM + 1).fill(0);
      for (const d of filt.slice(0, lb)) if (d.machine) for (const n of d.machine) mfreq[n]++;
      const mn = norm(mfreq);
      for (let n = 1; n <= NUM; n++) scores[n] += mn[n] * opts.wMachine;
    }
    if (opts.useAnti) {
      // penalise les numeros du dernier tirage de ce type
      if (filt[0]) for (const n of filt[0].gagnants) scores[n] -= opts.wAnti;
    }

    const ranked = [...Array(NUM)].map((_, i) => ({ n: i + 1, s: scores[i + 1] }))
      .sort((a, b) => b.s - a.s).slice(0, 5).map(x => x.n);
    for (const n of target.gagnants) { total++; if (ranked.includes(n)) hits++; }
  }
  return { rate: hits / total, ratio: (hits / total) / BASE, hits, total };
}

const plan = [
  { name: "perType seul", o: { usePerType: true, wPerType: 1 } },
  { name: "allType seul", o: { useAllType: true, wAllType: 1 } },
  { name: "jour seul", o: { useJour: true, wJour: 1 } },
  { name: "machine seul", o: { useMachine: true, wMachine: 1, machineLookback: 60 } },
  { name: "perType + allType (1:1)", o: { usePerType: true, wPerType: 1, useAllType: true, wAllType: 1 } },
  { name: "perType + allType (1:0.5)", o: { usePerType: true, wPerType: 1, useAllType: true, wAllType: 0.5 } },
  { name: "perType + jour (1:1)", o: { usePerType: true, wPerType: 1, useJour: true, wJour: 1 } },
  { name: "perType + allType + jour (1:1:1)", o: { usePerType: true, wPerType: 1, useAllType: true, wAllType: 1, useJour: true, wJour: 1 } },
  { name: "perType + all + jour + machine", o: { usePerType: true, wPerType: 1, useAllType: true, wAllType: 1, useJour: true, wJour: 1, useMachine: true, wMachine: 1 } },
  { name: "+ anti-repet", o: { usePerType: true, wPerType: 1, useAllType: true, wAllType: 1, useJour: true, wJour: 1, useAnti: true, wAnti: 0.3 } },
];
console.log("Base hasard =", (BASE * 100).toFixed(2) + "%");
for (const p of plan) {
  const r = evalModel(p.o, 4000);
  console.log(p.name.padEnd(36), "=>", (r.rate * 100).toFixed(2) + "%", "x" + r.ratio.toFixed(3));
}
