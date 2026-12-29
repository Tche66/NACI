// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 10 — Modeles centres Digital, breakdown par groupe
//  Digital: pool G+M de tous les types Digital (biais partage), decay en tirages Digital
//  NonDigital: variantes benchmark. Buckets: tiers A/B/C x groupe + semestres recents
// ═══════════════════════════════════════════════════════════
const db=require("./db").loadDB();
const NUM=90, BASE=5/NUM;
const chrono=db.draws.slice().reverse(), N=chrono.length;
const DIGI=new Set(["Digital Reveil 7h","Digital Reveil 8h","Digital 21h","Digital 22h","Digital 23h","Digital 7h"]);
const DRAW_CATEGORIES={digital:[...DIGI],matin:["Reveil","La Matinale","Premiere Heure","Kado","Cash","Soutra","Benediction"],midi:["Etoile","Emergence","Fortune","Privilege","Solution","Diamant","Prestige"],aprem:["Akwaba","Sika","Baraka","Monni","Wari","Moaye","Awale"],soir:["Monday Special","Lucky Tuesday","Midweek","Fortune Thursday","Friday Bonanza","National","Espoir"],afterwork:["Afterwork"],weekend:["Special Weekend 1h","Special Weekend 3h"]};
function catOf(t){ for(const [c,ts] of Object.entries(DRAW_CATEGORIES)) if(ts.includes(t)) return c; return "global"; }
function foldOf(i){ return i<Math.floor(N/3)?0:(i<Math.floor(2*N/3)?1:2); }
function halfOf(d){ const m=+d.date.slice(3,5), y=+d.date.slice(6); return y+"-"+(m<=6?"H1":"H2"); }

const mk=()=>Array(NUM+1).fill(0);
const types=[...new Set(chrono.map(d=>d.type))];
const gC=mk(); let gD=0;
const tC={},tD={};
const cC={},cD={};
for(const t of types){ tC[t]=mk(); tD[t]=0; const c=catOf(t); cC[c]=cC[c]||mk(); cD[c]=cD[c]||0; }
// Digital pool counts
let digG=mk(), digGD=0, digM=mk(), digMD=0;
let nonG=mk(), nonGD=0, nonM=mk(), nonMD=0;
const DDEC_HL=[200,500,1000,2500,5000];
const digDec=DDEC_HL.map(h=>({h,f:Math.pow(0.5,1/h),w:Array(NUM+1).fill(0),sum:0}));
let digGDec = DDEC_HL.map(h=>({h,f:Math.pow(0.5,1/h),w:Array(NUM+1).fill(0),sum:0})); // gagnants seuls
// Pool Digital seulement a partir du 01/01/2024
let digPool24=mk(), digPool24Tot=0;
// Decay global HL2000 (tous types, gagnants) pour variante Non-Digital
const gDec2000={f:Math.pow(0.5,1/2000),w:Array(NUM+1).fill(0),sum:0};

const models=[];
function M(name,fn){ models.push({name,fn,acc:{}}); }
function addHit(m,bucket,n,isHit){ const a=m.acc[bucket]=m.acc[bucket]||{h:0,t:0}; a.t++; if(isHit)a.h++; }
const arrFrom=(fn)=>{ const a=Array(NUM+1).fill(0); for(let n=1;n<=NUM;n++)a[n]=fn(n); return a; };

