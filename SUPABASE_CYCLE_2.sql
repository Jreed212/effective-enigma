-- Apply to the isolated test project before enabling Cycle 2 cloud sync.
-- Existing Cycle 1 tables are kept intact.
create table public.cycle2_account_state (
  user_id uuid primary key references auth.users(id),
  version bigint not null default 1 check (version > 0),
  state jsonb not null check (jsonb_typeof(state) = 'object')
);
alter table public.cycle2_account_state enable row level security;
grant select, insert, update on public.cycle2_account_state to authenticated;
create policy cycle2_read on public.cycle2_account_state for select to authenticated
  using (user_id = (select auth.uid()));
create policy cycle2_insert on public.cycle2_account_state for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy cycle2_update on public.cycle2_account_state for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Only aggregate training results are shared with current group members.
create schema if not exists strength_cycle_private;
revoke all on schema strength_cycle_private from public;
grant usage on schema strength_cycle_private to authenticated;

create function strength_cycle_private.cycle2_group_results(group_id uuid)
returns table (
  member_id uuid, member_name text, workouts_completed bigint, workouts_partial bigint,
  workouts_skipped bigint, lifts jsonb
)
language sql stable security definer set search_path = ''
as $$
with members as (
  select gm.user_id from public.group_members gm
  where gm.group_id = $1
    and exists (select 1 from public.group_members caller where caller.group_id = $1 and caller.user_id = auth.uid())
), accounts as (
  select m.user_id, state.state
  from members m left join public.cycle2_account_state state using (user_id)
), logs as (
  select a.user_id, log
  from accounts a
  cross join lateral (
    select value from jsonb_array_elements(case when jsonb_typeof(a.state->'logs') = 'array' then a.state->'logs' else '[]' end)
    union all
    select workout.value
    from jsonb_array_elements(case when jsonb_typeof(a.state->'cycles') = 'array' then a.state->'cycles' else '[]' end) cycle
    cross join lateral jsonb_array_elements(case when jsonb_typeof(cycle.value->'logs') = 'array' then cycle.value->'logs' else '[]' end) workout
  ) w(log)
), distinct_logs as (
  select distinct on (user_id,log->>'id') user_id,log
  from logs where log->>'id' is not null and log->>'week' <> '0'
  order by user_id,log->>'id',log->>'updatedAt' desc nulls last
), totals as (
  select user_id,
    count(*) filter (where log->>'completionReason' in ('completed','manual','timeout')) completed,
    count(*) filter (where log->>'completionReason' = 'partial') partial,
    count(*) filter (where log->>'completionReason' = 'skipped') skipped
  from distinct_logs group by user_id
), sets as (
  select l.user_id, item->>'name' as lift, s->>'weight' as weight, s->>'reps' as reps
  from distinct_logs l
  cross join lateral jsonb_array_elements(case when jsonb_typeof(log->'items') = 'array' then log->'items' else '[]' end) item
  cross join lateral jsonb_array_elements(case when jsonb_typeof(item->'sets') = 'array' then item->'sets' else '[]' end) s
  where item->>'name' in ('Back Squat','Bench Press','Trap-Bar Deadlift','Straight-Bar Overhead Press')
    and item->>'skipped' is distinct from 'true'
    and (log->>'format' is distinct from '2' or s->>'done' = 'true')
), best as (
  select user_id,lift,max(case when weight ~ '^[0-9]{1,5}([.][0-9]{1,4})?$' and reps ~ '^(1[0-2]|[1-9])$'
    then weight::numeric * (1 + reps::numeric / 30) end) as e1rm
  from sets group by user_id,lift
), aggregate_lifts as (
  select user_id, jsonb_object_agg(lift, e1rm) filter (where e1rm > 0) as lifts
  from best group by user_id
)
select a.user_id, left(coalesce(nullif(a.state->>'name',''),p.display_name,'Lifter'),80),
  case when a.state is not null then coalesce(t.completed,0)
    else (select count(*) from public.workout_logs w where w.user_id = a.user_id and w.week > 0) end,
  coalesce(t.partial,0), coalesce(t.skipped,0), coalesce(l.lifts,'{}')
from accounts a
left join public.profiles p on p.id = a.user_id
left join totals t on t.user_id = a.user_id
left join aggregate_lifts l on l.user_id = a.user_id;
$$;
revoke all on function strength_cycle_private.cycle2_group_results(uuid) from public;
grant execute on function strength_cycle_private.cycle2_group_results(uuid) to authenticated;

create function public.cycle2_group_results(p_group_id uuid)
returns table (
  member_id uuid, member_name text, workouts_completed bigint, workouts_partial bigint,
  workouts_skipped bigint, lifts jsonb
)
language sql stable security invoker set search_path = ''
as $$ select * from strength_cycle_private.cycle2_group_results(p_group_id) $$;
revoke all on function public.cycle2_group_results(uuid) from public;
grant execute on function public.cycle2_group_results(uuid) to authenticated;

create function strength_cycle_private.create_group(group_name text, code text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  new_group uuid;
begin
  if owner is null or length(trim(group_name)) not between 1 and 80 or upper(code) !~ '^[A-Z0-9]{6}$' then
    raise exception 'Invalid group name or code';
  end if;
  insert into public.training_groups(name,join_code,owner_id)
    values (trim(group_name),upper(code),owner) returning id into new_group;
  insert into public.group_members(group_id,user_id,role) values (new_group,owner,'owner');
  return new_group;
end
$$;
revoke all on function strength_cycle_private.create_group(text,text) from public;
grant execute on function strength_cycle_private.create_group(text,text) to authenticated;
create function public.cycle2_create_group(p_name text,p_code text)
returns uuid language sql security invoker set search_path = ''
as $$ select strength_cycle_private.create_group(p_name,p_code) $$;
revoke all on function public.cycle2_create_group(text,text) from public;
grant execute on function public.cycle2_create_group(text,text) to authenticated;

create function strength_cycle_private.leave_group(target_group uuid)
returns void language sql security definer set search_path = ''
as $$ delete from public.group_members where group_id = target_group and user_id = auth.uid() $$;
revoke all on function strength_cycle_private.leave_group(uuid) from public;
grant execute on function strength_cycle_private.leave_group(uuid) to authenticated;
create function public.cycle2_leave_group(p_group_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select strength_cycle_private.leave_group(p_group_id) $$;
revoke all on function public.cycle2_leave_group(uuid) from public;
grant execute on function public.cycle2_leave_group(uuid) to authenticated;
