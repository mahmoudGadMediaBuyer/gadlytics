/* ══ «مساعد سناب» (Dec 3 2026, README §43) ══
   قواعد التارجت كوست والبادجت على سناب، مستنتجة من طريقة ميديا باير وفد الرحمن في رمضان والحج 2026
   (2,466 تعديل اتربطوا بالأداء قبلها وبعدها). الصفحة بتقرا أرقام النهارده (الصرف من سناب، التبرعات من خزامى)
   لكل Ad set شغال في حسابي سناب (الريال والدولار — الدولار متحوّل لريال ×3.75 زي باقي الموقع)، وتطلع:
   تحذير (نزّل / اقص) · اقتراح (ارفع / كبّر) · استنى. «طبّق» بيمشي في نفس مسار التعديل (campchg + camp-apply).
   الإعدادات: docs config/snaprules (بتتحفظ من اللوحة). */
const SR_DEF={stepPct:9,minStep:2,slow:0.3,fast:0.7,hi:1.3,budUp:2,budDown:0.5,minSpendX:1.5,cooldown:90,maxEdits:8,minBud:75,season:"auto",peak:"auto",lastTenW:1.7,aggStepPct:15,aggBudUp:3,aggFast:0.5};
/* هدف رمضان (إيراد تبرعات خزامى، كل المنصات) — الافتراضي لملبي 17 مليون؛ بيتغيّر من الإعدادات (goal_<client>) */
const SR_GOAL0={"3sa3k1k":17000000};
const SR_USD=new Set(["961fd033-2f79-4acc-88ba-0b546464d2b2"]);   // Mulabbi [1] — حساب الدولار (نفس camp-apply)
const SR={cfg:null,cfgP:null,hr:null,hrAt:0,hrP:null,arm:null,busy:{},open:{}};
const srCfg=()=>Object.assign({},SR_DEF,SR.cfg||{});
function srCfgLoad(){ if(SR.cfg||SR.cfgP) return; SR.cfgP=RT.get("config/snaprules").then(d=>{ SR.cfg=d||{}; SR.cfgP=null; render(); }).catch(()=>{ SR.cfg={}; SR.cfgP=null; }); }
const srUSD=acc=>SR_USD.has(String(acc||""));
const srHour=()=>{ const r=cpRiy(); return {h:+r.hm.slice(0,2),m:+r.hm.slice(3,5),hm:r.hm,frac:r.frac}; };
function srHijri(){ try{ const p=new Intl.DateTimeFormat("en-u-ca-islamic-umalqura",{timeZone:"Asia/Riyadh",day:"numeric",month:"numeric"}).formatToParts(new Date());
  const g=t=>+((p.find(x=>x.type===t)||{}).value); const m=g("month"), d=g("day"); return m&&d? {m:m,d:d} : null; }catch(e){ return null; } }
const SR_HM=["","محرم","صفر","ربيع الأول","ربيع الآخر","جمادى الأولى","جمادى الآخرة","رجب","شعبان","رمضان","شوال","ذو القعدة","ذو الحجة"];
function srSeason(){ const c=srCfg(), h=srHijri(); let k="norm", peak=false;
  if(c.season&&c.season!=="auto") k=c.season;
  else if(h){ if(h.m===9) k="ram"; else if((h.m===11&&h.d>=15)||(h.m===12&&h.d<=13)) k="hajj"; }
  if(h&&k==="ram"&&h.m===9&&h.d>=21) peak=true;
  if(h&&k==="hajj"&&h.m===12&&h.d<=10) peak=true;
  if(c.peak==="on") peak=true; if(c.peak==="off") peak=false;
  return {k:k,peak:peak,h:h,name:{ram:"رمضان",hajj:"موسم الحج",norm:"يوم عادي"}[k]}; }
/* ساعات اليوم (الرياض) — من تحليل التعديلات: إمتى كان بيرفع/بينزّل/بيكبّر/بيقص، والتكلفة في كل ساعة */
const SR_HOURS={
  ram:[[0,2,"push","بداية اليوم","ارفع التارجت خطوة للمجموعات اللي مش بتصرف. دي أكتر ساعة كان بيرفع فيها، لأن سناب بيصرف بالراحة بعد ١٢ بالليل."],
       [3,7,"noRaise","السحور والفجر — ساعات غالية","ماترفعش. نزّل التارجت خطوة للي بتصرف بسرعة وغالية. الساعة ٦ الصبح كانت أكتر ساعة بينزّل فيها."],
       [8,11,"calm","الصبح هادي","الصرف قليل. ماتلمسش حاجة إلا لو فيه خسارة واضحة."],
       [12,16,"grow","بعد الضهر","الصرف بيعلى. كبّر التارجت والبادجت تدريجيًا للي ماشية كويس."],
       [17,18,"cheap","قبل الفطار — أرخص وقت في اليوم","سيبها تصرف. ماتقصّش إلا لو غالية جدًا."],
       [19,22,"scale","بعد الفطار","أكتر وقت كان بيكبّر فيه البادجت. ضاعف البادجت للكسبان."],
       [23,23,"cut","قبل ١٢ بالليل","اقص البادجتات الغالية قبل ما اليوم يقفل، وماتكبّرش."]],
  norm:[[0,4,"push","بداية اليوم","ارفع التارجت خطوة للي مش بتصرف علشان التوصيل يبدأ."],
        [5,9,"noRaise","مراجعة الصبح","نزّل التارجت خطوة للي غالية وبتصرف بسرعة. الساعة ٩ الصبح غالية."],
        [10,16,"scale","أرخص وقت وأعلى صرف","كبّر البادجت للكسبان، وسيبها تصرف."],
        [17,19,"grow","العصر","لسه كويس. سيبها، وارفع خطوة للي مش بتصرف."],
        [20,23,"cut","بالليل — أغلى وقت","اقص البادجت للغالية، وماتكبّرش لحد الصبح."]]};
SR_HOURS.hajj=SR_HOURS.norm;
const SR_PEAK=["حط المجموعات الكسبانة في CBO (البادجت والتارجت على مستوى الحملة).",
  "ضاعف البادجت كل ساعة لـ٣ ساعات، طول ما تكلفة التبرع عند التارجت أو أرخص.",
  "11:50 بالليل: اقص البادجت لربعه.",
  "12:50 بالليل: ضاعفه، وارفع التارجت خطوة.",
  "من ٣ لـ٧ الصبح: نزّل التارجت خطوة كل ساعة ونص لساعتين.",
  "يوم الذروة نفسه (عرفة / ليلة ٢٧): نزّل التارجت تدريجيًا وانت بتكبّر البادجت."];
