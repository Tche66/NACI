// ═══════════════════════════════════════════════════════════
//  EXPERIMENTATION 7 — Harnais propre, denominateur unique
//  Chrono = draws.reverse() (plus ancien d'abord). Prediction AVANT update.
//  Tous les modeles predisent sur les memes tirages (scores apres warmup).
//  Folds: A=tiers ancien, B=milieu, C=tiers recent.
// ═══════════════════════════════════════════════════════════
const db = require("./db").loadDB();
const NUM = 90, BASE = 5 / NUM;
const chrono = db.draws.slice().reverse();
const N = chrono.length;
const FOLDS = [[0, Math.floor(N/3)], [Math.floor(N/3), Math.floor(2*N/3)], [Math.floor(2*N/3), N]];
function foldOf(i){ return i < FOLDS[0][1] ? 0 : (i < FOLDS[1][1] ? 1 : 2); }
function jourDe(d){ const p=d.date.match(/(\d{2})\/(\d{2})\/(\d{4})/); return new Date(+p[3],+p[2]-1,+p[1]).getDay(); }

const DRAW_CATEGORIES = {
  digital: ["Digital Reveil 7h","Digital Reveil 8h","Digital 21h","Digital 22h","Digital 23h","Digital 7h"],
  matin: ["Reveil","La Matinale","Premiere Heure","Kado","Cash","Soutra","Benediction"],
  midi: ["Etoile","Emergence","Fortune","Privilege","Solution","Diamant","Prestige"],
  aprem: ["Akwaba","Sika","Baraka","Monni","Wari","Moaye","Awale"],
  soir: ["Monday Special","Lucky Tuesday","Midweek","Fortune Thursday","Friday Bonanza","National","Espoir"],
  afterwork: ["Afterwork"],
  weekend: ["Special Weekend 1h","Special Weekend 3h"],
};
function catOf(t){ for(const [c,ts] of Object.entries(DRAW_CATEGORIES)) if(ts.includes(t)) return c; return "global"; }

// ---------- Etat ----------
const types = [...new Set(chrono.map(d=>d.type))];
const mk = () => Array(NUM+1).fill(0);
const gC = mk(); let gD = 0;                       // global gagnants
const gMC = mk(); let gMD = 0;                     // global machine
const tC = {}, tD = {}, tMC = {}, tMD = {};        // par type
const cC = {}, cD = {};                            // par categorie
const wC = Array.from({length:7}, mk), wD = Array(7).fill(0); // global par jour de semaine
const twC = new Map(), twD = new Map();            // type x weekday
const termG = Array(10).fill(0), dizG = Array(9).fill(0);
const lastSeenG = Array(NUM+1).fill(-1);
const lastSeenTStep = {};                          // type -> array last typeStep
for(const t of types){ tC[t]=mk(); tD[t]=0; tMC[t]=mk(); tMD[t]=0; cC[catOf(t)]=cC[catOf(t)]||mk(); cD[catOf(t)]=cD[catOf(t)]||0; lastSeenTStep[t]=Array(NUM+1).fill(-1); }
const GDEC_HL=[200,500,1000,2000,4000,8000];
const gDec=GDEC_HL.map(h=>({h,f:Math.pow(0.5,1/h),w:Array(NUM+1).fill(0),sum:0}));
const TDEC_HL=[30,100,300,1000];
const tDec={}; for(const t of types) tDec[t]=TDEC_HL.map(h=>({h,f:Math.pow(0.5,1/h),w:Array(NUM+1).fill(0),sum:0}));
let prevGlobal=null; const prevType={};

