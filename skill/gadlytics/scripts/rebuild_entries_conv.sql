-- Dec 2 2026: صف store فيه كمان bk_orders/bk_revenue (الباك إند) و salla_orders/salla_revenue (سلة) — كروت منفصلة في أداء الحملات. نفس المنطق في الدالة rebuild_entries_dm1n4an.
-- يبني مستندات entries لديمان (dm1n4an) من 27 أغسطس 2026 (أول يوم في الشيت؛ اللي قبله بيفضل زي ما هو) — المصادر حسب محمود (17 نوفمبر 2026):
--  · الصرف والظهور والنقرات: المنصات (ad_daily) — صف لكل حملة.
--  · الطلبات والإيراد والعملاء الجدد: صف واحد «ديمان: النظام + سلة» (platformId store):
--      الأيام اللي فيها سحب من الباك إند (channel backend) = الباك إند + سلة،
--      الأيام القديمة (channel sheet) = الشيت «Dimaan Performance» (إيراده شامل سلة، ومفيهوش عدد طلبات).
--  · التثبيتات والتسجيلات والإضافة للسلة: AppsFlyer إجمالي لكل نظام (channel app, source_raw appsflyer_total) — صف iOS وصف Android.
--  صف كل حملة كمان فيه: plat_orders/plat_revenue (طلبات المنصة نفسها) و af_c_installs/af_c_orders/af_c_revenue (AppsFlyer للحملة، channel af_camp، دولار×3.75) — مش داخلين في orders/revenue.
--  صفوف التطبيق فيها af_orders/af_revenue = إجمالي AppsFlyer كله (مدفوع + عضوي) لكروت «AppsFlyer» فوق.
with ad as (
  select date, platform, coalesce(camp_no, campaign_name) ck, max(campaign_name) cname,
    sum(spend) spend, sum(impressions) impr, sum(coalesce(nullif(link_clicks,0),clicks)) clicks,
    sum(purchases) po, sum(revenue) pr
  from public.ad_daily where client_id='dm1n4an' and level='ad' group by 1,2,3),
afc as (select date, platform, coalesce(camp_no, campaign) ck, max(campaign) cname, sum(installs) inst, sum(purchases) o, sum(revenue) r
  from public.conv_daily where client_id='dm1n4an' and channel='af_camp' and platform is not null group by 1,2,3),
camp as (select coalesce(a.date,f.date) date, coalesce(a.platform,f.platform) platform, coalesce(a.cname,f.cname) cname,
    a.spend, a.impr, a.clicks, a.po, a.pr, f.inst, f.o, f.r
  from ad a full join afc f on f.date=a.date and f.platform=a.platform and f.ck=a.ck),
bk as (select date, sum(purchases) o, sum(revenue) r, sum(new_customers) nc, sum(new_customer_revenue) nr from public.conv_daily where client_id='dm1n4an' and channel='backend' group by 1),
sh as (select date, sum(revenue) r, sum(new_customers) nc, sum(new_customer_revenue) nr from public.conv_daily where client_id='dm1n4an' and channel='sheet' group by 1),
sl as (select date, sum(purchases) o, sum(revenue) r from public.conv_daily where client_id='dm1n4an' and channel='web' group by 1),
store as (
  select coalesce(bk.date, sh.date) date,
    case when bk.date is not null then coalesce(bk.o,0)+coalesce(sl.o,0) end orders,
    case when bk.date is not null then coalesce(bk.r,0)+coalesce(sl.r,0) else sh.r end revenue,
    coalesce(bk.nc, sh.nc) nc, coalesce(bk.nr, sh.nr) nr,
    case when bk.date is not null then bk.o end bko, case when bk.date is not null then bk.r end bkr,
    case when bk.date is not null then coalesce(sl.o,0) end slo, case when bk.date is not null then coalesce(sl.r,0) end slr
  from bk full join sh on sh.date=bk.date left join sl on sl.date=coalesce(bk.date, sh.date)),
app as (select date, os, sum(installs) inst, sum(registrations) regs, sum(add_to_cart) atc, sum(purchases) o, sum(revenue) r
  from public.conv_daily where client_id='dm1n4an' and channel='app' and source_raw='appsflyer_total' group by 1,2),
j as (
  select date, platform pid, coalesce(cname,'—') campaign, jsonb_strip_nulls(jsonb_build_object('spend',round(coalesce(spend,0),2),'impressions',impr,'clicks',clicks,
    'plat_orders',po,'plat_revenue',round(pr,2),'af_c_installs',inst,'af_c_orders',o,'af_c_revenue',round(r,2))) v from camp
  union all
  select date, 'store', 'ديمان: النظام + سلة', jsonb_strip_nulls(jsonb_build_object('orders',orders,'revenue',round(revenue,2),'new_customers',nc,'new_customer_revenue',round(nr,2),
    'bk_orders',bko,'bk_revenue',round(bkr,2),'salla_orders',slo,'salla_revenue',round(slr,2))) from store
  union all
  select date, 'app_'||os, case os when 'ios' then 'التطبيق iOS (AppsFlyer)' else 'التطبيق Android (AppsFlyer)' end,
    jsonb_strip_nulls(jsonb_build_object('installs',inst,'registrations',regs,'add_to_cart',atc,'af_orders',o,'af_revenue',round(r,2))) from app),
docs_new as (
  select date, jsonb_object_agg(pid||'|'||campaign, jsonb_build_object('platformId',pid,'campaign',campaign,
    'snaps', jsonb_build_array(jsonb_build_object(
      'ts', (extract(epoch from ((date::timestamp + interval '23 hours 59 minutes') at time zone 'Asia/Riyadh'))*1000)::bigint, 'v', v)))) as rows
  from (select date, pid, campaign, v from j where date >= date '2026-08-27') x group by date)
insert into public.docs (path, coll, data, updated_at)
select 'entries/dm1n4an__'||to_char(date,'YYYY-MM-DD'), 'entries',
  jsonb_build_object('clientId','dm1n4an','date',to_char(date,'YYYY-MM-DD'),'source','platforms+backend+salla+appsflyer','updatedAt',(extract(epoch from now())*1000)::bigint,'rows',rows), now()
from docs_new
on conflict (path) do update set data = excluded.data, updated_at = now();