function srSlot(k,h){ return (SR_HOURS[k]||SR_HOURS.norm).find(x=>h>=x[0]&&h<=x[1])||SR_HOURS.norm[0]; }
/* ── التكبير القوي = «وضع الموسم» (نفس زرار لوحتي: config/season — seaActive) ──
   وهو شغال: خطوة التارجت 15% بدل 9%، البادجت ×3 بدل ×2، التكبير يبدأ من سرعة 0.5 بدل 0.7، ورفع التارجت حتى لو التكلفة لحد 130% من التارجت
   — بشرط ROAS فوق حد الإنذار بتاع العميل (ملبي 2.0). تحت الحد مفيش تكبير ولا في الموسم. */
const srAgg=()=>{ if(SEA.cs==null){ seaLoad(); return false; } seaLoad(); return seaActive(SEA.cs); };
/* ── هدف رمضان (متابعة) ──
   الأيام من ١ رمضان لآخره (أم القرى)؛ العشر الأواخر وزنها lastTenW (الإيراد فيها أعلى). المفروض لحد دلوقتي = الهدف × (أوزان الأيام اللي خلصت + وزن النهارده × اللي فات منه) ÷ مجموع الأوزان.
   المطلوب النهارده = الباقي من الهدف × وزن النهارده ÷ أوزان الأيام الباقية. نصيب سناب = إيراد سناب ÷ إيراد كل المنصات من أول رمضان.
   صرف سناب المطلوب = المطلوب النهارده × نصيب سناب ÷ ROAS سناب (النهارده + امبارح). */
function srRamRange(){ const T=todayISO(); if(SR.ram&&SR.ram.k===T) return SR.ram.v;
  let v=null; try{ const f=new Intl.DateTimeFormat("en-u-ca-islamic-umalqura",{timeZone:"UTC",day:"numeric",month:"numeric"}); let a=null,b=null;
    for(let i=-35;i<420;i++){ const d=addDays(T,i), m=+((f.formatToParts(new Date(d+"T12:00:00Z")).find(x=>x.type==="month")||{}).value);
      if(m===9){ if(!a) a=d; b=d; } else if(a){ if(b>=T){ v={a:a,b:b}; break; } a=b=null; } } }catch(e){}
  SR.ram={k:T,v:v}; return v; }
function srGoalCfg(){ const cid=cpCid(), c=srCfg(), g=c["goal_"+cid]; return +(g!=null&&g!==""? g : (SR_GOAL0[cid]||0)); }
function srGoalRange(){ const c=srCfg(); return c.ramA&&c.ramB&&c.ramA<=c.ramB? {a:c.ramA,b:c.ramB} : srRamRange(); }
function srGoalLoad(force){ const cid=cpCid(), rg=srGoalRange(), T=todayISO(); if(!(srGoalCfg()>0)||!rg||T<rg.a) return;
  if(SR.goalP) return; if(!force&&SR.goal&&SR.goal.cid===cid&&Date.now()-SR.goal.at<600e3) return;
  const to=T<rg.b? T : rg.b;
  SR.goalP=(async()=>{ const sb=SUPA_DB.client, by={};
    for(let i=0;i<60;i++){ const r=await sb.from("khzama_link_daily").select("date,platform,amount").eq("client_id",cid).gte("date",rg.a).lte("date",to).order("date").order("link_id").range(i*1000,i*1000+999);
      if(r.error) break; r.data.forEach(x=>{ const o=by[x.date]||(by[x.date]={tot:0,snap:0}); const a=+x.amount||0; o.tot+=a; if(x.platform==="snap") o.snap+=a; }); if(r.data.length<1000) break; }
    SR.goal={cid:cid,at:Date.now(),by:by}; })().catch(()=>{}).finally(()=>{ SR.goalP=null; render(); }); }
function srGoalState(items){ const cid=cpCid(), c=srCfg(), goal=srGoalCfg(); if(!(goal>0)) return null; const rg=srGoalRange(); if(!rg) return null;
  const T=todayISO(), H=srHour(), days=[]; for(let d=rg.a; d<=rg.b; d=addDays(d,1)) days.push(d);
  const w=i=>i>=20? c.lastTenW : 1, Wt=days.reduce((t,d,i)=>t+w(i),0);
  const g={goal:goal,a:rg.a,b:rg.b,n:days.length,started:T>=rg.a,ended:T>rg.b};
  if(!g.started){ g.daysTo=Math.round((parseISO(rg.a)-parseISO(T))/864e5); g.avgDay=goal/days.length; g.day1=goal/Wt; g.dayLast=goal*c.lastTenW/Wt; return g; }
  const by=SR.goal&&SR.goal.cid===cid? SR.goal.by : null; if(!by){ g.loading=true; return g; }
  let done=0, Wd=0, sTot=0, sSnap=0; days.forEach((d,i)=>{ if(d<T){ done+=(by[d]||{}).tot||0; Wd+=w(i); } });
  Object.keys(by).forEach(d=>{ sTot+=by[d].tot||0; sSnap+=by[d].snap||0; });
  const ti=days.indexOf(T), wT=ti>=0? w(ti) : 0, today=(by[T]||{}).tot||0;
  g.done=done; g.today=today; g.sum=done+today; g.ti=ti;
  g.expected=goal*Math.min(1,(Wd+wT*H.frac)/Wt); g.pace=g.expected>0? g.sum/g.expected : null;
  g.needToday=ti>=0? Math.max(0,(goal-done)*wT/Math.max(1e-9,Wt-Wd)) : 0;
  g.share=sTot>0? sSnap/sTot : null; g.snapToday=(by[T]||{}).snap||0;
  let sp=0, rv=0, bud=0; (items||[]).forEach(x=>{ if(x.lvl==="adset"){ sp+=(x.v.s||0)+(x.yv.s||0); rv+=(x.v.r||0)+(x.yv.r||0); if(!x.cbo&&x.bud) bud+=x.bud; } else if(x.lvl==="campaign"&&x.bud) bud+=x.bud; });
  const th=cpTh(); g.roas=sp>0&&rv>0? rv/sp : null; g.roasUse=g.roas||(th? th.min : null); g.snapBud=bud;
  g.snapRevNeed=g.share!=null&&ti>=0? g.needToday*g.share : null; g.snapSpendNeed=g.snapRevNeed!=null&&g.roasUse? g.snapRevNeed/g.roasUse : null;
  return g; }

