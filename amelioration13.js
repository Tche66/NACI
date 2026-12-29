// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 13 — Choix final: ensembles Digital + variantes Non-Digital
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
const gC=mk(); let gD=0;
const cC={},cD={};
const types=[...new Set(chrono.map(d=>d.type))];
for(const t of types){ const c=catOf(t); cC[c]=cC[c]||mk(); cD[c]=cD[c]||0; }
let poolAll=mk(), poolAllTot=0, pool24=mk(), pool24Tot=0;
let nonG=mk(), nonGD=0;
const digDec={f:Math.pow(0.5,1/1000),w:Array(NUM+1).fill(0),sum:0};
const gDec2000={f:Math.pow(0.5,1/2000),w:Array(NUM+1).fill(0),sum:0};

const models=[];
function M(name,fn){ models.push({name,fn,acc:{}}); }
function addHit(m,b,hit){ const a=m.acc[b]=m.acc[b]||{h:0,t:0}; a.t++; if(hit)a.h++; }
function features(cur){
  const F={};
  const arr=fn=>{ const a=Array(NUM+1).fill(0); for(let n=1;n<=NUM;n++)a[n]=fn(n); return a; };
  F.pG=arr(n=>gD?gC[n]/(5*gD):0);
  const cat=catOf(cur.type);
  F.pCshr100=arr(n=>((cC[cat]?cC[cat][n]:0)+500*F.pG[n])/(5*((cD[cat]||0)+100||1)));
  F.pNonG=arr(n=>nonGD?nonG[n]/(5*nonGD):0);
  F.pGdec2000=arr(n=>gDec2000.sum?gDec2000.w[n]/gDec2000.sum:0);
  F.poolAll=arr(n=>poolAllTot?poolAll[n]/poolAllTot:0);
  F.pool24=arr(n=>pool24Tot?pool24[n]/pool24Tot:0);
  F.dec=arr(n=>digDec.sum?digDec.w[n]/digDec.sum:0);
  return F;
}
function digEns(wAll,w24,wDec){ return (F,out)=>{ for(let n=1;n<=NUM;n++) out[n]=wAll*F.poolAll[n]+w24*F.pool24[n]+wDec*F.dec[n]; }; }
function nonVar(kind){ return (F,out)=>{ for(let n=1;n<=NUM;n++){ out[n]= kind==="G"?F.pG[n] : kind==="Cshr"?F.pCshr100[n] : kind==="G80C20"?0.8*F.pG[n]+0.2*F.pCshr100[n] : kind==="Gdec"?F.pGdec2000[n] : kind==="G50dec50"?0.5*F.pG[n]+0.5*F.pGdec2000[n] : kind==="NonG"?F.pNonG[n] : kind==="G70Non30"?0.7*F.pG[n]+0.3*F.pNonG[n] : F.pG[n]; } }; }
function both(digFn,nonFn){ return (F,isDig,out)=>{ (isDig?digFn:nonFn)(F,out); }; }
const G=nonVar("G");
// Ensembles Digital (Non=G)
M("D PoolAll", both(digEns(1,0,0),G));
M("D Pool24", both(digEns(0,1,0),G));
M("D Dec1000", both(digEns(0,0,1),G));
M("D .5All+.5_24", both(digEns(.5,.5,0),G));
M("D .5All+.5Dec", both(digEns(.5,0,.5),G));
M("D .33All+.33_24+.33Dec", both(digEns(1/3,1/3,1/3),G));
M("D .5_24+.5Dec", both(digEns(0,.5,.5),G));
M("D .4All+.6Dec", both(digEns(.4,0,.6),G));
// Variantes Non (Digital=.33x3)
const ENS=digEns(1/3,1/3,1/3);
M("ENS33 + Non:G", both(ENS,G));
M("ENS33 + Non:ShrinkC100", both(ENS,nonVar("Cshr")));
M("ENS33 + Non:.8G+.2Cshr", both(ENS,nonVar("G80C20")));
M("ENS33 + Non:Gdec2000", both(ENS,nonVar("Gdec")));
M("ENS33 + Non:.5G+.5Gdec2000", both(ENS,nonVar("G50dec50")));
M("ENS33 + Non:pNonG", both(ENS,nonVar("NonG")));
M("ENS33 + Non:.7G+.3NonG", both(ENS,nonVar("G70Non30")));

function top5set(scores){ const best=[]; for(let n=1;n<=NUM;n++){ const s=scores[n]; if(best.length<5)best.push([s,n]); else { let mi=0; for(let j=1;j<5;j++) if(best[j][0]<best[mi][0])mi=j; if(s>best[mi][0])best[mi]=[s,n]; } } return new Set(best.map(b=>b[1])); }
const scores=Array(NUM+1).fill(0); const WARM=500;
for(let i=0;i<N;i++){
  const cur=chrono[i], isDig=DIGI.has(cur.type), cat=catOf(cur.type);
  if(i>=WARM){
    const F=features(cur);
    const fold=["A","B","C"][foldOf(i)], grp=isDig?"Dig":"Non", h=halfOf(cur);
    const buckets=[fold+"-"+grp, fold+"-ALL"];
    if(h>="2025-H1") buckets.push(h+"-"+grp, h+"-ALL");
    for(const m of models){ m.fn(F,isDig,scores); const top=top5set(scores); for(const n of cur.gagnants){ const hit=top.has(n); for(const b of buckets) addHit(m,b,hit); } }
  }
  for(const n of cur.gagnants){ gC[n]++; cC[cat][n]++; if(!isDig)nonG[n]++; }
  gD++; cD[cat]++; if(!isDig)nonGD++;
  { const s=gDec2000; for(let n=1;n<=NUM;n++)s.w[n]*=s.f; s.sum*=s.f; for(const n of cur.gagnants)s.w[n]++; s.sum+=5; }
  if(isDig){
    for(const n of cur.gagnants){ poolAll[n]++; poolAllTot++; if(+cur.date.slice(6)>=2024){pool24[n]++;pool24Tot++;} }
    if(Array.isArray(cur.machine)) for(const n of cur.machine){ poolAll[n]++; poolAllTot++; if(+cur.date.slice(6)>=2024){pool24[n]++;pool24Tot++;} }
    const s=digDec; for(let n=1;n<=NUM;n++)s.w[n]*=s.f; s.sum*=s.f;
    for(const n of cur.gagnants)s.w[n]++; if(Array.isArray(cur.machine)) for(const n of cur.machine)s.w[n]++;
    s.sum+=cur.gagnants.length+(Array.isArray(cur.machine)?cur.machine.length:0);
  }
}
const fmt=r=>(r*100).toFixed(2)+"% x"+(r/BASE).toFixed(2);
function get(m,b){ const a=m.acc[b]; return a&&a.t?a.h/a.t:null; }
const cols=["B-ALL","C-Dig","C-Non","C-ALL","2025-H2-ALL","2026-H1-ALL","2026-H2-ALL","2026-H1-Non","2026-H2-Non","2025-H2-Non"];
console.log("modele".padEnd(34), cols.map(c=>c.padEnd(15)).join(""));
for(const m of models) console.log(m.name.padEnd(34), cols.map(c=>{const r=get(m,c); return (r===null?"-":fmt(r)).padEnd(15);}).join(""));