// ---------- Features ----------
function buildFeatures(cur){
  const t=cur.type, cat=catOf(t), wd=jourDe(cur);
  const F={type:t,cat,wd,typeDraws:tD[t],catDraws:cD[cat]||0,gDraws:gD,tMachDraws:tMD[t],gMachDraws:gMD};
  const arr=(fn)=>{const a=Array(NUM+1).fill(0); for(let n=1;n<=NUM;n++) a[n]=fn(n); return a;};
  F.pG   = arr(n=> gD? gC[n]/(5*gD):0);
  F.pT   = arr(n=> tD[t]? tC[t][n]/(5*tD[t]):0);
  F.pC   = arr(n=> cD[cat]? cC[cat][n]/(5*cD[cat]):0);
  F.pMG  = arr(n=> gMD? gMC[n]/(5*gMD):0);
  F.pMT  = arr(n=> tMD[t]? tMC[t][n]/(5*tMD[t]):0);
  F.pW   = arr(n=> wD[wd]? wC[wd][n]/(5*wD[wd]):0);
  F.pTerm= arr(n=> gD? termG[n%10]/(5*gD):0);
  F.pDiz = arr(n=> gD? dizG[Math.floor((n-1)/10)]/(5*gD):0);
  F.gDec = gDec.map(s=> arr(n=> s.sum? s.w[n]/(5*s.sum):0));
  F.tDec = tDec[t].map(s=> arr(n=> s.sum? s.w[n]/(5*s.sum):0));
  F.prevG= mk(); if(prevGlobal) for(const n of prevGlobal) F.prevG[n]=1;
  F.prevT= mk(); if(prevType[t]) for(const n of prevType[t]) F.prevT[n]=1;
  F.gapG = arr(n=> lastSeenG[n]<0? 9999 : 0); // rempli ci-dessous (depend de idx courant, passe en ctx)
  F.gapT = arr(n=> lastSeenTStep[t][n]<0? 9999 : (tD[t]-lastSeenTStep[t][n]));
  F.tCount=tC[t]; F.cCount=cC[cat]; F.twKey=t+"|"+wd; F.twTotal=twD.get(F.twKey)||0; F.twCount=twC.get(F.twKey)||null;
  // pT shrunk helpers pretes
  F.pS = (k)=> arr(n=> (tC[t][n] + 5*k*F.pG[n])/(5*(tD[t]+k||1))); // prob shrinkee type->global, k pseudo-tirages
  F.pCshr = (k)=> arr(n=> (cC[cat][n] + 5*k*F.pG[n])/(5*((cD[cat]||0)+k||1)));
  return F;
}

// ---------- Modeles ----------
const models=[];
function M(name, fn){ models.push({name, fn, hits:[0,0,0], total:[0,0,0]}); }
const lin = (...pairs)=> (F,out)=>{ out.fill(0); for(const [feat,w] of pairs){ const a=F[feat]; for(let n=1;n<=NUM;n++) out[n]+=w*a[n]; } };
// decay index helpers
function gdec(i){ return (F,out)=>{ out.fill(0); const a=F.gDec[i]; for(let n=1;n<=NUM;n++) out[n]=a[n]; }; }
function tdec(i){ return (F,out)=>{ out.fill(0); const a=F.tDec[i]; for(let n=1;n<=NUM;n++) out[n]=a[n]; }; }
function shrink(k){ return (F,out)=>{ const p=F.pS(k); for(let n=1;n<=NUM;n++) out[n]=p[n]; }; }
function shrinkCat(k){ return (F,out)=>{ const p=F.pCshr(k); for(let n=1;n<=NUM;n++) out[n]=p[n]; }; }
function hier(k1,k2){ return (F,out)=>{ const pc=F.pCshr(k2); for(let n=1;n<=NUM;n++) out[n]=(F.tCount[n]+5*k1*pc[n])/(5*(F.typeDraws+k1||1)); }; }
function blendProb(baseFn, feat, w){ return (F,out)=>{ baseFn(F,out); const a=Array.isArray(F[feat])?F[feat]:feat(F); for(let n=1;n<=NUM;n++) out[n]+=w*a[n]; }; }

