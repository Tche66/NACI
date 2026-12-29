// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 12 — Boost DOUBLES adaptatif (Digital), walk-forward honnete
//  Le lift des doubles est estime sur le PASSE seul (counts pool G+M), jamais sur le futur.
//  Base Digital = .5*PoolAll + .5*PoolDepuis2024 (meilleur blend d'amel10). Non-Digital = G.
// ═══════════════════════════════════════════════════════════
const db=require("./db").loadDB();
const NUM=90, BASE=5/NUM;
const chrono=db.draws.slice().reverse(), N=chrono.length;
const DIGI=new Set(["Digital Reveil 7h","Digital Reveil 8h","Digital 21h","Digital 22h","Digital 23h","Digital 7h"]);
const DOUBLES=new Set([11,22,33,44,55,66,77,88]);
const END9=new Set([9,19,29,39,49,59,69,79,89]);
function foldOf(i){ return i<Math.floor(N/3)?0:(i<Math.floor(2*N/3)?1:2); }
function halfOf(d){ const m=+d.date.slice(3,5), y=+d.date.slice(6); return y+"-"+(m<=6?"H1":"H2"); }
const mk=()=>Array(NUM+1).fill(0);
const gC=mk(); let gD=0;
let poolAll=mk(), poolAllTot=0, pool24=mk(), pool24Tot=0;
const digDec1000={f:Math.pow(0.5,1/1000),w:Array(NUM+1).fill(0),sum:0};

function liftOf(counts,tot,set){
  if(!tot) return 1;
  let hit=0; for(const n of set) hit+=counts[n];
  const exp=tot*set.size/NUM;
  return exp? hit/exp : 1;
}
function clip(x,a,b){ return Math.min(b,Math.max(a,x)); }

const models=[];
function M(name,fn){ models.push({name,fn,acc:{}}); }
function addHit(m,b,hit){ const a=m.acc[b]=m.acc[b]||{h:0,t:0}; a.t++; if(hit)a.h++; }

// Features calculees par tirage
function features(){
  const F={};
  F.pG=Array(NUM+1).fill(0); for(let n=1;n<=NUM;n++) F.pG[n]= gD? gC[n]/(5*gD):0;
  F.pPoolAll=Array(NUM+1).fill(0); for(let n=1;n<=NUM;n++) F.pPoolAll[n]= poolAllTot? poolAll[n]/poolAllTot:0;
  F.pPool24=Array(NUM+1).fill(0); for(let n=1;n<=NUM;n++) F.pPool24[n]= pool24Tot? pool24[n]/pool24Tot:0;
  F.pDec=Array(NUM+1).fill(0); for(let n=1;n<=NUM;n++) F.pDec[n]= digDec1000.sum? digDec1000.w[n]/digDec1000.sum:0;
  F.base=Array(NUM+1).fill(0); for(let n=1;n<=NUM;n++) F.base[n]=0.5*F.pPoolAll[n]+0.5*F.pPool24[n];
  // lifts adaptatifs (passe seul)
  F.liftDAll=liftOf(poolAll,poolAllTot,DOUBLES);
  F.liftD24=liftOf(pool24,pool24Tot,DOUBLES);
  F.lift9All=liftOf(poolAll,poolAllTot,END9);
  F.lift9_24=liftOf(pool24,pool24Tot,END9);
  F.liftDDec=liftOf(digDec1000.w,digDec1000.sum,DOUBLES);
  // shrinkage des lifts selon taille d'echantillon: poids = tot/(tot+3000)
  const sh=(lift,tot)=>1+(lift-1)*(tot/(tot+3000));
  F.liftDAllS=clip(sh(F.liftDAll,poolAllTot),0.90,1.30);
  F.liftD24S=clip(sh(F.liftD24,pool24Tot),0.90,1.30);
  F.liftDDecS=clip(sh(F.liftDDec,digDec1000.sum),0.90,1.30);
  F.lift9_24S=clip(sh(F.lift9_24,pool24Tot),0.95,1.20);
  F.poolAllTot=poolAllTot; F.pool24Tot=pool24Tot;
  return F;
}
function digScore(F,mode,out){
  for(let n=1;n<=NUM;n++){
    let s=F.base[n];
    const isD=DOUBLES.has(n), is9=END9.has(n);
    if(mode==="raw"||mode==="base") {}
    else if(mode==="boostAllS"){ if(isD) s*=F.liftDAllS; }
    else if(mode==="boost24S"){ if(isD) s*=F.liftD24S; }
    else if(mode==="boostDecS"){ if(isD) s*=F.liftDDecS; }
    else if(mode==="boost24S+9"){ if(isD)s*=F.liftD24S; if(is9)s*=F.lift9_24S; }
    else if(mode==="fix15"){ if(isD) s*=1.15; }
    else if(mode==="smoothD"){ /* traite apres */ }
    out[n]=s;
  }
  if(mode==="smoothD"){
    let gm=0; for(const n of DOUBLES) gm+=F.base[n]; gm/=DOUBLES.size;
    for(const n of DOUBLES) out[n]=0.5*F.base[n]+0.5*gm;
  }
  if(mode==="smoothD+boost9"){
    let gm=0; for(const n of DOUBLES) gm+=F.base[n]; gm/=DOUBLES.size;
    for(let n=1;n<=NUM;n++){ if(DOUBLES.has(n)) out[n]=0.5*F.base[n]+0.5*gm; if(END9.has(n)) out[n]*=F.lift9_24S; }
  }
}
function mkModel(mode, digBase){
  return (F,isDig,out)=>{
    if(!isDig){ for(let n=1;n<=NUM;n++) out[n]=F.pG[n]; return; }
    if(digBase==="dec"){ // partir de pDec au lieu de base
      for(let n=1;n<=NUM;n++) out[n]=F.pDec[n];
      if(mode==="boostDecS"){ for(const n of DOUBLES) out[n]*=F.liftDDecS; }
      return;
    }
    digScore(F,mode,out);
  };
}
M("REF base .5Pool+.5Pool24", mkModel("base"));
M("BoostDoubles AllShrink", mkModel("boostAllS"));
M("BoostDoubles 24Shrink", mkModel("boost24S"));
M("BoostDoubles 24Shrink +End9", mkModel("boost24S+9"));
M("BoostDoubles fixe x1.15", mkModel("fix15"));
M("Smooth doubles .5", mkModel("smoothD"));
M("Smooth doubles .5 +End9", mkModel("smoothD+boost9"));
M("DigDec1000 seul", mkModel("base","dec"));
M("DigDec1000 +BoostDecS", mkModel("boostDecS","dec"));
// Modele "pool24 seul + boost24S"
M("Pool24 seul +Boost24S", (F,isDig,out)=>{ if(!isDig){ for(let n=1;n<=NUM;n++)out[n]=F.pG[n]; return;} for(let n=1;n<=NUM;n++){ out[n]=F.pPool24[n]*(DOUBLES.has(n)?F.liftD24S:1); } });