function buildFeatures(cur){
  const t=cur.type,cat=catOf(t),isDig=DIGI.has(t);
  const F={t,cat,isDig,typeDraws:tD[t]};
  F.pG=arrFrom(n=>gD?gC[n]/(5*gD):0);
  F.pT=arrFrom(n=>tD[t]?tC[t][n]/(5*tD[t]):0);
  F.pC=arrFrom(n=>(cD[cat]?cC[cat][n]/(5*cD[cat]):0));
  F.pDigG=arrFrom(n=>digGD?digG[n]/(5*digGD):0);
  F.pDigM=arrFrom(n=>digMD?digM[n]/(5*digMD):0);
  const poolTot=5*(digGD+digMD);
  F.pDigPool=arrFrom(n=>poolTot?(digG[n]+digM[n])/poolTot:0);
  const nonTot=5*(nonGD+nonMD);
  F.pNonPool=arrFrom(n=>nonTot?(nonG[n]+nonM[n])/nonTot:0);
  F.pDigDec=digDec.map(s=>arrFrom(n=>s.sum?s.w[n]/s.sum:0)); // s.sum = total poids numeros (G+M)
  F.pDigGDec=digGDec.map(s=>arrFrom(n=>s.sum?s.w[n]/s.sum:0));
  F.pDigPool24=arrFrom(n=>digPool24Tot?digPool24[n]/digPool24Tot:0);
  F.pGdec2000=arrFrom(n=>gDec2000.sum?gDec2000.w[n]/gDec2000.sum:0);
  F.tCount=tC[t];
  F.pS100=arrFrom(n=>(tC[t][n]+500*F.pG[n])/(5*(tD[t]+100||1)));
  F.pCshr100=arrFrom(n=>((cC[cat]?cC[cat][n]:0)+500*F.pG[n])/(5*((cD[cat]||0)+100||1)));
  return F;
}
// helpers de modeles
function copyFeat(feat){ return (F,out)=>{ const a=F[feat]; for(let n=1;n<=NUM;n++)out[n]=a[n]; }; }
function digOr(digFn,nonFn){ return (F,out)=>{ (F.isDig?digFn:nonFn)(F,out); }; }
function blend(featA,wA,featB,wB){ return (F,out)=>{ const a=F[featA],b=F[featB]; for(let n=1;n<=NUM;n++)out[n]=wA*a[n]+wB*b[n]; }; }
function shrinkTo(k,priorFeat){ return (F,out)=>{ const p=F[priorFeat]; for(let n=1;n<=NUM;n++) out[n]=(F.tCount[n]+5*k*p[n])/(5*(F.typeDraws+k||1)); }; }

M("BENCH G seul", copyFeat("pG"));
M("BENCH ShrinkC100", copyFeat("pCshr100"));
M("BENCH ShrinkT100->G", copyFeat("pS100"));
// Digital pool (all-history), non-digital = G
M("Dig: pDigPool / Non:G", digOr(copyFeat("pDigPool"), copyFeat("pG")));
M("Dig: pDigG / Non:G", digOr(copyFeat("pDigG"), copyFeat("pG")));
M("Dig: pDigM / Non:G", digOr(copyFeat("pDigM"), copyFeat("pG")));
M("Dig: pDigPool / Non:ShrinkC100", digOr(copyFeat("pDigPool"), copyFeat("pCshr100")));
M("Dig: pDigPool / Non:pNonPool", digOr(copyFeat("pDigPool"), copyFeat("pNonPool")));
// Digital decay pooled G+M
DDEC_HL.forEach((h,i)=>{
  M("Dig: DigPoolDecHL"+h+" / Non:G", digOr((F,out)=>{ const a=F.pDigDec[i]; for(let n=1;n<=NUM;n++)out[n]=a[n]; }, copyFeat("pG")));
  M("Dig: DigGDecHL"+h+" / Non:G", digOr((F,out)=>{ const a=F.pDigGDec[i]; for(let n=1;n<=NUM;n++)out[n]=a[n]; }, copyFeat("pG")));
});
// Digital: subtype shrink -> digpool prior
for(const k of [20,100,300]) M("Dig: Tshr->DigPool k="+k+" / Non:ShrinkC100", digOr(shrinkTo(k,"pDigPool"), copyFeat("pCshr100")));
// Digital: blends pool + type
M("Dig: .5DigPool+.5pT / Non:ShrinkC100", digOr(blend("pDigPool",0.5,"pT",0.5), copyFeat("pCshr100")));
M("Dig: .5DigPoolDec500+.5pT / Non:ShrinkC100", digOr((F,out)=>{ const a=F.pDigDec[1]; for(let n=1;n<=NUM;n++)out[n]=0.5*a[n]+0.5*F.pT[n]; }, copyFeat("pCshr100")));
M("Dig: DigPoolDec500 / Non:ShrinkC100", digOr((F,out)=>{ const a=F.pDigDec[1]; for(let n=1;n<=NUM;n++)out[n]=a[n]; }, copyFeat("pCshr100")));
// Tous types: pool selon groupe (digpool pour dig, nonpool pour non)
M("GroupPool partout", digOr(copyFeat("pDigPool"), copyFeat("pNonPool")));
// Pool Digital depuis 2024
M("Dig: pDigPool24 / Non:G", digOr(copyFeat("pDigPool24"), copyFeat("pG")));
M("Dig: pDigPool24 / Non:Gdec2000", digOr(copyFeat("pDigPool24"), copyFeat("pGdec2000")));
M("Dig: pDigPool / Non:Gdec2000", digOr(copyFeat("pDigPool"), copyFeat("pGdec2000")));
for(const k of [100,300]) M("Dig: Tshr->DigPool24 k="+k+" / Non:G", digOr(shrinkTo(k,"pDigPool24"), copyFeat("pG")));
// Blend pool24 + pool all-history
M("Dig: .5Pool+.5Pool24 / Non:G", digOr(blend("pDigPool",0.5,"pDigPool24",0.5), copyFeat("pG")));

