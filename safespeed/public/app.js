const $=s=>document.querySelector(s);
const R=6371000,rad=x=>x*Math.PI/180,SIM=4,ARC=329.9;
const hav=(a,b,c,e)=>{const dl=rad(c-a),dn=rad(e-b),h=Math.sin(dl/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(h))};
const brg=(a,b,c,e)=>{const y=Math.sin(rad(e-b))*Math.cos(rad(c)),x=Math.cos(rad(a))*Math.sin(rad(c))-Math.sin(rad(a))*Math.cos(rad(c))*Math.cos(rad(e-b));return(Math.atan2(y,x)*180/Math.PI+360)%360};

/* ---- settings & api ---- */
const cfg={voice:true,vib:true,night:"auto",key:"",...JSON.parse(localStorage.getItem("ss-cfg")||"{}")};
const save=()=>localStorage.setItem("ss-cfg",JSON.stringify(cfg));
const dev=localStorage.getItem("ss-dev")||(()=>{const d=(crypto.randomUUID?.()||Math.random().toString(36).slice(2)+Date.now());localStorage.setItem("ss-dev",d);return d})();
const api=async(p,o={})=>{const r=await fetch("/api"+p,{...o,headers:{"x-device":dev,"x-admin-key":cfg.key,...(o.headers||{})}});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||r.status);return j};

/* ---- state ---- */
const S={Z:[],roads:[],cur:null,hd:null,v:0,mode:null,wid:null,loaded:null,sim:null,simD:0,warnT:0,zkey:"",trip:null,wake:null,crashN:0};
const isNight=()=>cfg.night==="auto"?(h=>h>=19||h<6)(new Date().getHours()):cfg.night==="night";
const eff=(z,n)=>n&&z.lim>30?z.lim-10:z.lim,base=n=>n?70:80;
const note=t=>$("#st").textContent=t;
const ICON={ok:"✓",info:"🛡",caution:"!",danger:"⛔"};

function speak(t){if(!cfg.voice)return;try{speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(t);u.lang="en-IN";speechSynthesis.speak(u)}catch{}}
function setAlert(c,h,p){const a=$("#alert");a.className="alert "+c;$("#ai").textContent=ICON[c];$("#at").textContent=h;$("#ap").textContent=p}
function chip(t,live){const c=$("#chip");c.textContent=t;c.classList.toggle("live",!!live)}

/* ---- zones from backend ---- */
async function loadArea(la,lo){
 note("Loading schools, junctions and roads…");
 try{const j=await api(`/zones?lat=${la}&lon=${lo}`);S.Z=j.zones;S.roads=j.roads;S.loaded={lat:la,lon:lo};S.crashN=j.crashCount;
  const c=t=>S.Z.filter(z=>z.type===t).length;
  note(`${S.Z.length} risk zones nearby: ${c("school")} schools, ${c("junction")} junctions, ${j.crashCount} crash records.${j.crashCount?"":" Add crash data in Settings."}`);return true}
 catch(e){note("Could not load map data: "+e.message+". Check your connection and try again.");return false}}

/* ---- demo drive along the longest nearby road ---- */
function buildSim(){
 let best=null,bl=0;
 for(const r of S.roads){let l=0;for(let i=1;i<r.pts.length;i++)l+=hav(...r.pts[i-1],...r.pts[i]);if(l>bl){bl=l;best=r}}
 if(!best||bl<400)return false;
 const cum=[0];for(let i=1;i<best.pts.length;i++)cum.push(cum[i-1]+hav(...best.pts[i-1],...best.pts[i]));
 S.sim={p:best.pts,cum,len:bl};S.simD=0;
 if(!S.crashN)for(const f of[.35,.7]){const q=at(bl*f);S.Z.push({n:"Accident black spot",icon:"⚠",lim:60,risk:80,r:150,lat:q.lat,lon:q.lon,label:"Accident black spot (sample)",type:"spot",msg:"Sample crash cluster: 7 crashes, 3 deaths in 3 years."})}
 return true}
