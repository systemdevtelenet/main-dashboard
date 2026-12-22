-- Optional, separate approval. Only enqueue invalidations; never block a write on a failed enqueue.
begin;
set local lock_timeout='3s';
-- Coalesce source writes under a single change key until the worker consumes the wakeup.
create or replace function ctnp_ai.invalidate() returns trigger language plpgsql security definer set search_path=pg_catalog,ctnp_ai as $$
begin
 insert into wakeups(kind) values('change') on conflict do nothing;
 return null;
exception when others then return null;
end $$;
revoke all on function ctnp_ai.invalidate() from public;
-- Install one statement trigger per available source, skipping tables absent from this deployment.
do $$ declare t text; begin
 foreach t in array array['public.employees','public.statuses','public.positions','public.roles','public.employee_separation_history','public.employee_assignments','public.accounts','public.attendance_logs','public.employee_work_schedules','operation_system.employee_movement_history','operation_system.account_traffic_light_entries','qa_system.evaluations','training_hub_system.trainee_enrollments','training_hub_system.training_batches','training_hub_system.trainee_attendance','training_hub_system.training_sessions','training_hub_system.trainee_assessments'] loop
 if to_regclass(t) is not null then
 execute format('create or replace trigger ctnp_ai_invalidate after insert or update or delete or truncate on %s for each statement execute function ctnp_ai.invalidate()',to_regclass(t));
 end if;
 end loop;
end $$;
commit;