function top5set(scores){ const best=[]; for(let n=1;n<=NUM;n++){ const s=scores[n]; if(best.length<5)best.push([s,n]); else { let mi=0; for(let j=1;j<5;j++) if(best[j][0]<best[mi][0])mi=j; if(s>best[mi][0])best[mi]=[s,n]; } } return new Set(best.map(b=>b[1])); }
const scores=Array(NUM+1).fill(0); const WARM=500;
for(let i=0;i<N;i++){
  const cur=chrono[i],t=cur.type,cat=catOf(t),isDig=DIGI.has(t);
  if(i>=WARM){
    const F=buildFeatures(cur);
    const fold=["A","B","C"][foldOf(i)], grp=isDig?"Dig":"Non";
    const buckets=[fold+"-"+grp, fold+"-ALL"];
    const h=halfOf(cur); if(h>="2025-H2") buckets.push(h+"-"+grp, h+"-ALL");
    for(const m of models){ m.fn(F,scores); const top=top5set(scores); for(const n of cur.gagnants){ const hit=top.has(n); for(const b of buckets) addHit(m,b,n,hit); } }
  }
  // update
  for(const n of cur.gagnants){ gC[n]++; tC[t][n]++; cC[cat][n]++; if(isDig)digG[n]++; else nonG[n]++; }
  gD++; tD[t]++; cD[cat]++; if(isDig)digGD++; else nonGD++;
  if(Array.isArray(cur.machine)&&cur.machine.length){ for(const n of cur.machine){ if(isDig)digM[n]++; else nonM[n]++; } if(isDig)digMD++; else nonMD++; }
  if(isDig){
    for(const s of digDec){ for(let n=1;n<=NUM;n++)s.w[n]*=s.f; s.sum*=s.f; for(const n of cur.gagnants)s.w[n]++; if(Array.isArray(cur.machine))for(const n of cur.machine)s.w[n]++; s.sum+= (Array.isArray(cur.machine)?cur.machine.length:0)+cur.gagnants.length; }
    for(const s of digGDec){ for(let n=1;n<=NUM;n++)s.w[n]*=s.f; s.sum*=s.f; for(const n of cur.gagnants)s.w[n]++; s.sum+=cur.gagnants.length; }
    if(+cur.date.slice(6)>=2024){ for(const n of cur.gagnants){digPool24[n]++;digPool24Tot++;} if(Array.isArray(cur.machine)) for(const n of cur.machine){digPool24[n]++;digPool24Tot++;} }
  }
  { const s=gDec2000; for(let n=1;n<=NUM;n++)s.w[n]*=s.f; s.sum*=s.f; for(const n of cur.gagnants)s.w[n]++; s.sum+=cur.gagnants.length; }
}
const fmt=r=>(r*100).toFixed(2)+"% x"+(r/BASE).toFixed(2);
function get(m,b){ const a=m.acc[b]; return a&&a.t? a.h/a.t : null; }
const cols=["A-Dig","A-Non","B-Dig","B-Non","C-Dig","C-Non","C-ALL","2026-H1-ALL","2026-H2-ALL","2026-H2-Dig","2026-H2-Non"];
console.log("modele".padEnd(44), cols.map(c=>c.padEnd(15)).join(""));
for(const m of models){ console.log(m.name.padEnd(44), cols.map(c=>{ const r=get(m,c); return (r===null?"-":fmt(r)).padEnd(15); }).join("")); }
// totaux par bucket (verification)
console.log("\nTotaux (base):");
for(const c of cols){ const a=models[0].acc[c]; if(a) console.log(c, a.t+" numeros ("+a.t/5+" tirages)"); }