/* ── الداتا: أرقام النهارده وامبارح (نفس exFetch/cpBuild بتوع الصفحة) + الصرف كل ربع ساعة من camp_hourly ── */
function srEnsure(force){ const T=todayISO(), y=addDays(T,-1), cid=cpCid(); srCfgLoad();
  if(force){ delete EX.cache[cid+"|"+T+"|"+T]; SR.hrAt=0; }
  srGoalLoad(force);
  if(!exC(T,T)) exFetch(T,T).then(()=>render()).catch(()=>{});
  if(!exC(y,y)) exFetch(y,y).then(()=>render()).catch(()=>{});
  if(!SR.hrP&&(Date.now()-SR.hrAt>120e3||(SR.hr&&SR.hr.cid!==cid))){
    SR.hrP=(async()=>{ const sb=SUPA_DB.client, out=[];
      for(let i=0;i<6;i++){ const r=await sb.from("camp_hourly").select("campaign_id,ts,spend").eq("client_id",cid).eq("platform","snap").eq("date",T).order("ts",{ascending:false}).order("campaign_id").range(i*1000,i*1000+999); if(r.error) break; out.push(...r.data); if(r.data.length<1000) break; }
      const by={}; out.forEach(x=>{ (by[x.campaign_id]=by[x.campaign_id]||[]).push({t:Date.parse(x.ts),s:+x.spend||0}); });
      const res={}; Object.keys(by).forEach(k=>{ const a=by[k].sort((p,q)=>q.t-p.t), now=a[0]; if(!now) return;
        const back=a.find(x=>now.t-x.t>=3*3600e3)||a[a.length-1], hrs=(now.t-back.t)/3600e3;
        res[k]={at:now.t,s:now.s,d:hrs>=0.75? (now.s-back.s) : null,hrs:hrs}; });
      SR.hr={cid:cid,c:res}; SR.hrAt=Date.now(); })().catch(()=>{}).finally(()=>{ SR.hrP=null; render(); }); } }
/* بيبني عنصر لكل Ad set شغال على سناب + عنصر لكل حملة CBO شغالة */
function srItems(){ const T=todayISO(), y=addDays(T,-1), cur=exC(T,T), prv=exC(y,y), st=CP.struct||[];
  if(!cur||!st.length) return null;
  const M=(cpBuild(cur).snap||{camps:{}}).camps, Y=prv? (cpBuild(prv).snap||{camps:{}}).camps : {};
  const camps=st.filter(x=>x.platform==="snap"&&x.level==="campaign"&&cpActive(x));
  const H=srHour(), items=[];
  camps.forEach(c=>{ const mc=M[c.id]||{v:cpZero(),sets:{}}, yc=Y[c.id]||{v:cpZero(),sets:{}}, cbo=c.budget_mode==="CBO";
    const sets=st.filter(x=>x.platform==="snap"&&x.level==="adset"&&x.parent_id===String(c.id)&&cpActive(x));
    const hr=SR.hr&&SR.hr.c[c.id], code=c.camp_no||c.name||c.id;
    const spd=(s3,bud,sToday)=>{ if(!(bud>0)) return null;
      if(hr&&hr.d!=null&&H.frac>0.06) return (s3/hr.hrs)/(bud/24);
      return sToday/(bud*Math.max(H.frac,0.04)); };
    const cTot=mc.v.s||0;
    const tgts=[];
    sets.forEach(s=>{ const v=(mc.sets[s.id]||{}).v||cpZero(), yv=(yc.sets[s.id]||{}).v||cpZero();
      const share=cTot>0? (v.s/cTot) : (sets.length? 1/sets.length : 1), s3=hr&&hr.d!=null? hr.d*share : null;
      const bud=cbo? null : s.daily_budget;
      const tgt=s.bid_type&&s.bid>0? +s.bid : null; if(tgt) tgts.push(tgt);
      items.push({lvl:"adset",id:String(s.id),cid:String(c.id),code:code,name:s.name||"—",acc:s.account_id||c.account_id,usd:srUSD(s.account_id||c.account_id),
        bt:s.bid_type||null,tgt:tgt,bud:bud,budLvl:cbo?"campaign":"adset",cbo:cbo,v:v,yv:yv,speed:bud? spd(s3||0,bud,v.s) : (cbo&&c.daily_budget? spd(s3||0,c.daily_budget*share,v.s) : null),hasHr:!!(hr&&hr.d!=null)}); });
    if(cbo&&c.daily_budget>0){ const med=tgts.length? tgts.slice().sort((a,b)=>a-b)[Math.floor(tgts.length/2)] : null;
      items.push({lvl:"campaign",id:String(c.id),cid:String(c.id),code:code,name:code,acc:c.account_id,usd:srUSD(c.account_id),bt:null,tgt:med,bud:+c.daily_budget,budLvl:"campaign",cbo:true,
        v:mc.v,yv:yc.v,speed:spd(hr&&hr.d!=null?hr.d:0,+c.daily_budget,mc.v.s),hasHr:!!(hr&&hr.d!=null),nSets:sets.length}); } });
  return items; }
/* الخطوة: ~9% من التارجت (حساب الدولار: دولار صحيح، أقل حاجة $1) */
function srStep(x,dir,pct){ const c=srCfg(), t=x.tgt; if(!t) return null; const P=pct||c.stepPct;
  if(x.usd){ const u=t/3.75, st=Math.max(1,Math.round(u*P/100)), nu=Math.max(1,Math.round(u)+dir*st); return Math.round(nu*3.75*100)/100; }
  const st=Math.max(c.minStep,Math.round(t*P/100)); return Math.max(1,Math.round(t)+dir*st); }
function srBud(x,mult){ const c=srCfg(), b=x.bud; if(!(b>0)) return null;
  if(x.usd){ const u=Math.max(c.minBud/3.75,Math.round(b/3.75*mult)); return Math.round(u*3.75*100)/100; }
  return Math.max(c.minBud,Math.round(b*mult)); }