M("G seul", lin(["pG",1]));
M("T seul", lin(["pT",1]));
M("Categorie seule", lin(["pC",1]));
M("MachineG seule", lin(["pMG",1]));
M("MachineT seule", lin(["pMT",1]));
M("JourG seul", lin(["pW",1]));
M("Terminaison seule", lin(["pTerm",1]));
M("Dizaine seule", lin(["pDiz",1]));
M("OverdueG (gap max)", (F,out)=>{ for(let n=1;n<=NUM;n++) out[n]=F.gapG[n]; });
M("OverdueT", (F,out)=>{ for(let n=1;n<=NUM;n++) out[n]=F.gapT[n]; });
for(const k of [5,20,50,100,300,1000,3000]) M("Shrink T->G k="+k, shrink(k));
for(const k of [20,100,300,1000]) M("Shrink C->G k="+k, shrinkCat(k));
for(const [k1,k2] of [[30,300],[100,300],[100,1000],[300,1000],[30,1000],[100,100]]) M("Hier T->C->G "+k1+"/"+k2, hier(k1,k2));
GDEC_HL.forEach((h,i)=> M("Gdecay HL"+h, gdec(i)));
TDEC_HL.forEach((h,i)=> M("Tdecay HL"+h, tdec(i)));
M("G+Gdec2000 .5/.5", (F,out)=>{ for(let n=1;n<=NUM;n++) out[n]=0.5*F.pG[n]+0.5*F.gDec[3][n]; });
M("G+Gdec1000 .5/.5", (F,out)=>{ for(let n=1;n<=NUM;n++) out[n]=0.5*F.pG[n]+0.5*F.gDec[2][n]; });
M("Shrink100 + Gdec2000prior", (F,out)=>{ for(let n=1;n<=NUM;n++) out[n]=(F.tCount[n]+500*F.gDec[3][n])/(5*(F.typeDraws+100||1)); });
// Machine blends sur base shrink100
for(const w of [0.1,0.3,1.0]) M("Shrink100 + "+w+"*pMG", blendProb(shrink(100),"pMG",w));
for(const w of [0.1,0.3,1.0]) M("Shrink100 + "+w+"*pMT", blendProb(shrink(100),"pMT",w));
// Jour blends
for(const w of [0.1,0.3]) M("Shrink100 + "+w+"*pJourG", blendProb(shrink(100),"pW",w));
// Terminaison / dizaine blends
for(const w of [0.05,0.15]) M("Shrink100 + "+w+"*pTerm", blendProb(shrink(100),"pTerm",w));
for(const w of [0.05,0.15]) M("Shrink100 + "+w+"*pDiz", blendProb(shrink(100),"pDiz",w));
// Repetition precedent
for(const w of [0.005,0.02]) M("Shrink100 + "+w+"*prevG", blendProb(shrink(100),"prevG",w));
for(const w of [0.005,0.02]) M("Shrink100 + "+w+"*prevT", blendProb(shrink(100),"prevT",w));
// Anti-repetition precedent
M("Shrink100 -0.02*prevT", blendProb(shrink(100),"prevT",-0.02));
M("Shrink100 -0.02*prevG", blendProb(shrink(100),"prevG",-0.02));
// Type x weekday (shrinke vers pT)
M("Shrink100 +0.3*pJourType", (F,out)=>{ shrink(100)(F,out); if(F.twCount&&F.twTotal>0){ for(let n=1;n<=NUM;n++){ const ptw=(F.twCount[n]+5*50*F.pT[n])/(5*(F.twTotal+50)); out[n]+=0.3*ptw; } } });

function top5(scores){
  // insertion top5, ties: scan ascendant, remplacement seulement si strictement >
  const best=[]; // [score,num]
  for(let n=1;n<=NUM;n++){
    const s=scores[n];
    if(best.length<5){ best.push([s,n]); }
    else {
      let mi=0; for(let j=1;j<5;j++) if(best[j][0]<best[mi][0]) mi=j;
      if(s>best[mi][0]) best[mi]=[s,n];
    }
  }
  const set=new Set(best.map(b=>b[1])); return set;
}
const scores=Array(NUM+1).fill(0);
const WARM=500;