function at(d){const{p,cum}=S.sim;let i=1;while(i<cum.length-1&&cum[i]<d)i++;const f=(d-cum[i-1])/Math.max(1,cum[i]-cum[i-1]);
 return{lat:p[i-1][0]+(p[i][0]-p[i-1][0])*f,lon:p[i-1][1]+(p[i][1]-p[i-1][1])*f,h:brg(...p[i-1],...p[i])}}

/* ---- nearest relevant zone (inside, or ahead within 500 m) ---- */
function rel(){let best=null,bd=1e9,inside=false;if(!S.cur)return{z:null};
 for(const z of S.Z){const dd=hav(S.cur.lat,S.cur.lon,z.lat,z.lon);
  if(dd<=z.r){if(dd<bd||!inside){best=z;bd=dd;inside=true}continue}
  if(dd>500||inside)continue;
  if(S.hd!==null){let df=Math.abs(brg(S.cur.lat,S.cur.lon,z.lat,z.lon)-S.hd);if(df>180)df=360-df;if(df>100)continue}
  if(dd<bd){best=z;bd=dd}}
 return{z:best,inside,gap:best&&!inside?Math.round(bd-best.r):0}}

/* ---- main loop (4x per second) ---- */
function tick(){
 const n=isNight();document.documentElement.classList.toggle("day",!n);$("#clock").textContent=n?"Night":"Day";
 if(!S.cur||!S.trip)return;
 const g=rel(),z=g.z,tl=z?eff(z,n):base(n),lim=g.inside?tl:base(n),T=S.trip;
 if(S.mode==="sim"){
  const tgt=z&&S.warnT>1?tl-2:88;S.v+=Math.sign(tgt-S.v)*Math.min(Math.abs(tgt-S.v),tgt>S.v?5:9);
  S.simD+=S.v/3.6*.25*SIM;T.dist=S.simD;
  if(S.simD>=S.sim.len){finish();return}
  const q=at(S.simD);S.cur={lat:q.lat,lon:q.lon};S.hd=q.h}
 const v=S.v;T.max=Math.max(T.max,v);T.sum+=v;T.n++;
 let lv="ok",title="Speed is fine",txt="Road ahead is clear. Keep to the limit.";
 if(z){lv=v>tl+15?"danger":v>tl+2?"caution":"info";
  title=lv==="danger"?"Slow down now":lv==="caution"?"Reduce speed":"Good, keep it slow";
  txt=`${g.inside?"You are in":"In "+g.gap+" m:"} ${z.label||z.n}. Limit ${tl} km/h. ${z.msg}`;
  if(lv!=="info")S.warnT+=.25;T.tot+=.25;if(v>tl+2)T.over+=.25}else S.warnT=0;
 const key=(z?z.label:"")+lv;
 if(key!==S.zkey){S.zkey=key;setAlert(lv,title,txt);
  if(lv==="danger"||lv==="caution"){T.warns++;speak(`${title}. ${z.n} ${g.inside?"here":"ahead"}. Limit ${tl}.`);if(cfg.vib)navigator.vibrate?.(lv==="danger"?[250,100,250]:[150])}}
 else if(z)$("#ap").textContent=txt;
 let risk=z?z.risk:20;risk*=Math.max(1,v/lim)**1.5;if(n)risk+=10;risk=Math.min(100,Math.round(risk));
 const col=risk>70?"var(--bad)":risk>45?"var(--warn)":"var(--ok)";
 $("#rb").style.width=risk+"%";$("#rb").style.background=col;$("#rt").textContent=risk;
 $("#v").textContent=Math.round(v);$("#lim").textContent=lim;$("#wn").textContent=T.warns;$("#dist").textContent=(T.dist/1000).toFixed(1);
 $("#arc").setAttribute("stroke-dasharray",`${Math.min(v/140,1)*ARC} 440`);
 $("#arc").style.stroke=v>lim+15?"var(--bad)":v>lim+2?"var(--warn)":"var(--ok)";
 $("#nz").textContent=z?`${z.icon} ${z.label||z.n} · ${g.inside?"you are here":g.gap+" m ahead"}`:"No zone ahead";
 draw()}