const srMoney=(x,v)=>v==null?"—":fnum(v,0)+" ريال"+(x.usd?" ($"+(Math.round(v/3.75*100)/100)+")":"");
function srLastEdit(id,field){ const a=(CP.chg||[]).filter(z=>z.platform==="snap"&&z.objId===String(id)&&(!field||z.field===field)&&z.status!=="failed").sort((p,q)=>(q.at||0)-(p.at||0)); return a[0]||null; }
function srEditsToday(id){ const d0=Date.parse(todayISO()+"T00:00:00+03:00"); return (CP.chg||[]).filter(z=>z.platform==="snap"&&z.objId===String(id)&&(z.at||0)>=d0&&z.status!=="failed").length; }
/* ── القواعد ──
   سرعة الصرف = صرف آخر ٣ ساعات ÷ (البادجت × 3/24)   (من غير بيانات الساعات: صرف النهارده ÷ (البادجت × اللي فات من اليوم))
   تكلفة التبرع ÷ التارجت (التبرعات من خزامى)
   ١) بطيئة (< 0.3) ورخيصة أو لسه مفيش تبرعات → ارفع التارجت خطوة (~9%)
   ٢) سريعة (≥ 0.7) ورخيصة → ضاعف البادجت، وماتلمسش التارجت
   ٣) غالية ١٠٠–١٣٠٪ من التارجت → استنى، ولو سريعة نزّل خطوة
   ٤) سريعة وغالية (> 130%) → نزّل التارجت خطوة؛ لو نزّلته قبل كده النهارده ولسه غالية → اقسم البادجت على ٢
   ٥) بطيئة وغالية → ماترفعش، اقسم البادجت على ٢
   + البادجت سقف: الصبح، لو أقل من 1.5× صرف امبارح وامبارح كان كويس → خليه ضعف صرف امبارح
   + ROAS تحت حد الإنذار بتاع العميل → تعتبر غالية
   + مفيش تعديل على نفس الحاجة قبل ما يعدّي ٩٠ دقيقة، وبحد أقصى ٨ تعديلات في اليوم */
function srDecide(x,ctx){ const c=srCfg(), out=[], v=x.v, t=x.tgt, th=ctx.th, mod=ctx.slot[2], H=ctx.H.h, peak=ctx.peak, agg=!!ctx.agg;
  const pct=agg? c.aggStepPct : c.stepPct, bUp=agg? c.aggBudUp : c.budUp, fastB=agg? c.aggFast : c.fast, AG=agg?" (تكبير قوي — وضع الموسم)":"";
  const cpa=v.o>0? v.s/v.o : null, roas=v.s>0? v.r/v.s : null, ratio=cpa!=null&&t? cpa/t : null;
  let cost="na", costWhy="";
  if(t){ if(v.o>=2){ cost=ratio<=1?"cheap":ratio<=c.hi?"near":"exp"; costWhy="تكلفة التبرع "+fnum(cpa,0)+" = "+Math.round(ratio*100)+"% من التارجت"; }
    else if(v.s>=2*t){ cost="exp"; costWhy="صرفت "+fnum(v.s,0)+" ("+(v.s/t).toFixed(1)+"× التارجت) و"+(v.o?"تبرع واحد بس":"مفيش ولا تبرع"); }
    else if(v.o===1&&ratio<=1){ cost="cheap"; costWhy="تبرع واحد بتكلفة "+fnum(cpa,0); } }
  else if(th&&v.s>=150){ cost=roas>=th.min?"cheap":roas>=th.alarm?"near":"exp"; costWhy="ROAS "+(roas||0).toFixed(2)+"x (من غير تارجت كوست)"; }
  if(th&&roas!=null&&v.s>=Math.max(150,2*(t||0))&&roas<th.alarm&&cost!=="exp"){ cost="exp"; costWhy="ROAS "+roas.toFixed(2)+"x تحت حد الإنذار ("+th.alarm.toFixed(2)+"x)"; }
  const sp=x.speed, spd=sp==null?"na":sp<c.slow?"slow":sp>=c.fast?"fast":"norm";
  const spWhy=sp==null?"":"سرعة الصرف "+sp.toFixed(2)+(x.hasHr?" (آخر ٣ ساعات)":" (من أول اليوم)");
  const add=(kind,field,to,why,tone,prio)=>{ const from=field==="bid"?t:x.bud; if(to==null||from==null||Math.round(to*100)===Math.round(from*100)) return;
    out.push({kind:kind,field:field,lvl:field==="bid"?"adset":x.budLvl,objId:field==="bid"?x.id:(x.budLvl==="campaign"?x.cid:x.id),from:from,to:to,why:why,tone:tone,prio:prio}); };
  const bidOK=x.lvl==="adset"&&!!t, budOK=x.bud>0&&(x.lvl==="campaign"||!x.cbo);
  const lastBidDown=(()=>{ const e=srLastEdit(x.id,"bid"); return e&&e.to<e.from&&Date.now()-(e.at||0)<4*3600e3; })();
  /* وضع الذروة: الساعات الخاصة */
  if(peak){ const m=ctx.H.m;
    if(budOK&&H===23&&m>=40) add("cut","budget",srBud(x,0.25),"وضع الذروة: قبل ١٢ بالليل بيقص البادجت لربعه","warn",1);
    if(H===0&&m>=40||H===1){ if(budOK&&cost!=="exp") add("up","budget",srBud(x,2),"وضع الذروة: بعد ١٢ بالليل بيضاعف البادجت","good",2);
      if(bidOK&&cost!=="exp"&&spd!=="fast") add("up","bid",srStep(x,1),"وضع الذروة: بعد ١٢ بالليل بيرفع التارجت خطوة علشان الصرف يبدأ","good",2); }
    if(H>=3&&H<=7&&bidOK&&spd!=="slow") add("down","bid",srStep(x,-1),"وضع الذروة: من ٣ لـ٧ الصبح بينزّل التارجت خطوة كل ساعة ونص لساعتين","warn",2);
    if(out.length) return {recs:out,cost:cost,costWhy:costWhy,spd:spd,spWhy:spWhy,cpa:cpa,roas:roas,ratio:ratio}; }
  /* ٤ و٥: غالية */
  if(cost==="exp"){
    if(spd==="slow"){ if(budOK) add("cut","budget",srBud(x,c.budDown),"غالية ومش بتصرف: "+costWhy+" · "+spWhy+". ماترفعش التارجت؛ اقسم البادجت على ٢ أو وقّفها لحد ١٢ بالليل.","bad",1);
      else if(bidOK) add("down","bid",srStep(x,-1),"غالية: "+costWhy+". ماترفعش؛ نزّل خطوة.","bad",1); }
    else { if(bidOK) add("down","bid",srStep(x,-1),"بتصرف وغالية: "+costWhy+(spWhy?" · "+spWhy:"")+". نزّل التارجت خطوة.","bad",1);
      if(budOK&&(lastBidDown||!bidOK||mod==="cut")) add("cut","budget",srBud(x,c.budDown),(lastBidDown?"نزّلت التارجت النهارده ولسه غالية":"غالية")+": اقسم البادجت على ٢.","bad",1); } }
  else if(cost==="near"){
    if(agg&&spd==="slow"&&bidOK&&mod!=="noRaise"&&mod!=="cut"&&(!th||roas==null||roas>=th.alarm)) add("up","bid",srStep(x,1,pct),"فوق التارجت شوية بس ROAS "+(roas==null?"—":roas.toFixed(2)+"x")+" لسه فوق حد الإنذار، ومش بتصرف · "+spWhy+". ارفع التارجت علشان الحجم"+AG+".","good",2);
    else if(spd==="fast"&&bidOK&&!agg) add("down","bid",srStep(x,-1),"بتصرف بسرعة وتكلفتها فوق التارجت شوية: "+costWhy+". نزّل خطوة صغيرة.","warn",2);
    if(mod==="cut"&&budOK) add("cut","budget",srBud(x,c.budDown),"دي ساعات غالية وتكلفتها فوق التارجت: "+costWhy+". اقص البادجت للنص لحد الصبح.","warn",2); }
  else if(cost==="cheap"||(cost==="na"&&v.s<(t||150))){
    /* ١: رخيصة/لسه بدري ومش بتصرف */
    if(spd==="slow"&&bidOK&&mod!=="noRaise"&&mod!=="cut") add("up","bid",srStep(x,1,pct),(cost==="cheap"?"رخيصة ("+costWhy+")":"لسه مفيش تبرعات كفاية")+" ومش بتصرف · "+spWhy+". ارفع التارجت خطوة"+AG+".","good",2);
    /* ٢: رخيصة وسريعة */
    if(cost==="cheap"&&sp!=null&&sp>=fastB&&budOK&&mod!=="cut") add("up","budget",srBud(x,bUp),"رخيصة وبتصرف"+(sp>=c.fast?" بسرعة":"")+": "+costWhy+" · "+spWhy+". "+(bUp===2?"ضاعف البادجت":"كبّر البادجت ×"+bUp)+" وماتلمسش التارجت"+AG+".","good",2); }
  /* البادجت سقف: الصبح لو أقل من 1.5× صرف امبارح وامبارح كان كويس */
  const yv=x.yv, yCpa=yv&&yv.o>=3? yv.s/yv.o : null;
  if(!out.some(r=>r.field==="budget")&&budOK&&H<12&&cost!=="exp"&&yv&&yv.s>0&&x.bud<1.5*yv.s&&(!t||yCpa&&yCpa<=t*1.05)&&mod!=="cut"){
    const to=x.usd? Math.round(Math.round(2*yv.s/3.75)*3.75*100)/100 : Math.round(2*yv.s);
    add("up","budget",to,"البادجت أقل من صرف امبارح بشوية (امبارح صرفت "+fnum(yv.s,0)+(yCpa?" بتكلفة "+fnum(yCpa,0):"")+"). خليه ضعف صرف امبارح — البادجت سقف بس.","good",3); }
  return {recs:out,cost:cost,costWhy:costWhy,spd:spd,spWhy:spWhy,cpa:cpa,roas:roas,ratio:ratio}; }
