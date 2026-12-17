-- Run once as a database owner. No row data or identifiers are broadcast.
-- Tables already in supabase_realtime use the app's Postgres Changes listener.
begin;
set local lock_timeout = '3s';
create schema if not exists dashboard_private;
revoke all on schema dashboard_private from public, anon, authenticated;

-- Emit an empty private signal. The browser fetches the authorized report separately.
create or replace function dashboard_private.notify_report_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send('{}'::jsonb, 'refresh', 'ctnp-dashboard-refresh', true);
  return null;
exception when others then
  -- A notification outage must not roll back a workforce write.
  raise warning 'Dashboard refresh signal failed (%)', SQLSTATE;
  return null;
end;
$$;
revoke all on function dashboard_private.notify_report_change() from public, anon, authenticated;

-- Notify once per statement, even when a bulk operation changes many rows.
do $$
declare
  source regclass;
begin
  foreach source in array array[
    'public.attendance_logs'::regclass,
    'public.positions'::regclass,
    'training_hub_system.trainee_enrollments'::regclass,
    'training_hub_system.training_batches'::regclass,
    'operation_system.account_traffic_light_entries'::regclass,
    'operation_system.employee_movement_history'::regclass
  ] loop
    execute format('create or replace trigger ctnp_dashboard_refresh
      after insert or update or delete or truncate on %s
      for each statement execute function dashboard_private.notify_report_change()',source);
  end loop;
end;
$$;
commit;
