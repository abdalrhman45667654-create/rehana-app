/* ريحانة — منطق التطبيق. المواقيت تُحسب فلكياً داخل الجهاز، والبيانات في localStorage فقط. */
"use strict";
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const store = {
  get(k, d){ try{ const v = localStorage.getItem("rehana:"+k); return v===null? d : JSON.parse(v);}catch(e){return d;} },
  set(k, v){ try{ localStorage.setItem("rehana:"+k, JSON.stringify(v)); }catch(e){} }
};

/* ---------- حساب مواقيت الصلاة فلكياً (طريقة الهيئة المصرية العامة للمساحة) ---------- */
const D2R = Math.PI/180, R2D = 180/Math.PI;
function julianDay(y,m,d){
  if(m<=2){ y-=1; m+=12; }
  const A = Math.floor(y/100), B = 2 - A + Math.floor(A/4);
  return Math.floor(365.25*(y+4716)) + Math.floor(30.6001*(m+1)) + d + B - 1524.5;
}
function sunPosition(jd){
  const d = jd - 2451545.0;
  const g = ((357.529 + 0.98560028*d) % 360 + 360) % 360;
  const q = ((280.459 + 0.98564736*d) % 360 + 360) % 360;
  const L = ((q + 1.915*Math.sin(g*D2R) + 0.020*Math.sin(2*g*D2R)) % 360 + 360) % 360;
  const e = 23.439 - 0.00000036*d;
  let RA = Math.atan2(Math.cos(e*D2R)*Math.sin(L*D2R), Math.cos(L*D2R)) * R2D / 15;
  RA = ((RA % 24) + 24) % 24;
  const decl = Math.asin(Math.sin(e*D2R)*Math.sin(L*D2R)) * R2D;
  let eqt = q/15 - RA;
  if(eqt > 12) eqt -= 24; if(eqt < -12) eqt += 24;
  return {decl, eqt};
}
function tzOffsetHours(date){
  /* إزاحة المنطقة الزمنية لمصر في هذا التاريخ (توقيت صيفي/شتوي) */
  try{
    const parts = new Intl.DateTimeFormat("en-US",{timeZone:"Africa/Cairo", timeZoneName:"longOffset"}).formatToParts(date);
    const tz = parts.find(p=>p.type==="timeZoneName").value; // GMT+02:00
    const m = tz.match(/GMT([+-])(\d{2}):(\d{2})/);
    if(m) return (m[1]==="-"?-1:1) * (+m[2] + (+m[3])/60);
  }catch(e){}
  return 2;
}
function prayerTimes(date, lat, lng){
  const tz = tzOffsetHours(date);
  const jd = julianDay(date.getFullYear(), date.getMonth()+1, date.getDate()) - lng/(15*24);
  let t = {fajr:5/24, sunrise:6/24, dhuhr:12/24, asr:13/24, maghrib:18/24, isha:18/24};
  let out = {};
  for(let i=0;i<3;i++){
    const noonDecl = sunPosition(jd + t.dhuhr);
    const noon = 12 + tz - lng/15 - noonDecl.eqt;
    const hourAngle = (angle, portion) => {
      const {decl} = sunPosition(jd + portion);
      const c = (-Math.sin(angle*D2R) - Math.sin(decl*D2R)*Math.sin(lat*D2R)) /
                (Math.cos(decl*D2R)*Math.cos(lat*D2R));
      return Math.acos(Math.max(-1, Math.min(1, c))) * R2D / 15;
    };
    out = {
      fajr:    noon - hourAngle(19.5, t.fajr),      /* الهيئة المصرية: الفجر 19.5° */
      sunrise: noon - hourAngle(0.833, t.sunrise),
      dhuhr:   noon,
      maghrib: noon + hourAngle(0.833, t.maghrib),
      isha:    noon + hourAngle(17.5, t.isha),      /* الهيئة المصرية: العشاء 17.5° */
    };
    /* العصر بمذهب الجمهور: ظل الشيء مثله */
    const {decl} = sunPosition(jd + t.asr);
    const asrAngle = Math.atan(1/(1 + Math.tan(Math.abs(lat-decl)*D2R))) * R2D;
    const c = (Math.sin(asrAngle*D2R) - Math.sin(decl*D2R)*Math.sin(lat*D2R)) /
              (Math.cos(decl*D2R)*Math.cos(lat*D2R));
    out.asr = noon + Math.acos(Math.max(-1, Math.min(1, c))) * R2D / 15;
    t = {}; for(const k in out) t[k] = out[k]/24;
  }
  const res = {};
  for(const k in out){
    const mins = Math.round(out[k]*60);
    const dt = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, mins, 0, 0);
    res[k] = dt;
  }
  return res;
}
const PRAYERS = [
  {id:"fajr", name:"الفجر"}, {id:"sunrise", name:"الشروق"}, {id:"dhuhr", name:"الظهر"},
  {id:"asr", name:"العصر"}, {id:"maghrib", name:"المغرب"}, {id:"isha", name:"العشاء"},
];
function fmtTime(dt){
  let h = dt.getHours(), m = dt.getMinutes();
  const suffix = h < 12 ? "ص" : "م";
  h = h % 12; if(h===0) h = 12;
  return h + ":" + String(m).padStart(2,"0") + " " + suffix;
}
function dateKey(d){
  return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
}
function hijriString(d){
  try{
    return new Intl.DateTimeFormat("ar-EG-u-ca-islamic-umalqura",{day:"numeric",month:"long",year:"numeric"}).format(d);
  }catch(e){ return ""; }
}
function gregString(d){
  return new Intl.DateTimeFormat("ar-EG",{weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(d);
}
function dailyContent(d){
  const start = new Date(d.getFullYear(),0,0);
  const doy = Math.floor((d - start)/86400000);
  return DAILY[doy % DAILY.length];
}

/* ---------- الحالة ---------- */
let city = CITIES.find(c=>c.id===store.get("city","mansoura")) || CITIES[0];
let today = new Date();
let times = prayerTimes(today, city.lat, city.lng);

/* ---------- التنقل ---------- */
function gotoPage(name){
  $$(".page").forEach(p=>p.classList.toggle("active", p.id==="page-"+name));
  $$(".bottom-nav button").forEach(b=>b.classList.toggle("active", b.dataset.page===name));
  window.scrollTo({top:0});
}
$$(".bottom-nav button").forEach(b=>b.addEventListener("click", ()=>gotoPage(b.dataset.page)));
$$("[data-goto]").forEach(b=>b.addEventListener("click", ()=>gotoPage(b.dataset.goto)));

/* ---------- الوضع الليلي ---------- */
function applyTheme(){
  const dark = store.get("dark", false);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
$("#themeBtn").addEventListener("click", ()=>{ store.set("dark", !store.get("dark",false)); applyTheme(); });
applyTheme();

/* ---------- المدينة والمواقيت ---------- */
const citySelect = $("#citySelect");
CITIES.forEach(c=>{
  const o = document.createElement("option"); o.value=c.id; o.textContent=c.name;
  if(c.id===city.id) o.selected = true;
  citySelect.appendChild(o);
});
citySelect.addEventListener("change", ()=>{
  city = CITIES.find(c=>c.id===citySelect.value) || CITIES[0];
  store.set("city", city.id);
  times = prayerTimes(today, city.lat, city.lng);
  renderHome(); renderRoznama(); renderQibla();
});
function nextPrayer(now){
  for(const p of PRAYERS){
    if(p.id==="sunrise") continue;
    if(times[p.id] > now) return {p, at:times[p.id], tomorrow:false};
  }
  const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate()+1);
  const tt = prayerTimes(tmr, city.lat, city.lng);
  return {p:PRAYERS[0], at:tt.fajr, tomorrow:true};
}
function renderHome(){
  $("#gregDate").textContent = gregString(today);
  $("#hijriDate").textContent = hijriString(today);
  const now = new Date();
  const nx = nextPrayer(now);
  $("#nextName").textContent = nx.p.name + (nx.tomorrow ? " (غداً)" : "");
  $("#nextTime").textContent = fmtTime(nx.at);
  $("#prayerList").innerHTML = PRAYERS.map(p=>{
    const cls = ["prayer"];
    if(!nx.tomorrow && p.id===nx.p.id) cls.push("next");
    if(times[p.id] <= now) cls.push("done");
    return `<div class="${cls.join(" ")}"><div class="p-name">${p.name}</div><div class="p-time">${fmtTime(times[p.id])}</div></div>`;
  }).join("");
  const d = dailyContent(today);
  $("#dailyText").textContent = d.t;
  $("#dailySource").textContent = d.s;
  $("#dailyFact").textContent = "معلومة اليوم: " + d.f;
  $("#dailyFactSource").textContent = "المصدر: " + d.fs;
}
function tickCountdown(){
  const now = new Date();
  if(dateKey(now) !== dateKey(today)){ today = now; times = prayerTimes(today, city.lat, city.lng); renderAll(); }
  const nx = nextPrayer(now);
  let diff = Math.max(0, Math.floor((nx.at - now)/1000));
  const h = Math.floor(diff/3600), m = Math.floor(diff%3600/60), s = diff%60;
  $("#countdown").textContent = [h,m,s].map(v=>String(v).padStart(2,"0")).join(":");
  checkNotifications(now);
}

/* ---------- المتابعة ---------- */
function getDay(key){ const all = store.get("days", {}); return all[key] || {}; }
function setDayItem(key, id, val){
  const all = store.get("days", {});
  all[key] = all[key] || {};
  if(val) all[key][id] = true; else delete all[key][id];
  store.set("days", all);
}
function dayPercent(key){
  const day = getDay(key);
  const done = TRACK_ITEMS.filter(i=>day[i.id]).length;
  return {done, total:TRACK_ITEMS.length, pct: Math.round(done/TRACK_ITEMS.length*100)};
}
const checkSvg = `<svg viewBox="0 0 24 24"><path d="M5 12l4 4L19 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function checkItemHtml(item, checked){
  return `<button class="check-item ${checked?"checked":""}" data-check="${item.id}" aria-pressed="${checked}">
    <span class="box">${checkSvg}</span>
    <span><span class="c-label">${item.label}</span><span class="c-sub">${item.sub}</span></span></button>`;
}
function renderTrack(){
  const key = dateKey(today);
  const day = getDay(key);
  $("#trackDate").textContent = gregString(today) + " — " + hijriString(today);
  $("#checkList").innerHTML = TRACK_ITEMS.map(i=>checkItemHtml(i, !!day[i.id])).join("");
  const quick = TRACK_ITEMS.filter(i=>["fajr","dhuhr","asr","maghrib","isha","wird"].includes(i.id));
  $("#quickChecks").innerHTML = quick.map(i=>checkItemHtml(i, !!day[i.id])).join("");
  const {done,total,pct} = dayPercent(key);
  $("#trackProgress").style.width = pct+"%";
  $("#todayProgress").style.width = pct+"%";
  const msg = pct===100 ? "ما شاء الله، أكملت عبادات اليوم كلها." :
              pct>=60 ? "أحسنت، اقتربت من إكمال يومك." :
              pct>0 ? "بداية طيبة، واصل على مهل." : "ابدأ بخطوة واحدة صغيرة اليوم.";
  $("#trackSummary").textContent = `أنجزت ${done} من ${total} (${pct}٪). ${msg}`;
  $("#todaySummary").textContent = `إنجاز اليوم: ${done} من ${total} (${pct}٪)`;
  /* السجل */
  let streak = 0;
  for(let i=0;i<365;i++){
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate()-i);
    const dd = getDay(dateKey(d));
    const five = ["fajr","dhuhr","asr","maghrib","isha"].every(id=>dd[id]);
    if(five) streak++;
    else if(i===0) continue; /* اليوم لم ينته بعد */
    else break;
  }
  $("#streak").textContent = streak;
  const last7 = [];
  for(let i=6;i>=0;i--){
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate()-i);
    last7.push({d, pct: dayPercent(dateKey(d)).pct});
  }
  $("#weekAvg").textContent = Math.round(last7.reduce((a,b)=>a+b.pct,0)/7) + "٪";
  $("#weekBars").innerHTML = last7.map(x=>
    `<div class="wbar"><div class="bar" style="height:${Math.max(4,x.pct)}%" title="${x.pct}٪"></div>
     <span>${new Intl.DateTimeFormat("ar-EG",{weekday:"short"}).format(x.d)}</span></div>`).join("");
  const y = today.getFullYear(), mo = today.getMonth();
  const daysInMonth = new Date(y, mo+1, 0).getDate();
  let monthSum = 0, monthCount = 0, grid = "";
  for(let dd=1; dd<=daysInMonth; dd++){
    const d = new Date(y, mo, dd);
    const future = d > today;
    const pctD = future ? 0 : dayPercent(dateKey(d)).pct;
    if(!future){ monthSum += pctD; monthCount++; }
    const cls = ["mday"];
    if(pctD===100) cls.push("full"); else if(pctD>0) cls.push("part");
    if(dd===today.getDate()) cls.push("today");
    grid += `<div class="${cls.join(" ")}" title="${pctD}٪">${dd}</div>`;
  }
  $("#monthGrid").innerHTML = grid;
  $("#monthAvg").textContent = (monthCount? Math.round(monthSum/monthCount):0) + "٪";
  $$("[data-check]").forEach(btn=>btn.addEventListener("click", ()=>{
    const id = btn.dataset.check;
    const cur = !!getDay(dateKey(today))[id];
    setDayItem(dateKey(today), id, !cur);
    renderTrack();
  }));
}

/* ---------- الورد والختمة ---------- */
function renderKhatma(){
  const days = +store.get("khatmaDays", 30);
  const pages = Math.min(604, Math.max(0, +store.get("pagesDone", 0)));
  $("#khatmaDays").value = String(days);
  $("#pagesDone").value = pages || "";
  $("#lastPosition").value = store.get("lastPosition", "");
  const perDay = Math.ceil(604/days);
  $("#khatmaInfo").textContent = `لختم المصحف (604 صفحات) في ${days} يوماً: اقرأ ${perDay} صفحة يومياً تقريباً.`;
  const pct = Math.round(pages/604*100);
  $("#khatmaProgress").style.width = pct+"%";
  const remain = 604 - pages;
  $("#khatmaSummary").textContent = pages>=604 ? "ما شاء الله، أتممت الختمة. تقبل الله." :
    `قرأت ${pages} صفحة (${pct}٪)، وبقي ${remain} صفحة — نحو ${Math.ceil(remain/perDay)} يوماً بمعدل خطتك.`;
}
$("#khatmaDays").addEventListener("change", e=>{ store.set("khatmaDays", +e.target.value); renderKhatma(); });
$("#pagesDone").addEventListener("change", e=>{ store.set("pagesDone", +e.target.value||0); renderKhatma(); });
$("#lastPosition").addEventListener("change", e=>{ store.set("lastPosition", e.target.value); });

/* ---------- الأذكار ---------- */
let adhkarTab = store.get("adhkarTab", "morning");
function renderAdhkar(){
  $("#adhkarTabs").innerHTML = Object.entries(ADHKAR).map(([id,g])=>
    `<button data-tab="${id}" class="${id===adhkarTab?"active":""}" role="tab">${g.label}</button>`).join("");
  $$("#adhkarTabs button").forEach(b=>b.addEventListener("click", ()=>{
    adhkarTab = b.dataset.tab; store.set("adhkarTab", adhkarTab); renderAdhkar();
  }));
  const counts = store.get("adhkarCounts:"+dateKey(today)+":"+adhkarTab, {});
  $("#adhkarList").innerHTML = ADHKAR[adhkarTab].items.map((it,i)=>{
    const c = counts[i] || 0;
    const done = c >= it.n;
    return `<div class="dhikr ${done?"done":""}"><p>${it.t}</p>
      <div class="d-foot"><span class="source">${it.s}</span>
      <button class="count-btn" data-dhikr="${i}">${done ? "تم ✓" : c + " / " + it.n}</button></div></div>`;
  }).join("");
  $$("[data-dhikr]").forEach(btn=>btn.addEventListener("click", ()=>{
    const i = +btn.dataset.dhikr;
    const key = "adhkarCounts:"+dateKey(today)+":"+adhkarTab;
    const counts = store.get(key, {});
    const target = ADHKAR[adhkarTab].items[i].n;
    counts[i] = Math.min(target, (counts[i]||0) + 1);
    store.set(key, counts);
    if(navigator.vibrate && counts[i]===target) navigator.vibrate(60);
    renderAdhkar();
    /* تعليم خانة الأذكار تلقائياً عند إكمال المجموعة */
    const allDone = ADHKAR[adhkarTab].items.every((it,j)=>(counts[j]||0) >= it.n);
    if(allDone && ["morning","evening","after"].includes(adhkarTab)){
      setDayItem(dateKey(today), adhkarTab, true); renderTrack();
    }
  }));
}

/* ---------- المسبحة ---------- */
function renderTasbih(){
  $("#tasbihCount").textContent = store.get("tasbihCount", 0);
  $("#tasbihPhrase").value = store.get("tasbihPhrase", "سبحان الله");
  $("#tasbihGoal").value = String(store.get("tasbihGoal", 33));
}
$("#tasbihBtn").addEventListener("click", ()=>{
  let c = store.get("tasbihCount", 0) + 1;
  const goal = +store.get("tasbihGoal", 33);
  if(c >= goal){ if(navigator.vibrate) navigator.vibrate([60,40,60]); }
  store.set("tasbihCount", c);
  $("#tasbihCount").textContent = c;
});
$("#tasbihReset").addEventListener("click", ()=>{ store.set("tasbihCount", 0); renderTasbih(); });
$("#tasbihPhrase").addEventListener("change", e=>store.set("tasbihPhrase", e.target.value));
$("#tasbihGoal").addEventListener("change", e=>store.set("tasbihGoal", +e.target.value));

/* ---------- الروزنامة ---------- */
function roznamaText(){
  const d = dailyContent(today);
  const lines = PRAYERS.map(p=>`${p.name}: ${fmtTime(times[p.id])}`).join(" | ");
  return `روزنامة ريحانة — ${gregString(today)}\n${hijriString(today)} — ${city.name}\n${lines}\n\n${d.t}\n${d.s}\n\nمعلومة اليوم: ${d.f}\nالمصدر: ${d.fs}\n\nدعاء اليوم: ${d.d}\nهدف اليوم: ${d.g}`;
}
function renderRoznama(){
  const d = dailyContent(today);
  $("#rozWeekday").textContent = new Intl.DateTimeFormat("ar-EG",{weekday:"long"}).format(today);
  $("#rozDayNum").textContent = today.getDate();
  $("#rozMonthYear").textContent = new Intl.DateTimeFormat("ar-EG",{month:"long",year:"numeric"}).format(today);
  $("#rozHijri").textContent = hijriString(today);
  $("#rozCity").textContent = city.name;
  $("#rozPrayers").innerHTML = PRAYERS.map(p=>`<div>${p.name}<b>${fmtTime(times[p.id])}</b></div>`).join("");
  $("#rozText").textContent = d.t;
  $("#rozSource").textContent = d.s;
  $("#rozFact").textContent = "معلومة اليوم: " + d.f;
  $("#rozFactSource").textContent = "المصدر: " + d.fs;
  $("#rozDua").textContent = d.d;
  $("#rozGoal").textContent = d.g;
}
$("#shareRoz").addEventListener("click", async ()=>{
  const text = roznamaText();
  if(navigator.share){
    try{ await navigator.share({title:"روزنامة ريحانة", text}); $("#shareMsg").textContent = ""; }
    catch(e){ /* ألغى المستخدم المشاركة */ }
  }else{
    await copyText(text);
  }
});
async function copyText(text){
  try{ await navigator.clipboard.writeText(text); $("#shareMsg").textContent = "تم نسخ الروزنامة، الصقها أين تشاء."; }
  catch(e){ $("#shareMsg").textContent = "تعذر النسخ التلقائي في هذا المتصفح."; }
}
$("#copyRoz").addEventListener("click", ()=>copyText(roznamaText()));

/* ---------- القبلة ---------- */
function qiblaBearing(lat, lng){
  const kaabaLat = 21.4225*D2R, kaabaLng = 39.8262*D2R;
  const phi = lat*D2R, dLng = kaabaLng - lng*D2R;
  const y = Math.sin(dLng);
  const x = Math.cos(phi)*Math.tan(kaabaLat) - Math.sin(phi)*Math.cos(dLng);
  return ((Math.atan2(y,x)*R2D) + 360) % 360;
}
let compassHeading = null;
function renderQibla(){
  const b = qiblaBearing(city.lat, city.lng);
  const rot = compassHeading===null ? b : b - compassHeading;
  $("#qiblaNeedle").setAttribute("transform", `rotate(${rot} 100 100)`);
  $("#qiblaInfo").textContent = `اتجاه القبلة من ${city.name}: ${Math.round(b)}° من الشمال الجغرافي (نحو الجنوب الشرقي تقريباً في مصر).` +
    (compassHeading===null ? "" : " البوصلة مفعّلة: أدر الهاتف حتى يستقيم السهم للأعلى.");
}
$("#compassBtn").addEventListener("click", async ()=>{
  const handler = e=>{
    let h = null;
    if(typeof e.webkitCompassHeading === "number") h = e.webkitCompassHeading;
    else if(e.absolute && typeof e.alpha === "number") h = 360 - e.alpha;
    if(h!==null){ compassHeading = h; renderQibla(); }
  };
  try{
    if(typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function"){
      const res = await DeviceOrientationEvent.requestPermission();
      if(res !== "granted"){ $("#qiblaInfo").textContent = "لم يُسمح باستخدام البوصلة."; return; }
    }
    window.addEventListener("deviceorientationabsolute", handler);
    window.addEventListener("deviceorientation", handler);
    $("#qiblaInfo").textContent = "جارٍ تفعيل البوصلة… حرّك الهاتف على شكل رقم 8 للمعايرة.";
  }catch(e){
    $("#qiblaInfo").textContent = "البوصلة غير متاحة في هذا الجهاز أو المتصفح.";
  }
});

/* ---------- التقويم والمناسبات ---------- */
function hijriParts(d){
  try{
    const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura",{day:"numeric",month:"numeric",year:"numeric"}).formatToParts(d);
    const get = t => +parts.find(p=>p.type===t).value;
    return {day:get("day"), month:get("month"), year:get("year")};
  }catch(e){ return null; }
}
const OCCASIONS = [
  {m:1,d:1,name:"رأس السنة الهجرية"},{m:1,d:10,name:"يوم عاشوراء"},
  {m:3,d:12,name:"المولد النبوي (عند من يحتفل به)"},{m:7,d:27,name:"الإسراء والمعراج (المشهور)"},
  {m:9,d:1,name:"أول رمضان"},{m:9,d:27,name:"ليلة 27 رمضان (تُرجى فيها ليلة القدر)"},
  {m:10,d:1,name:"عيد الفطر"},{m:12,d:9,name:"يوم عرفة"},{m:12,d:10,name:"عيد الأضحى"},
];
function renderCalendar(){
  const hp = hijriParts(today);
  if(!hp){ $("#ramadanInfo").textContent = "التقويم الهجري غير مدعوم في هذا المتصفح."; return; }
  /* عدّ رمضان: البحث عن 1 رمضان القادم */
  let ramadanIn = null;
  for(let i=0;i<400;i++){
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate()+i);
    const p = hijriParts(d);
    if(p && p.month===9 && p.day===1){ ramadanIn = i; break; }
  }
  $("#ramadanInfo").textContent = ramadanIn===0 ? "اليوم أول رمضان، مبارك عليكم الشهر." :
    ramadanIn!==null ? `بقي على رمضان نحو ${ramadanIn} يوماً (بحساب أم القرى، والرؤية الرسمية هي المعتمدة).` : "";
  const upcoming = [];
  for(let i=0;i<400 && upcoming.length<6;i++){
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate()+i);
    const p = hijriParts(d);
    if(!p) break;
    const occ = OCCASIONS.find(o=>o.m===p.month && o.d===p.day);
    if(occ) upcoming.push({name:occ.name, date:d, inDays:i});
  }
  $("#occasions").innerHTML = upcoming.map(o=>
    `<li><span>${o.name}</span><span>${gregString(o.date)}${o.inDays?` (بعد ${o.inDays} يوماً)`:" (اليوم)"}</span></li>`).join("");
}

/* ---------- الأسماء والأدعية ---------- */
function renderNames(){
  $("#namesGrid").innerHTML = NAMES.map((n,i)=>`<button data-name="${i}">${n[0]}</button>`).join("");
  $$("#namesGrid button").forEach(b=>b.addEventListener("click", ()=>{
    $$("#namesGrid button").forEach(x=>x.classList.remove("sel"));
    b.classList.add("sel");
    const n = NAMES[+b.dataset.name];
    $("#nameMeaning").textContent = n[0] + ": " + n[1] + ".";
  }));
  $("#duasList").innerHTML = DUAS.map(d=>
    `<div class="dua"><p>${d.t}</p><p class="source">${d.s}</p></div>`).join("");
}

/* ---------- الزكاة ---------- */
$("#zakatBtn").addEventListener("click", ()=>{
  const money = parseFloat($("#zakatMoney").value);
  const gold = parseFloat($("#goldPrice").value);
  const el = $("#zakatResult");
  if(!(money>=0)){ el.textContent = "اكتب مبلغ المال أولاً."; return; }
  const zakat = money * 0.025;
  let txt = `زكاة هذا المال (2.5٪) = ${zakat.toLocaleString("ar-EG",{maximumFractionDigits:2})} جنيه.`;
  if(gold>0){
    const nisab = 85*gold;
    txt += money>=nisab
      ? ` مالك بلغ النصاب (${nisab.toLocaleString("ar-EG")} جنيه = 85 جرام ذهب)، فالزكاة واجبة إن حال الحول.`
      : ` مالك لم يبلغ النصاب (${nisab.toLocaleString("ar-EG")} جنيه = 85 جرام ذهب)، فلا زكاة واجبة، والصدقة خير.`;
  }else{
    txt += " اكتب سعر جرام الذهب اليوم لمعرفة بلوغ النصاب.";
  }
  el.textContent = txt;
});

/* ---------- الإشعارات (أثناء فتح التطبيق فقط) ---------- */
function renderNotify(){
  $("#notifyToggle").checked = !!store.get("notify", false);
  $("#notifyBefore").value = String(store.get("notifyBefore", 10));
  const st = $("#notifyStatus");
  if(!("Notification" in window)) st.textContent = "هذا المتصفح لا يدعم الإشعارات.";
  else if(Notification.permission==="denied") st.textContent = "الإشعارات محظورة من إعدادات المتصفح؛ فعّلها من إعدادات الموقع إن أردت.";
  else if(store.get("notify",false)) st.textContent = "التنبيهات مفعّلة أثناء فتح التطبيق.";
  else st.textContent = "التنبيهات غير مفعّلة.";
}
$("#notifyToggle").addEventListener("change", async e=>{
  if(e.target.checked){
    if("Notification" in window && Notification.permission==="default"){
      await Notification.requestPermission();
    }
    store.set("notify", "Notification" in window && Notification.permission==="granted");
  }else store.set("notify", false);
  renderNotify();
});
$("#notifyBefore").addEventListener("change", e=>store.set("notifyBefore", +e.target.value));
function checkNotifications(now){
  if(!store.get("notify", false)) return;
  if(!("Notification" in window) || Notification.permission!=="granted") return;
  const before = +store.get("notifyBefore", 10);
  const sent = store.get("notified:"+dateKey(now), {});
  for(const p of PRAYERS){
    if(p.id==="sunrise") continue;
    const at = times[p.id].getTime();
    const fireAt = at - before*60000;
    if(now.getTime() >= fireAt && now.getTime() < at + 60000 && !sent[p.id]){
      sent[p.id] = true;
      store.set("notified:"+dateKey(now), sent);
      const body = before>0 && now.getTime() < at
        ? `بقي نحو ${before} دقائق على أذان ${p.name} في ${city.name} (${fmtTime(times[p.id])}).`
        : `حان الآن وقت أذان ${p.name} في ${city.name}.`;
      try{ new Notification("ريحانة — " + p.name, {body, icon:"icon.svg"}); }catch(e){}
    }
  }
}

/* ---------- التثبيت وService Worker ---------- */
let deferredInstall = null;
window.addEventListener("beforeinstallprompt", e=>{
  e.preventDefault(); deferredInstall = e; $("#installBtn").hidden = false;
});
$("#installBtn").addEventListener("click", async ()=>{
  if(deferredInstall){ deferredInstall.prompt(); deferredInstall = null; $("#installBtn").hidden = true; }
});
if("serviceWorker" in navigator){
  window.addEventListener("load", ()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));
}

/* ---------- التشغيل ---------- */
function renderAll(){
  renderHome(); renderTrack(); renderKhatma(); renderAdhkar();
  renderTasbih(); renderRoznama(); renderQibla(); renderCalendar();
  renderNames(); renderNotify();
}
renderAll();
tickCountdown();
setInterval(tickCountdown, 1000);

/* للاختبار الآلي فقط: كشف دوال الحساب */
window.__rehana = {prayerTimes, CITIES, fmtTime, NAMES, DAILY, ADHKAR};
