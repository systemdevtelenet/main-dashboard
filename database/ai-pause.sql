-- Non-destructive rollback. Stop the worker and unset web configuration first.
begin;
set local lock_timeout='3s';
-- Limit removal to triggers wired to this schema's invalidation function.
do $$ declare t regclass; begin
 for t in select tgrelid::regclass from pg_trigger where tgname='ctnp_ai_invalidate' and tgfoid=to_regprocedure('ctnp_ai.invalidate()') loop
 execute format('drop trigger ctnp_ai_invalidate on %s',t);
 end loop;
end $$;
-- Withdraw schema access while leaving stored observations and history intact.
revoke usage on schema ctnp_ai from ctnp_ai_reader,ctnp_ai_worker;
commit;