/* كل الاقتراحات + الاستنى (تعديل قريب / عدد تعديلات كتير) */
function srAll(){ const items=srItems(); if(!items) return null;
  const sea=srSeason(), H=srHour(), goal=srGoalState(items), agg=srAgg(), ctx={th:cpTh(),slot:srSlot(sea.k,H.h),H:H,peak:sea.peak,agg:agg}, c=srCfg(), hid=srHidden();
  const res=[]; items.forEach(x=>{ const d=srDecide(x,ctx); x.d=d;
    d.recs.forEach(r=>{ const k=r.lvl+"|"+r.objId+"|"+r.field; if(hid[k]) return; if(res.some(z=>z.key===k)) return;
      const le=srLastEdit(r.objId,r.field), mins=le? Math.round((Date.now()-(le.at||0))/60e3) : null, n=srEditsToday(r.objId);
      const pend=cpPend(r.objId,r.field);
      let wait="";
      if(pend) wait="فيه تعديل مستني التنفيذ";
      else if(mins!=null&&mins<c.cooldown) wait="اتعدّلت من "+mins+" دقيقة — استنى "+(c.cooldown-mins)+" دقيقة لحد ما النتيجة تبان";
      else if(n>=c.maxEdits) wait="اتعدّلت "+n+" مرات النهارده — كفاية لحد بكرة";
      res.push(Object.assign({key:k,x:x,wait:wait},r)); }); });
  res.sort((a,b)=>(a.wait?1:0)-(b.wait?1:0)||a.prio-b.prio||(b.x.v.s-a.x.v.s));
  const idx={}; res.forEach(r=>{ if(r.wait) return; (idx[r.lvl+"|"+r.objId]=idx[r.lvl+"|"+r.objId]||[]).push(r); if(r.x.lvl==="adset"&&r.lvl==="campaign") return;
    if(r.x.lvl==="adset"){ const k2="cset|"+r.x.cid; (idx[k2]=idx[k2]||[]).push(r); } });
  return {items:items,recs:res,idx:idx,sea:sea,H:H,slot:ctx.slot,goal:goal,agg:agg}; }
function srHidden(){ try{ const o=JSON.parse(localStorage.getItem("gad.srHide")||"{}"); return o.d===todayISO()? (o.k||{}) : {}; }catch(e){ return {}; } }
function srHide(k){ const h=srHidden(); h[k]=1; try{ localStorage.setItem("gad.srHide",JSON.stringify({d:todayISO(),k:h})); }catch(e){} }
const srVerb=r=>r.field==="bid"? (r.kind==="up"?"ارفع التارجت":"نزّل التارجت") : (r.kind==="up"?"كبّر البادجت":"اقص البادجت");
/* chip على صف الحملة / الـ Ad set (لما الفترة = النهارده) */
function srChip(lvl,id){ if(!(CP.per==="t"&&cpCid()&&SR.last)) return ""; const a=SR.last.idx[lvl+"|"+id]; if(!a||!a.length) return "";
  const r=a[0], n=a.length, bad=a.some(z=>z.tone==="bad"), warn=a.some(z=>z.tone==="warn"), tone=bad?"bad":warn?"warn":"good";
  const txt=lvl==="cset"? (n+(n===1?" اقتراح":" اقتراحات")+" للمجموعات") : srVerb(r)+" → "+fnum(r.to,0)+(n>1?" +"+(n-1):"");
  return '<span class="sr-chip sr-'+tone+'" data-a="srOpen" data-k="'+esc(lvl+"|"+id)+'" title="'+esc(r.why)+'"><i></i>'+esc(txt)+"</span>"; }
