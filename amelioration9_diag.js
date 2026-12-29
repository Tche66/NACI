// Diag2: structure machine/gagnants, correlations inter-types Digital, persistance mensuelle
const db=require("./db").loadDB(); const NUM=90;
const chrono=db.draws.slice().reverse();
const DIGI=new Set(["Digital Reveil 7h","Digital Reveil 8h","Digital 21h","Digital 22h","Digital 23h","Digital 7h"]);
function corrVec(a,b){ const xs=[],ys=[]; for(let n=1;n<=NUM;n++){xs.push(a[n]||0);ys.push(b[n]||0);} const mx=xs.reduce((s,v)=>s+v,0)/90,my=ys.reduce((s,v)=>s+v,0)/90; let num=0,dx=0,dy=0; for(let i=0;i<90;i++){num+=(xs[i]-mx)*(ys[i]-my);dx+=(xs[i]-mx)**2;dy+=(ys[i]-my)**2;} return dx&&dy?num/Math.sqrt(dx*dy):0; }
function freqG(arr){ const f=Array(NUM+1).fill(0); for(const d of arr) for(const n of d.gagnants) f[n]++; return f; }
function freqM(arr){ const f=Array(NUM+1).fill(0); for(const d of arr) if(Array.isArray(d.machine)) for(const n of d.machine) f[n]++; return f; }
function freqP(arr){ const f=freqG(arr),m=freqM(arr); for(let n=1;n<=NUM;n++) f[n]+=m[n]; return f; }

// 1. Verification structure
let tot=0, overlapDraws=0, dupG=0, dupM=0, withM=0, distinct10=0;
for(const d of chrono){ if(!Array.isArray(d.machine)||!d.machine.length) continue; withM++; const g=new Set(d.gagnants), m=new Set(d.machine); if(g.size!==d.gagnants.length)dupG++; if(m.size!==d.machine.length)dupM++; const inter=[...g].filter(n=>m.has(n)).length; if(inter>0)overlapDraws++; if(new Set([...g,...m]).size===10)distinct10++; }
console.log("avec machine:",withM," tirages avec recoupement>0:",overlapDraws," dupG:",dupG," dupM:",dupM," 10 distincts:",distinct10);

// 2. Machine absente: par type (top manquants)
const miss={}; for(const d of chrono){ if(!(Array.isArray(d.machine)&&d.machine.length)) miss[d.type]=(miss[d.type]||0)+1; }
console.log("machine absente par type:", Object.entries(miss).sort((a,b)=>b[1]-a[1]).slice(0,12));

// 3. Correlations inter-sous-types Digital (2024-2026, gagnants) + avec machine pooled
const digTypes=[...DIGI];
const recentD=chrono.filter(d=>+d.date.slice(6)>=2024&&DIGI.has(d.type));
console.log("\nCorr freq gagnants entre types Digital (2024-2026):");
for(const a of digTypes){ const fa=freqG(recentD.filter(d=>d.type===a)); if(recentD.filter(d=>d.type===a).length<50) continue;
  const row=digTypes.map(b=>{ const nb=recentD.filter(d=>d.type===b).length; return nb<50?"  -  ": corrVec(fa,freqG(recentD.filter(d=>d.type===b))).toFixed(2); }).join(" ");
  console.log(a.padEnd(20), row, "machCorr:", corrVec(fa, freqM(recentD.filter(d=>d.type===a))).toFixed(2), " n=", recentD.filter(d=>d.type===a).length);
}
console.log("Corr pooledDigitalGagnants vs pooledDigitalMachine (2024-26):", corrVec(freqG(recentD),freqM(recentD)).toFixed(3));
const nonD=chrono.filter(d=>+d.date.slice(6)>=2024&&!DIGI.has(d.type));
console.log("Corr pooledNonDigitalGagnants vs pooledNonDigitalMachine (2024-26):", corrVec(freqG(nonD),freqM(nonD)).toFixed(3));

// 4. Persistance mensuelle Digital: vecteurs mensuels (gagnants seuls, et pooled G+M), corr lag 1..6
function monthly(arr, freqFn){
  const by={}; for(const d of arr){ const k=d.date.slice(6)+"-"+d.date.slice(3,5); (by[k]=by[k]||[]).push(d); }
  return Object.keys(by).sort().map(k=>({k, f:freqFn(by[k]), n:by[k].length}));
}
for(const [label,fn] of [["Digital gagnants",freqG],["Digital pooled G+M",freqP],["NonDigital gagnants",freqG]]){
  const arr = label.startsWith("Digital")? chrono.filter(d=>DIGI.has(d.type)) : chrono.filter(d=>!DIGI.has(d.type));
  const ms=monthly(arr,fn);
  console.log("\nPersistance mensuelle "+label+" ("+ms.length+" mois): corr lag k moyennée");
  for(let lag=1;lag<=6;lag++){ const cs=[]; for(let i=0;i+lag<ms.length;i++) cs.push(corrVec(ms[i].f,ms[i+lag].f)); const moy=cs.reduce((s,v)=>s+v,0)/cs.length; console.log(" lag"+lag+": "+moy.toFixed(3)+"  (mois pairs="+(cs.filter((_,i)=>i%2===0).reduce((s,v)=>s+v,0)/Math.max(1,cs.filter((_,i)=>i%2===0).length)).toFixed(2)+")"); }
  // matrice recente: derniers 18 mois, corr avec mois suivant seulement par annee
  for(const y of [2021,2022,2023,2024,2025,2026]){ const cs=[]; const idx=ms.map((m,i)=>m.k.startsWith(y+"-")?i:-1).filter(i=>i>=0); for(const i of idx) if(i+1<ms.length) cs.push(corrVec(ms[i].f,ms[i+1].f)); if(cs.length>=3) console.log("  lag1 en "+y+": "+(cs.reduce((s,v)=>s+v,0)/cs.length).toFixed(3)+" ("+cs.length+" paires)"); }
}

// 5. Fenetres glissantes Digital: corr(freq 6 mois passes, freq 6 mois suivants) par semestre glissant
console.log("\nDigital gagne: corr(passe 6m, futur 6m) glissant par trimestre:");
(function(){ const dig=chrono.filter(d=>DIGI.has(d.type)); const by={}; for(const d of dig){const k=d.date.slice(6)+"-"+d.date.slice(3,5);(by[k]=by[k]||[]).push(d);} const ks=Object.keys(by).sort();
  function wf(startIdx,len){ const a=[]; for(let i=startIdx;i<startIdx+len&&i<ks.length;i++) a.push(...by[ks[i]]); return freqG(a); }
  for(let s=0;s+12<=ks.length;s+=3){ console.log(" passe "+ks[s]+".."+ks[s+5]+" vs futur "+ks[s+6]+".."+ks[s+11]+": "+corrVec(wf(s,6),wf(s+6,6)).toFixed(3)); }
})();
