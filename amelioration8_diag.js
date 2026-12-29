// Diagnostic: biais par ere x groupe, machine vs gagnants, composition
const db = require("./db").loadDB();
const NUM=90;
const chrono = db.draws.slice().reverse();
const DIGI = new Set(["Digital Reveil 7h","Digital Reveil 8h","Digital 21h","Digital 22h","Digital 23h","Digital 7h"]);
function yearOf(d){ return +d.date.slice(6); }
function freq(arr){ const f=Array(NUM+1).fill(0); for(const d of arr) for(const n of d.gagnants) f[n]++; return f; }
function chi2(f,totalSlots){ const e=totalSlots/NUM; let c=0; for(let n=1;n<=NUM;n++) c+=(f[n]-e)*(f[n]-e)/e; return c; } // df=89, seuil ~112 (5%)
function top5ceil(f,totalSlots){ return f.slice(1).map(x=>x/totalSlots).sort((a,b)=>b-a).slice(0,5).reduce((a,b)=>a+b,0); }
function corr(a,b){ // a,b arrays indexees 1..90
  const xs=[],ys=[]; for(let n=1;n<=NUM;n++){xs.push(a[n]);ys.push(b[n]);}
  const mx=xs.reduce((s,v)=>s+v,0)/90, my=ys.reduce((s,v)=>s+v,0)/90;
  let num=0,dx=0,dy=0; for(let i=0;i<90;i++){num+=(xs[i]-mx)*(ys[i]-my);dx+=(xs[i]-mx)**2;dy+=(ys[i]-my)**2;}
  return dx&&dy? num/Math.sqrt(dx*dy):0;
}
function stats(label, arr){
  if(arr.length<30) { console.log(label.padEnd(38), "n="+arr.length+" (trop petit)"); return; }
  const f=freq(arr), tot=arr.length*5;
  const withM=arr.filter(d=>Array.isArray(d.machine)&&d.machine.length);
  const mf=Array(NUM+1).fill(0); for(const d of withM) for(const n of d.machine) mf[n]++;
  const overlap = withM.length? withM.reduce((s,d)=> s + d.gagnants.filter(n=>d.machine.includes(n)).length,0)/withM.length : 0;
  console.log(label.padEnd(38),
    "n="+String(arr.length).padStart(5),
    "mach="+ (100*withM.length/arr.length).toFixed(0)+"%",
    "Chi2="+chi2(f,tot).toFixed(0).padStart(4),
    "plafond="+ (top5ceil(f,tot)*100).toFixed(2)+"%",
    "corrMach="+ (withM.length>30? corr(f,mf).toFixed(2):" - "),
    "overlap="+overlap.toFixed(3)+"/5 (attendu 0.278)");
}
console.log("--- PAR ANNEE (tous types) ---");
for(let y=2021;y<=2026;y++) stats("annee "+y, chrono.filter(d=>yearOf(d)===y));
console.log("\n--- PAR ANNEE x GROUPE ---");
for(let y=2021;y<=2026;y++){
  stats(y+" Digital", chrono.filter(d=>yearOf(d)===y&&DIGI.has(d.type)));
  stats(y+" non-Digital", chrono.filter(d=>yearOf(d)===y&&!DIGI.has(d.type)));
}
console.log("\n--- CORRELATION moitie1 -> moitie2 (persistance du biais) ---");
function persist(label, arr){
  if(arr.length<100) return;
  const h1=arr.slice(0,Math.floor(arr.length/2)), h2=arr.slice(Math.floor(arr.length/2));
  console.log(label.padEnd(38), "corr(freq moitie1, freq moitie2) =", corr(freq(h1),freq(h2)).toFixed(3), " (n="+arr.length+")");
}
for(let y=2021;y<=2026;y++){ persist(y+" tous", chrono.filter(d=>yearOf(d)===y)); persist(y+" Digital", chrono.filter(d=>yearOf(d)===y&&DIGI.has(d.type))); }
persist("2025-2026 tous", chrono.filter(d=>yearOf(d)>=2025));
persist("2023-2024 tous", chrono.filter(d=>yearOf(d)>=2023&&yearOf(d)<=2024));
persist("2021-2022 tous", chrono.filter(d=>yearOf(d)<=2022));
console.log("\n--- PAR TYPE (periode recente 2025-2026, n>=100) ---");
const recent=chrono.filter(d=>yearOf(d)>=2025);
const byT={}; for(const d of recent)(byT[d.type]=byT[d.type]||[]).push(d);
for(const t of Object.keys(byT).sort((a,b)=>byT[b].length-byT[a].length)){
  if(byT[t].length>=100) stats(t, byT[t]);
}
console.log("\n--- Machine presence par annee ---");
for(let y=2021;y<=2026;y++){ const a=chrono.filter(d=>yearOf(d)===y); const m=a.filter(d=>Array.isArray(d.machine)&&d.machine.length).length; console.log(y, m+"/"+a.length, (100*m/a.length).toFixed(1)+"%"); }