function srCount(){ const s=SR.last; if(!s) return 0; return s.recs.filter(r=>!r.wait).length; }
function srBtn(cls){ const n=srCount(), bad=SR.last&&SR.last.recs.some(r=>!r.wait&&r.tone==="bad");
  return '<button class="'+cls+'" data-a="srOpen" data-k="">'+'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg><span>'+esc(L("مساعد سناب","Snap assistant"))+"</span>"+(n?'<b class="sr-n'+(bad?" sr-nb":"")+'">'+n+"</b>":"")+"</button>"; }
/* بيتنادى من renderCampApp / الجدول: يحسب الاقتراحات لو الداتا جاهزة */
function srTick(){ if(convClient(cpCid())) { SR.last=null; return; } srEnsure(false); SR.last=srAll(); }
ACT.srOpen=t=>{ const k=String(t.dataset.k||""); srEnsure(true); cpPanelOpen({type:"snap",focus:k}); };
ACT.srRef=()=>{ srEnsure(true); ACT.cpRefresh(); };
ACT.srHideR=t=>{ srHide(t.dataset.k); SR.arm=null; SR.last=srAll(); cpPanelDraw(); };
ACT.srArm=t=>{ SR.arm=t.dataset.k; cpPanelDraw(); };
ACT.srDisarm=()=>{ SR.arm=null; cpPanelDraw(); };
ACT.srApply=async t=>{ const k=t.dataset.k, s=SR.last, r=s&&s.recs.find(z=>z.key===k); if(!r||SR.busy[k]) return; SR.busy[k]=1; cpPanelDraw();
  const st=(CP.struct||[]).find(z=>z.platform==="snap"&&String(z.id)===String(r.objId));
  const res=await cpDo({pl:"snap",lvl:r.lvl,id:r.objId,name:r.lvl==="campaign"?r.x.code:r.x.name,field:r.field,bidType:r.field==="bid"?(st&&st.bid_type)||r.x.bt:null,from:r.from,to:r.to});
  delete SR.busy[k]; SR.arm=null;
  toast(res.ok? (res.queued? L("اتبعت — هيتطبق خلال دقيقتين تقريباً","Sent — applied within ~2 minutes") : L("اتطبق على سناب ✓","Applied on Snap ✓")) : L("مااتطبقش: ","Not applied: ")+(res.error||""),!res.ok);
  SR.last=srAll(); cpPanelDraw(); render(); };
ACT.srToggle=t=>{ SR.open[t.dataset.k]=!SR.open[t.dataset.k]; cpPanelDraw(); };
ACT.srSave=async()=>{ const g=id=>{ const e=$("#"+id); return e? e.value : null; }, n=(id,d)=>{ const v=parseFloat(g(id)); return isFinite(v)&&v>0? v : d; };
  const o={stepPct:n("srStep",SR_DEF.stepPct),slow:n("srSlow",SR_DEF.slow),fast:n("srFast",SR_DEF.fast),hi:n("srHi",SR_DEF.hi),cooldown:n("srCool",SR_DEF.cooldown),maxEdits:n("srMax",SR_DEF.maxEdits),season:g("srSea")||"auto",peak:g("srPeak")||"auto",lastTenW:n("srW10",SR_DEF.lastTenW),aggStepPct:n("srAS",SR_DEF.aggStepPct),aggBudUp:n("srAB",SR_DEF.aggBudUp),aggFast:n("srAF",SR_DEF.aggFast),
    ramA:g("srRA")||"",ramB:g("srRB")||"",by:ME.email||"",at:Date.now()};
  Object.keys(SR.cfg||{}).forEach(k=>{ if(/^goal_/.test(k)&&o[k]==null) o[k]=SR.cfg[k]; }); { const gv=parseFloat(g("srGoal")); if(isFinite(gv)&&gv>=0) o["goal_"+cpCid()]=gv; } SR.ram=null; SR.goal=null;
  try{ await RT.set("config/snaprules",o); SR.cfg=o; SR.last=srAll(); toast(L("اتحفظ ✓","Saved ✓")); cpPanelDraw(); }catch(e){ toast((e&&e.message)||String(e),true); } };
