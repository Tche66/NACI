// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 3 — WALK-FORWARD STRICT (anti-fuite)
//  Pour chaque cible i, on n'utilise QUE draws[i+1 .. fin] (passé).
//  Compteurs maintenus en remontant du plus ancien au plus recent.
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const NUM = 90;
const draws = db.draws; // 0 = plus recent
const N = draws.length;
const BASE = 5 / NUM;

function jourDe(d) {
  const p = d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return new Date(+p[3], +p[2] - 1, +p[1]).getDay();
}
function norm(arr) { const m = Math.max(...arr.slice(1)); return arr.map(x => (m ? x / m : 0)); }

const types = [...new Set(draws.map(d => d.type))];
const allCount = Array(NUM + 1).fill(0);
const jourCount = Array.from({ length: 7 }, () => Array(NUM + 1).fill(0));
const typeCount = {}; const typeMach = {}; const typeDrawsCount = {};
for (const t of types) { typeCount[t] = Array(NUM + 1).fill(0); typeMach[t] = Array(NUM + 1).fill(0); typeDrawsCount[t] = 0; }

const NAMES = [
  "perType", "allType", "jour", "machine",
  "perType+all", "perType+jour", "all+jour", "perType+all+jour",
  "perType+all+jour+machine", "perType+all+jour+anti"
];
const results = {}; for (const n of NAMES) results[n] = { hits: 0, total: 0 };

const MINHIST = 30;
const maxTest = Math.min(5000, N - 60);

function scoreTop5(scores) {
  return [...Array(NUM)].map((_, i) => ({ n: i + 1, s: scores[i + 1] }))
    .sort((a, b) => b.s - a.s).slice(0, 5).map(x => x.n);
}
function record(name, scores) {
  const top = scoreTop5(scores);
  for (const n of draws[i_].gagnants) { results[name].total++; if (top.includes(n)) results[name].hits++; }
}

let i_;
for (let i = N - 1; i >= 0; i--) {
  i_ = i;
  const target = draws[i];
  const jour = jourDe(target);
  const t = target.type;

  if (typeDrawsCount[t] < MINHIST) {
    // pas assez d'histoire: on ajoute quand meme aux compteurs et on passe
    if (target.gagnants) for (const n of target.gagnants) { allCount[n]++; jourCount[jour][n]++; typeCount[t][n]++; }
    if (target.machine) for (const n of target.machine) typeMach[t][n]++;
    typeDrawsCount[t]++;
    continue;
  }
  if (i > maxTest) { // encore dans la zone de "pre-entrainement" pour certains modeles, on score quand meme les testables
  }

  const allN = norm(allCount);
  const jourN = norm(jourCount[jour]);
  const typeN = norm(typeCount[t]);
  const machN = norm(typeMach[t]);
  const lastDraw = draws[i + 1]; // tirage passe le plus recent pour ce type (approx)

  const s_perType = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s_perType[n] = typeN[n];
  const s_allType = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s_allType[n] = allN[n];
  const s_jour = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s_jour[n] = jourN[n];
  const s_machine = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s_machine[n] = machN[n];

  const s_pt_all = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s_pt_all[n] = typeN[n] + allN[n];
  const s_pt_jour = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s_pt_jour[n] = typeN[n] + jourN[n];
  const s_all_jour = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s_all_jour[n] = allN[n] + jourN[n];
  const s_all3 = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s_all3[n] = typeN[n] + allN[n] + jourN[n];
  const s_all3m = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s_all3m[n] = typeN[n] + allN[n] + jourN[n] + machN[n];
  const s_anti = Array(NUM + 1).fill(0);
  for (let n = 1; n <= NUM; n++) s_anti[n] = typeN[n] + allN[n] + jourN[n];
  if (lastDraw && lastDraw.gagnants) for (const n of lastDraw.gagnants) s_anti[n] -= 0.3;

  record("perType", s_perType);
  record("allType", s_allType);
  record("jour", s_jour);
  record("machine", s_machine);
  record("perType+all", s_pt_all);
  record("perType+jour", s_pt_jour);
  record("all+jour", s_all_jour);
  record("perType+all+jour", s_all3);
  record("perType+all+jour+machine", s_all3m);
  record("perType+all+jour+anti", s_anti);

  // MAJ des compteurs pour le tirage suivant (plus ancien)
  if (target.gagnants) for (const n of target.gagnants) { allCount[n]++; jourCount[jour][n]++; typeCount[t][n]++; }
  if (target.machine) for (const n of target.machine) typeMach[t][n]++;
  typeDrawsCount[t]++;
}

console.log("Base hasard =", (BASE * 100).toFixed(2) + "%   (tirages testes: " + results["perType"].total + ")");
for (const n of NAMES) {
  const r = results[n];
  const rate = r.hits / r.total;
  console.log(n.padEnd(30), "=>", (rate * 100).toFixed(2) + "%", "x" + (rate / BASE).toFixed(3));
}