for(let i=0;i<N;i++){
  const cur=chrono[i], t=cur.type, cat=catOf(t), wd=jourDe(cur);
  if(i>=WARM){
    const F=buildFeatures(cur);
    for(let n=1;n<=NUM;n++) F.gapG[n]= lastSeenG[n]<0? i : (i-lastSeenG[n]);
    const f=foldOf(i);
    for(const m of models){
      m.fn(F,scores);
      const top=top5(scores);
      for(const n of cur.gagnants){ m.total[f]++; if(top.has(n)) m.hits[f]++; }
    }
  }
  // ---- UPDATE (apres prediction) ----
  for(const n of cur.gagnants){
    gC[n]++; tC[t][n]++; cC[cat][n]++; wC[wd][n]++;
    termG[n%10]++; dizG[Math.floor((n-1)/10)]++;
    lastSeenG[n]=i; lastSeenTStep[t][n]=tD[t];
  }
  gD++; tD[t]++; cD[cat]++;
  { const k=t+"|"+wd; if(!twC.has(k)){twC.set(k,mk());twD.set(k,0);} const a=twC.get(k); for(const n of cur.gagnants) a[n]++; twD.set(k,twD.get(k)+1); }
  if(Array.isArray(cur.machine)&&cur.machine.length){ for(const n of cur.machine){ gMC[n]++; tMC[t][n]++; } gMD++; tMD[t]++; }
  for(const s of gDec){ for(let n=1;n<=NUM;n++) s.w[n]*=s.f; s.sum*=s.f; for(const n of cur.gagnants) s.w[n]++; s.sum++; }
  for(const s of tDec[t]){ for(let n=1;n<=NUM;n++) s.w[n]*=s.f; s.sum*=s.f; for(const n of cur.gagnants) s.w[n]++; s.sum++; }
  prevGlobal=cur.gagnants; prevType[t]=cur.gagnants;
}

// ---------- Rapport ----------
const fmt=(r)=> (r*100).toFixed(2)+"% x"+(r/BASE).toFixed(3);
console.log("Base hasard:", fmt(BASE), " Warmup:", WARM);
const foldName=["A (ancien)","B (milieu)","C (recent)"];
FOLDS.forEach((fd,fi)=> console.log(foldName[fi]+":", chrono[fd[0]].date, "->", chrono[fd[1]-1].date, " tirages scored:", models[0].total[fi]/5));
const rows=models.map(m=>{
  const r=m.hits.map((h,f)=> m.total[f]? h/m.total[f]:0);
  const bcHits=m.hits[1]+m.hits[2], bcTot=m.total[1]+m.total[2];
  return {name:m.name, A:r[0], B:r[1], C:r[2], BC: bcHits/bcTot, hits:m.hits, total:m.total};
});
function table(titre, key, n=22){
  console.log("\n=== TOP par "+titre+" ===");
  console.log("modele".padEnd(34), "A".padEnd(17), "B".padEnd(17), "C".padEnd(17), "B+C");
  [...rows].sort((a,b)=>b[key]-a[key]).slice(0,n).forEach(r=>
    console.log(r.name.padEnd(34), fmt(r.A).padEnd(17), fmt(r.B).padEnd(17), fmt(r.C).padEnd(17), fmt(r.BC)));
}
table("C (recent)","C");
table("B+C (out-of-sample si tuning=A)","BC");
table("A (ancien, tuning)","A");
// modeles cles en detail
console.log("\n=== DETAILS modeles cles ===");
for(const nm of ["G seul","T seul","Categorie seule","Shrink T->G k=100","Shrink C->G k=300","Hier T->C->G 100/300"]){
  const r=rows.find(x=>x.name===nm); if(r) console.log(nm.padEnd(26), "A "+fmt(r.A), " B "+fmt(r.B), " C "+fmt(r.C), " B+C "+fmt(r.BC));
}