setInterval(tick,250);

function draw(){
 const s=.22,c=Math.cos(rad(S.cur.lat)),rot=S.hd??0,cx=170,cy=150;
 const P=(la,lo)=>[cx+(lo-S.cur.lon)*c*111320*s,cy-(la-S.cur.lat)*110540*s];
 let h=`<g transform="rotate(${-rot} ${cx} ${cy})">`;
 for(const r of S.roads)h+=`<polyline fill="none" stroke="#3a516b" stroke-width="5" stroke-linejoin="round" points="${r.pts.map(p=>P(...p).map(x=>x.toFixed(0)).join(",")).join(" ")}"/>`;
 for(const z of S.Z){const[x,y]=P(z.lat,z.lon);if(Math.hypot(x-cx,y-cy)>330)continue;
  h+=`<circle cx="${x}" cy="${y}" r="${Math.max(6,z.r*s)}" fill="#ef4444" opacity=".25"/><text x="${x}" y="${y+5}" font-size="13" text-anchor="middle" transform="rotate(${rot} ${x} ${y})">${z.icon}</text>`}
 h+=`</g><path d="M170 136 L181 162 L170 156 L159 162Z" fill="#ffb81c" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>`;
 $("#map").innerHTML=h}

/* ---- start / stop ---- */
function running(on){$("#gps").hidden=on;$("#sim").hidden=on;$("#stop").hidden=!on;
 chip(on?(S.mode==="sim"?"Demo drive":"Driving · GPS"):"Not driving",on)}
const newTrip=()=>({t0:Date.now(),dist:0,max:0,sum:0,n:0,warns:0,over:0,tot:0});
function reset(){S.v=0;S.warnT=0;S.zkey="";S.Z=S.Z.filter(z=>!/sample/.test(z.label||""));S.trip=newTrip()}
async function wakeOn(){try{S.wake=await navigator.wakeLock?.request("screen")}catch{}}
function stopWatch(){if(S.wid!==null){navigator.geolocation.clearWatch(S.wid);S.wid=null}S.wake?.release?.();S.wake=null}
const getPos=()=>new Promise(r=>{if(!navigator.geolocation)return r(null);navigator.geolocation.getCurrentPosition(p=>r(p.coords),()=>r(null),{enableHighAccuracy:true,timeout:8000})});

$("#gps").onclick=()=>{
 if(!navigator.geolocation){note("This browser has no location access. Use Chrome or Safari over HTTPS.");return}
 stopWatch();S.mode="gps";S.cur=null;reset();running(true);wakeOn();
 setAlert("info","Waiting for GPS","Allow location access, then start moving.");
 S.wid=navigator.geolocation.watchPosition(async p=>{const c=p.coords,prev=S.cur;
  if(c.speed!=null)S.v=c.speed*3.6;else if(prev)S.v=hav(prev.lat,prev.lon,c.latitude,c.longitude)/Math.max(1,(p.timestamp-prev.t)/1000)*3.6;
  if(prev){const d=hav(prev.lat,prev.lon,c.latitude,c.longitude);if(d>3&&d<500)S.trip.dist+=d;
   if(S.v>5&&d>3)S.hd=c.heading!=null&&!isNaN(c.heading)?c.heading:brg(prev.lat,prev.lon,c.latitude,c.longitude)}
  S.cur={lat:c.latitude,lon:c.longitude,t:p.timestamp};
  if(!S.loaded||hav(S.loaded.lat,S.loaded.lon,S.cur.lat,S.cur.lon)>1500){S.loaded={...S.cur};await loadArea(S.cur.lat,S.cur.lon)}
 },e=>setAlert("caution","GPS problem",e.code===1?"Location permission denied. Allow it in browser settings.":"No GPS fix yet. Move to open sky."),
 {enableHighAccuracy:true,maximumAge:0,timeout:20000})};