function srHTML(p){ srTick(); const s=SR.last, c=srCfg(), sea=srSeason(), H=srHour(), slot=srSlot(sea.k,H.h);
  let b='<div class="sr">';
  /* ١) دلوقتي */
  b+='<div class="sr-now"><div class="sr-nowh"><b>'+esc(sea.name)+(sea.h?" · "+sea.h.d+" "+SR_HM[sea.h.m]:"")+(sea.peak?' <span class="sr-pk">وضع الذروة</span>':"")+"</b><small>الساعة "+esc(H.hm)+" (الرياض)</small></div>"+
    '<div class="sr-slot sr-m-'+slot[2]+'"><b>'+esc(slot[3])+"</b><span>"+esc(slot[4])+"</span></div>";
  if(sea.peak) b+='<details class="sr-peak"'+(SR.open.peak?" open":"")+'><summary data-a="srToggle" data-k="peak">خطوات وضع الذروة</summary><ol>'+SR_PEAK.map(x=>"<li>"+esc(x)+"</li>").join("")+"</ol></details>";
  b+="</div>";
  b+=srGoalHTML(s? s.goal : srGoalState(null), s? s.agg : srAgg());
  /* ٢) حالة الداتا */
  const kz=cpKzState(), fast=cpFast(), upd=fast&&fast.at? cpHM(fast.at) : "";
  b+='<div class="sr-fresh"><span>'+esc("الصرف: "+(upd?"آخر تحديث "+upd:"مش معروف"))+(kz.t?" · "+cpKzHTML():"")+'</span><button class="btn btn-s" data-a="srRef"'+(CP.fbusy?" disabled":"")+">"+esc(CP.fbusy?"بيتحدّث…":"حدّث الأرقام")+"</button></div>";
  if(kz.warn) b+='<div class="sr-alert">التبرعات من خزامى متأخرة — أي قرار على تكلفة التبرع ممكن يكون غلط لحد ما تتحدّث.</div>';
  if(!s){ b+='<div class="sr-empty">'+esc(!(CP.struct||[]).length?"لسه مفيش حالة الحملات — دوس «حدّث الأرقام».":"بيحمّل أرقام النهارده…")+"</div></div>"; return {t:L("مساعد سناب","Snap assistant"),b:b+srRulesHTML(c)}; }
  const act=s.recs.filter(r=>!r.wait), wt=s.recs.filter(r=>r.wait);
  const fk=p.focus||"";
  const inFocus=r=>!fk||(r.lvl+"|"+r.objId)===fk||("cset|"+r.x.cid)===fk||("adset|"+r.x.id)===fk||("campaign|"+r.x.cid)===fk;
  const list=act.filter(inFocus), wlist=wt.filter(inFocus);
  const nBad=list.filter(r=>r.tone==="bad"||r.tone==="warn").length, nGood=list.length-nBad;
  b+='<div class="sr-sum"><span class="sr-sb">'+nBad+" تحذير</span><span class=\"sr-sg\">"+nGood+" اقتراح</span>"+(wlist.length?'<span class="sr-sw">'+wlist.length+" استنى</span>":"")+
    '<small>'+s.items.filter(x=>x.lvl==="adset").length+" Ad set شغال على سناب</small>"+(fk?'<button class="btn btn-s" data-a="srOpen" data-k="">كل الحملات</button>':"")+"</div>";
  if(!list.length&&!wlist.length) b+='<div class="sr-empty">مفيش حاجة محتاجة تتعدّل دلوقتي'+(fk?" في الحملة دي":"")+". كمّل مراقبة كل ٣–٤ ساعات.</div>";
  const card=r=>{ const x=r.x, d=x.d, v=x.v, arm=SR.arm===r.key, busy=SR.busy[r.key];
    const met=[["صرف النهارده",fnum(v.s,0)],["تبرعات",fnum(Math.round(v.o||0),0)],["تكلفة التبرع",d.cpa==null?"—":fnum(d.cpa,0)],["التارجت",x.tgt?fnum(x.tgt,0)+(x.usd?" ($"+Math.round(x.tgt/3.75*100)/100+")":""):(x.bt?"—":"أقل تكلفة")],["البادجت",x.bud?fnum(x.bud,0):(x.cbo?"CBO":"—")],["السرعة",x.speed==null?"—":x.speed.toFixed(2)],["ROAS",d.roas==null?"—":d.roas.toFixed(2)+"x"]];
    return '<div class="sr-card sr-c-'+r.tone+(r.wait?" sr-wait":"")+'"><div class="sr-ch"><b>'+esc(x.code)+"</b>"+(r.lvl==="adset"||x.lvl==="adset"?'<span class="sr-set" title="'+esc(x.name)+'">'+esc(x.name)+"</span>":'<span class="sr-set">CBO · '+(x.nSets||0)+" مجموعات</span>")+
      '<span class="sr-acc">'+(x.usd?"دولار":"ريال")+"</span></div>"+
      '<div class="sr-act"><b>'+esc(srVerb(r))+"</b> "+esc("من "+srMoney(x,r.from)+" لـ "+srMoney(x,r.to))+"</div>"+
      '<div class="sr-why">'+esc(r.why)+"</div>"+
      '<div class="sr-met">'+met.map(m=>"<span><small>"+esc(m[0])+"</small><b>"+esc(m[1])+"</b></span>").join("")+"</div>"+
      (r.wait? '<div class="sr-wt">⏳ '+esc(r.wait)+"</div>" :
       '<div class="sr-btns">'+(arm? '<button class="btn btn-p" data-a="srApply" data-k="'+esc(r.key)+'"'+(busy?" disabled":"")+">"+esc(busy?"بيتطبق…":"أيوه، طبّق على سناب")+'</button><button class="btn btn-s" data-a="srDisarm">لأ</button>'
         : '<button class="btn btn-p" data-a="srArm" data-k="'+esc(r.key)+'">طبّق</button><button class="btn btn-s" data-a="srHideR" data-k="'+esc(r.key)+'">تجاهل النهارده</button>')+"</div>")+"</div>"; };
  const bads=list.filter(r=>r.tone!=="good"), goods=list.filter(r=>r.tone==="good");
  if(bads.length) b+='<div class="sr-sec">تحذيرات — نزّل / اقص</div>'+bads.map(card).join("");
  if(goods.length) b+='<div class="sr-sec">اقتراحات — ارفع / كبّر</div>'+goods.map(card).join("");
  if(wlist.length) b+='<details class="sr-wl"'+(SR.open.wait?" open":"")+'><summary data-a="srToggle" data-k="wait">استنى ('+wlist.length+")</summary>"+wlist.map(card).join("")+"</details>";
  b+="</div>";
  return {t:L("مساعد سناب","Snap assistant"),b:b+srRulesHTML(c)}; }

const srK=v=>v==null?"—":v>=1e6? (Math.round(v/1e5)/10)+" مليون" : v>=1e3? fnum(Math.round(v/1e3),0)+" ألف" : fnum(v,0);
function srGoalHTML(g,agg){ let h="";
  if(agg) h+='<div class="sr-agg"><b>التكبير القوي شغال — وضع الموسم</b><span>خطوة التارجت '+srCfg().aggStepPct+'% · البادجت ×'+srCfg().aggBudUp+' · التكبير من سرعة '+srCfg().aggFast+' · وبيرفع التارجت لحد '+Math.round(srCfg().hi*100)+'% من التارجت طول ما ROAS فوق حد الإنذار. بيتقفل لما تقفل «وضع الموسم» من لوحتي.</span></div>';
  if(!g) return h;
  h+='<div class="sr-goal"><div class="sr-gh"><b>هدف رمضان: '+srK(g.goal)+' ريال تبرعات</b><small>كل المنصات · من خزامى · '+esc(g.a)+' → '+esc(g.b)+"</small></div>";
  if(!g.started) h+='<div class="sr-gl">رمضان يبدأ بعد <b>'+g.daysTo+" يوم</b>. المطلوب في اليوم: حوالي <b>"+srK(g.day1)+"</b> في أول ٢٠ يوم، و<b>"+srK(g.dayLast)+"</b> في العشر الأواخر (المتوسط "+srK(g.avgDay)+").</div>";
  else if(g.loading) h+='<div class="sr-gl">بيحمّل تبرعات رمضان…</div>';
  else { const pc=Math.min(100,g.sum/g.goal*100), on=g.pace==null||g.pace>=1, tone=on?"good":g.pace>=0.9?"warn":"bad";
    h+='<div class="sr-gbar"><i style="width:'+pc.toFixed(1)+'%"></i><em style="inset-inline-start:'+Math.min(100,g.expected/g.goal*100).toFixed(1)+'%"></em></div>'+
      '<div class="sr-gl">اتجمع <b>'+srK(g.sum)+"</b> من "+srK(g.goal)+" ("+pc.toFixed(1)+"%) · المفروض لحد دلوقتي "+srK(g.expected)+' · <b class="sr-t-'+tone+'">'+(g.ended?"رمضان خلص":on?"ماشي على الهدف":"متأخر "+Math.round((1-g.pace)*100)+"%")+"</b></div>";
    if(!g.ended) h+='<div class="sr-gl">المطلوب النهارده (كل المنصات): <b>'+srK(g.needToday)+"</b> · اتجمع لحد دلوقتي "+srK(g.today)+"</div>";
    if(!g.ended&&g.snapSpendNeed!=null){ const want=Math.round(g.snapSpendNeed*1.5);
      h+='<div class="sr-gl">نصيب سناب من التبرعات '+Math.round(g.share*100)+"% → سناب محتاج يجيب النهارده <b>"+srK(g.snapRevNeed)+"</b> ويصرف حوالي <b>"+srK(g.snapSpendNeed)+"</b> (بـ ROAS "+(g.roasUse||0).toFixed(2)+"x). مجموع بادجتات سناب الشغالة "+srK(g.snapBud)+
        (g.snapBud<want? ' — <b class="sr-t-warn">خليه على الأقل '+srK(want)+"</b> (البادجت سقف: 1.5× الصرف المطلوب).":' — كفاية.')+"</div>"; } }
  return h+"</div>"; }
