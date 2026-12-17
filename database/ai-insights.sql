-- Apply once as database owner. Private, no PostgREST exposure.
begin;
set local lock_timeout = '3s';
create schema if not exists ctnp_ai;
revoke all on schema ctnp_ai from public;
set local search_path=ctnp_ai,pg_catalog;
-- Settings describe the metric registry. Runs record each check and its coverage.
create table if not exists settings (
 key text primary key, value jsonb not null, updated_at timestamptz not null default now()
);
create table if not exists runs (
 id uuid primary key, started timestamptz not null, finished timestamptz, reason text not null,
 state text not null, stats jsonb not null default '{}', warnings jsonb not null default '[]'
);
create index if not exists ai_runs_time on runs(started desc);
-- Keep one observation per metric and day so future runs can retrieve a historical baseline.
create table if not exists snapshots (
 metric text not null, day date not null, run_id uuid references runs, observation jsonb not null,
 primary key(metric,day)
);
create index if not exists ai_snapshot_day on snapshots(day);
-- Fingerprints deduplicate events while the evidence preserves what triggered each review.
create table if not exists events (
 id uuid primary key, issue text not null, fingerprint text not null unique,
 detected timestamptz not null, run_id uuid references runs, evidence jsonb not null,
 state text not null, priority int not null
);
create index if not exists ai_events_issue on events(issue,detected desc);
-- A job tracks retry timing and the lease for the current processing attempt.
create table if not exists jobs (
 event_id uuid primary key references events, state text not null check(state in ('pending','processing','failed','completed','superseded')),
 due timestamptz not null, priority int not null, attempts int not null default 0,
 lease uuid, expires timestamptz, error text, finished timestamptz
);
create index if not exists ai_due on jobs(state,due,priority desc);
-- Store the current finding by issue and retain individual published versions in history.
create table if not exists insights (
 issue text primary key, original uuid references events not null, current_event uuid references events not null,
 first_seen timestamptz not null, last_seen timestamptz not null, analyzed timestamptz not null,
 state text not null, priority int not null, previous_priority int, finding jsonb not null
);
create table if not exists history (
 event_id uuid primary key references events, issue text not null references insights, published timestamptz not null, finding jsonb not null
);
create index if not exists ai_history on history(issue,published desc);
-- Save the ranked set together so a dashboard read sees a consistent briefing.
create table if not exists briefings (
 id uuid primary key, published timestamptz not null, reason text not null, body jsonb not null
);
create index if not exists ai_latest on briefings(published desc);
-- Track token reservations and final usage per provider call, including follow-up requests.
create table if not exists requests (
 id uuid primary key, started timestamptz not null, finished timestamptz, model text not null,
 event_ids jsonb not null, state text not null, tokens int not null, cost numeric, error text
);
create index if not exists ai_budget on requests(started desc);
-- Coalesce outstanding wakeups by kind while retaining accepted manual requests for throttling.
create table if not exists wakeups (
 kind text primary key, requested timestamptz not null default now(), actor text
);
create table if not exists manual_log (requested timestamptz primary key default clock_timestamp(), actor text not null);
-- Database throttle shared between all web replicas.
create or replace function ctnp_ai.request_review(actor_hash text) returns boolean language plpgsql security definer set search_path=pg_catalog,ctnp_ai as $$
begin
 perform pg_advisory_xact_lock(98901422);
 if actor_hash !~ '^[a-f0-9]{64}$' or exists(select 1 from manual_log where requested>now()-interval '5 minutes') then return false; end if;
 insert into manual_log(actor) values(actor_hash);
 insert into wakeups(kind,actor) values('manual',actor_hash) on conflict do nothing;
 return true;
end $$;
-- Remove public access and enable row policies before granting the worker and reader roles access.
revoke all on function ctnp_ai.request_review(text) from public;
revoke all on all tables in schema ctnp_ai from public;
do $$ declare t text; begin
 for t in select tablename from pg_tables where schemaname='ctnp_ai' loop
  execute format('alter table ctnp_ai.%I enable row level security',t);
 end loop;
end $$;
commit;
