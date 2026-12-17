-- Run after ai-insights.sql as owner. Provision both login roles separately
-- without superuser, ownership, bypassrls, or membership in business roles.
begin;
set local lock_timeout='3s';
-- Give the worker table access and route reader-initiated reviews through the dedicated function.
grant usage on schema ctnp_ai to ctnp_ai_worker,ctnp_ai_reader;
grant select,insert,update,delete on all tables in schema ctnp_ai to ctnp_ai_worker;
grant execute on function ctnp_ai.request_review(text) to ctnp_ai_reader;
-- Pair the grants with row policies. Only the listed reporting tables receive reader access.
do $$ declare t text; begin
 foreach t in array array['settings','runs','snapshots','events','jobs','requests','insights','history','briefings','wakeups','manual_log'] loop
 execute format('drop policy if exists worker_access on ctnp_ai.%I',t);
 execute format('create policy worker_access on ctnp_ai.%I for all to ctnp_ai_worker using (true) with check (true)',t);
 if t in ('runs','events','jobs','requests','insights','history','briefings') then
 execute format('grant select on ctnp_ai.%I to ctnp_ai_reader',t);
 execute format('drop policy if exists reader_access on ctnp_ai.%I',t);
 execute format('create policy reader_access on ctnp_ai.%I for select to ctnp_ai_reader using (true)',t);
 end if;
 end loop;
end $$;
commit;