$("#sim").onclick=async()=>{
 stopWatch();S.mode=null;S.cur=null;reset();setAlert("info","Finding your location","Using your location, or Chennai centre if unavailable.");
 const p=await getPos(),la=p?p.latitude:13.0827,lo=p?p.longitude:80.2707;
 if(!await loadArea(la,lo)){setAlert("caution","No map data","Check the server and your connection, then try again.");return}
 if(!buildSim()){note("No main road found here. Try another location.");return}
 const q=at(0);S.cur={lat:q.lat,lon:q.lon};S.hd=q.h;S.mode="sim";running(true);speak("SafeSpeed started.")};

$("#stop").onclick=()=>finish();

function finish(){
 const T=S.trip,demo=S.mode==="sim";stopWatch();S.mode=null;S.cur=null;S.trip=null;running(false);
 if(!T)return;
 const avg=T.n?T.sum/T.n:0,ratio=T.tot?T.over/T.tot:0,score=Math.max(0,Math.min(100,Math.round(100-ratio*120-T.warns*2)));
 $("#sc").textContent=score;$("#sd").textContent=(T.dist/1000).toFixed(1);$("#sm").textContent=Math.round(T.max);$("#sa").textContent=Math.round(avg);$("#sw").textContent=T.warns;
 $("#sn").textContent=demo?"Demo drives are saved with a demo tag.":score>=85?"Smooth driving near risk zones.":"Try easing off earlier when a zone appears ahead.";
 $("#sum").showModal();
 setAlert("ok","Ready when you are","Start a drive to get live warnings near schools, junctions and crash spots.");
 if(T.dist>200)api("/trips",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({dist:T.dist,dur:(Date.now()-T.t0)/1000,max:T.max,avg,warns:T.warns,score,demo})}).catch(()=>{})}
$("#ok").onclick=()=>$("#sum").close();

/* ---- tabs, trips, settings ---- */
document.querySelectorAll("nav button").forEach(b=>b.onclick=()=>{
 document.querySelectorAll("nav button,.view").forEach(e=>e.classList.remove("on"));
 b.classList.add("on");$("#v-"+b.dataset.v).classList.add("on");if(b.dataset.v==="trips")renderTrips()});
async function renderTrips(){const el=$("#tl");el.innerHTML='<p class="empty">Loading…</p>';
 try{const t=await api("/trips");
  el.innerHTML=t.length?t.map(x=>{const c=x.score>=85?"var(--ok)":x.score>=60?"var(--warn)":"var(--bad)";
   return`<div class="trip"><div><b>${(x.dist/1000).toFixed(1)} km${x.demo?" · demo":""}</b><small>${new Date(x.at).toLocaleString()} · top ${Math.round(x.max)} km/h · ${x.warns} warnings</small></div><span class="s" style="background:${c};color:#14202b">${x.score}</span></div>`}).join(""):'<p class="empty">No trips yet. Finish a drive and it shows up here.</p>'}
 catch{el.innerHTML='<p class="empty">Could not load trips. Check the server connection.</p>'}}
$("#s-voice").checked=cfg.voice;$("#s-vib").checked=cfg.vib;$("#s-night").value=cfg.night;$("#s-key").value=cfg.key;
$("#s-voice").onchange=e=>{cfg.voice=e.target.checked;save()};
$("#s-vib").onchange=e=>{cfg.vib=e.target.checked;save()};
$("#s-night").onchange=e=>{cfg.night=e.target.value;save()};
$("#s-key").onchange=e=>{cfg.key=e.target.value.trim();save()};
$("#clr").onclick=async()=>{if(confirm("Delete all your saved trips?")){await api("/trips",{method:"DELETE"}).catch(()=>{});renderTrips()}};
$("#csv").onchange=async e=>{const f=e.target.files[0];if(!f)return;
 try{const j=await api("/crashes",{method:"POST",headers:{"Content-Type":"text/csv"},body:await f.text()});note(`${j.saved} crash records saved. They appear on your next drive.`);S.loaded=null}
 catch(x){note("Crash data not saved: "+x.message)}e.target.value=""};
if("serviceWorker"in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});