function top5set(scores){ const best=[]; for(let n=1;n<=NUM;n++){ const s=scores[n]; if(best.length<5)best.push([s,n]); else { let mi=0; for(let j=1;j<5;j++) if(best[j][0]<best[mi][0])mi=j; if(s>best[mi][0])best[mi]=[s,n]; } } return new Set(best.map(b=>b[1])); }
const scores=Array(NUM+1).fill(0); const WARM=500;
for(let i=0;i<N;i++){
  const cur=chrono[i], isDig=DIGI.has(cur.type);
  if(i>=WARM){
    const F=features();
    const fold=["A","B","C"][foldOf(i)], grp=isDig?"Dig":"Non", h=halfOf(cur);
    const buckets=[fold+"-"+grp, fold+"-ALL"];
    if(h>="2025-H1") buckets.push(h+"-"+grp, h+"-ALL");
    for(const m of models){ m.fn(F,isDig,scores); const top=top5set(scores); for(const n of cur.gagnants){ const hit=top.has(n); for(const b of buckets) addHit(m,b,hit); } }
  }
  for(const n of cur.gagnants) gC[n]++;
  gD++;
  if(isDig){
    for(const n of cur.gagnants){ poolAll[n]++; poolAllTot++; if(+cur.date.slice(6)>=2024){pool24[n]++;pool24Tot++;} }
    if(Array.isArray(cur.machine)) for(const n of cur.machine){ poolAll[n]++; poolAllTot++; if(+cur.date.slice(6)>=2024){pool24[n]++;pool24Tot++;} }
    const s=digDec1000; for(let n=1;n<=NUM;n++)s.w[n]*=s.f; s.sum*=s.f;
    for(const n of cur.gagnants)s.w[n]++;
    if(Array.isArray(cur.machine)) for(const n of cur.machine)s.w[n]++;
    s.sum+=cur.gagnants.length+(Array.isArray(cur.machine)?cur.machine.length:0);
  }
}
const fmt=r=>(r*100).toFixed(2)+"% x"+(r/BASE).toFixed(2);
function get(m,b){ const a=m.acc[b]; return a&&a.t?a.h/a.t:null; }
const cols=["B-Dig","C-Dig","2025-H1-Dig","2025-H2-Dig","2026-H1-Dig","2026-H2-Dig","C-ALL","2025-H2-ALL","2026-H1-ALL","2026-H2-ALL"];
console.log("modele".padEnd(34), cols.map(c=>c.padEnd(15)).join(""));
for(const m of models) console.log(m.name.padEnd(34), cols.map(c=>{const r=get(m,c); return (r===null?"-":fmt(r)).padEnd(15);}).join(""));
console.log("\nTotaux Dig par bucket (numeros):");
for(const c of cols.filter(c=>c.endsWith("Dig"))){ const a=models[0].acc[c]; if(a) console.log(c, a.t); }