function srRulesHTML(c){ const ed=!isClient(), o=(v,l,cur)=>'<option value="'+v+'"'+(cur===v?" selected":"")+">"+l+"</option>";
  let h='<details class="sr-rules"'+(SR.open.rules?" open":"")+'><summary data-a="srToggle" data-k="rules">القواعد اللي بيشتغل بيها المساعد</summary><div class="sr-rb">'+
  '<p><b>المقاسين:</b> سرعة الصرف = صرف آخر ٣ ساعات ÷ (البادجت × 3/24). لو 1 يبقى ماشي يخلّص البادجت بالظبط، ولو أقل من '+c.slow+' يبقى تقريبًا مش بيصرف. وتكلفة التبرع (من خزامى) ÷ التارجت كوست.</p>'+
  "<ol><li><b>بطيئة ورخيصة</b> (أو لسه مفيش تبرعات): ارفع التارجت خطوة.</li><li><b>سريعة ورخيصة:</b> ضاعف البادجت، وماتلمسش التارجت.</li><li><b>فوق التارجت لحد "+Math.round(c.hi*100)+"%:</b> استنى. لو بتصرف بسرعة، نزّل خطوة.</li><li><b>سريعة وغالية</b> (فوق "+Math.round(c.hi*100)+"%): نزّل التارجت خطوة. لو نزّلته النهارده ولسه غالية، اقسم البادجت على ٢.</li><li><b>بطيئة وغالية:</b> ماترفعش. اقسم البادجت على ٢ أو وقّفها لحد ١٢ بالليل.</li></ol>"+
  "<ul><li><b>الخطوة:</b> حوالي "+c.stepPct+"% من التارجت (في الريال أقل حاجة "+c.minStep+" ريال، وفي الدولار دولار صحيح). خطوة واحدة في المرة.</li><li><b>البادجت سقف:</b> الصبح، لو أقل من 1.5× صرف امبارح وامبارح كان كويس، خليه ضعف صرف امبارح.</li><li><b>ROAS تحت حد الإنذار</b> بتاع العميل = غالية، حتى لو التكلفة قريبة من التارجت.</li><li><b>مفيش تعديل</b> على نفس الحاجة قبل "+c.cooldown+" دقيقة، وبحد أقصى "+c.maxEdits+" تعديلات في اليوم.</li><li><b>الساعة بتفرق:</b> في الساعات الغالية مابيقترحش رفع ولا تكبير.</li><li>احكم على التكلفة من رقم اليوم كله، مش من آخر ساعة. التبرعات بتتسجل متأخرة.</li><li><b>التكبير القوي</b> بيشتغل مع «وضع الموسم» في لوحتي: خطوة التارجت "+c.aggStepPct+"%، البادجت ×"+c.aggBudUp+"، التكبير من سرعة "+c.aggFast+"، ورفع التارجت حتى لو التكلفة لحد "+Math.round(c.hi*100)+"% — بشرط ROAS فوق حد الإنذار.</li><li><b>هدف رمضان:</b> المطلوب النهارده = الباقي من الهدف موزّع على الأيام الباقية (العشر الأواخر وزنها ×"+c.lastTenW+")، وصرف سناب المطلوب = المطلوب × نصيب سناب ÷ ROAS سناب.</li></ul>";
  if(ed) h+='<div class="sr-set-g"><label>الخطوة %<input id="srStep" type="number" step="1" min="2" value="'+c.stepPct+'"></label><label>بطيئة تحت<input id="srSlow" type="number" step="0.05" min="0.05" value="'+c.slow+'"></label><label>سريعة من<input id="srFast" type="number" step="0.05" min="0.1" value="'+c.fast+'"></label><label>غالية فوق (× التارجت)<input id="srHi" type="number" step="0.05" min="1" value="'+c.hi+'"></label><label>استنى بين التعديلات (دقيقة)<input id="srCool" type="number" step="5" min="15" value="'+c.cooldown+'"></label><label>أقصى تعديلات في اليوم<input id="srMax" type="number" step="1" min="1" value="'+c.maxEdits+'"></label>'+
    '<label>الموسم<select id="srSea">'+o("auto","تلقائي (بالهجري)",c.season)+o("ram","رمضان",c.season)+o("hajj","موسم الحج",c.season)+o("norm","يوم عادي",c.season)+"</select></label>"+
    '<label>وضع الذروة<select id="srPeak">'+o("auto","تلقائي (العشر الأواخر / أول ١٠ ذي الحجة)",c.peak)+o("on","شغال",c.peak)+o("off","مقفول",c.peak)+"</select></label>"+
    '<label>هدف رمضان (ريال تبرعات، كل المنصات)<input id="srGoal" type="number" step="100000" min="0" value="'+srGoalCfg()+'"></label><label>وزن العشر الأواخر<input id="srW10" type="number" step="0.1" min="1" value="'+c.lastTenW+'"></label>'+
    '<label>بداية رمضان (اختياري)<input id="srRA" type="date" value="'+esc(c.ramA||"")+'"></label><label>آخر رمضان (اختياري)<input id="srRB" type="date" value="'+esc(c.ramB||"")+'"></label>'+
    '<label>التكبير القوي: خطوة التارجت %<input id="srAS" type="number" step="1" min="2" value="'+c.aggStepPct+'"></label><label>التكبير القوي: البادجت ×<input id="srAB" type="number" step="0.5" min="1.5" value="'+c.aggBudUp+'"></label><label>التكبير القوي: يبدأ من سرعة<input id="srAF" type="number" step="0.05" min="0.1" value="'+c.aggFast+'"></label></div>'+
    '<button class="btn btn-p" data-a="srSave">حفظ الإعدادات</button>';
  return h+"</div></details>"; }
