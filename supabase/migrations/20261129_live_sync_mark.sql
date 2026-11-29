-- live-push 1.1.0 (Nov 29 2026): the extension reads its sources in parallel, so sys/live_sync is updated with one
-- atomic statement per source instead of read-modify-write in the edge function.
create or replace function public.live_sync_mark(p_source text, p_patch jsonb, p_version text)
returns void language sql security definer set search_path = public as $$
  insert into docs(path, coll, data, updated_at)
  values ('sys/live_sync', 'sys', jsonb_build_object('sources', jsonb_build_object(p_source, p_patch), 'last_at', (extract(epoch from now())*1000)::bigint, 'version', p_version), now())
  on conflict (path) do update set
    data = docs.data
      || jsonb_build_object('sources', coalesce(docs.data->'sources','{}'::jsonb)
           || jsonb_build_object(p_source, coalesce(docs.data->'sources'->p_source,'{}'::jsonb) || p_patch))
      || jsonb_build_object('last_at', (extract(epoch from now())*1000)::bigint, 'version', p_version),
    updated_at = now();
$$;
revoke all on function public.live_sync_mark(text, jsonb, text) from public, anon, authenticated;
