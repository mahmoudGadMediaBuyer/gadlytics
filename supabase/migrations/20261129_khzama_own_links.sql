-- Nov 29 2026 — ملبي: only Mahmoud's own Khzama links count: ME/TT/SC (old IG/FB = Meta) + bio / com / DM.
-- 1) normalise codes on every write (titles «Bio», «BIO», «dm» were left unclassified; IG/FB → meta)
create or replace function public.khzama_norm_code() returns trigger language plpgsql as $$
declare t text := lower(btrim(coalesce(new.title,'')));
begin
  if new.client_id = '3sa3k1k' then
    if t = 'bio' then new.code := 'bio'; new.platform := 'bio';
    elsif t in ('com','comment','comments') then new.code := 'com'; new.platform := 'com';
    elsif t = 'dm' then new.code := 'DM'; new.platform := 'DM';
    elsif new.code in ('IG','FB') then new.platform := 'meta';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists khzama_norm_code on public.khzama_link_daily;
create trigger khzama_norm_code before insert or update on public.khzama_link_daily for each row execute function public.khzama_norm_code();
-- 2) rebuild_entries_3sa3k1k adds rows platform bio|com|DM (campaign «رابط البايو» / «روابط الكومنتات» / «روابط الرسايل (DM)», no spend).
--    Full definition: see the deployed function (applied as migration rebuild_entries_3sa3k1k_own_direct_links).
--    Backfilled with select public.rebuild_entries_3sa3k1k('2026-01-01'); backup table bak_entries_3sa3k1k_20261129.
