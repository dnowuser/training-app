-- A day left open finishes itself just after midnight, even if the app is never
-- opened: finish_open_days does what the Finish button does to the session
-- (done or partial, untouched exercises skipped, times from the logged sets, a
-- changes row by 'app'). The training max change needs the app's progression
-- rules, so the changes row carries details.tm_pending = true and the app applies
-- it the next time it has signal (finishPastDays in src/lib/finish.ts).

create or replace function public.finish_open_days(p_today date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_status text;
  v_first timestamptz;
  v_last timestamptz;
  v_untouched integer;
  v_ladder boolean;
  v_n integer := 0;
begin
  -- Only the last week: older days left open are past logs.
  for r in
    select s.* from public.sessions s
    where s.date < p_today and s.date >= p_today - 7
      and (s.status = 'in_progress'
        or (s.status = 'planned' and exists (
          select 1 from public.session_exercises se join public.sets x on x.session_exercise_id = se.id where se.session_id = s.id)))
  loop
    -- Done when every planned work set of every exercise not skipped is logged or swiped away
    -- (the same rule as sessionComplete in src/lib/finish.ts).
    select case when coalesce(bool_and(ok), true) then 'done' else 'partial' end into v_status
    from (
      select se.skipped or not exists (
        select 1 from generate_series(pl.w + 1, pl.w + pl.n) g(k)
        where not exists (select 1 from public.sets x where x.session_exercise_id = se.id and x.set_number = g.k)
          and not (g.k = any (se.skipped_sets::integer[]))
      ) as ok
      from public.session_exercises se
      join public.exercises e on e.id = se.exercise_id
      cross join lateral (
        select
          case when se.prescription->>'scheme' = 'ladder' then coalesce(jsonb_array_length(se.prescription->'warmups'), 0) else 0 end as w,
          case
            when se.prescription->>'scheme' = 'ladder' then coalesce(jsonb_array_length(se.prescription->'steps'), 0)
            when se.prescription ? 'contacts' then 1
            when se.prescription ? 'minutes' and not se.prescription ? 'sets' then 1
            when se.prescription ? 'sets' then coalesce(
              -- An exercise that practises a feat follows its current ladder step's sets.
              (select case when (se.prescription->>'deload')::boolean then ceil((fs.target->>'sets')::numeric / 2)::integer
                           else (fs.target->>'sets')::integer end
                 from public.feat_steps fs
                where fs.feat_id = e.feat_id and fs.achieved_on is null
                  and jsonb_typeof(fs.target->'sets') = 'number' and jsonb_typeof(fs.target->'reps') = 'number'
                order by fs.step_number limit 1),
              (se.prescription->>'sets')::integer)
            else 0
          end as base
      ) b
      cross join lateral (
        select b.w,
          b.base + case when b.base > 0 and not (se.prescription ? 'minutes' and not se.prescription ? 'sets' and not se.prescription ? 'contacts')
                        then coalesce((se.prescription->>'added_sets')::integer, 0) else 0 end as n
      ) pl
      where se.session_id = r.id
    ) t;

    select min(x.logged_at), max(x.logged_at) into v_first, v_last
    from public.sets x join public.session_exercises se on se.id = x.session_exercise_id
    where se.session_id = r.id;

    select exists (
      select 1 from public.session_exercises se join public.sets x on x.session_exercise_id = se.id
      where se.session_id = r.id and se.prescription->>'scheme' = 'ladder'
    ) into v_ladder;

    update public.session_exercises se set skipped = true
    where se.session_id = r.id and not se.skipped
      and not exists (select 1 from public.sets x where x.session_exercise_id = se.id);
    get diagnostics v_untouched = row_count;

    update public.sessions
    set status = v_status,
        started_at = coalesce(r.started_at, v_first),
        completed_at = coalesce(v_last, r.started_at)
    where id = r.id;

    insert into public.changes (user_id, author, summary, reason, affects_from, details)
    values (r.user_id, 'app', format('%s on %s finished automatically (%s)', r.name, r.date, v_status),
            'The day ended without Finish being tapped.', r.date,
            jsonb_build_object('session_id', r.id, 'status', v_status, 'skipped_exercises', v_untouched, 'tm_pending', v_ladder));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- It works across accounts, so only the scheduled job (and the SQL editor) may run it.
revoke execute on function public.finish_open_days(date) from public, anon, authenticated;

-- Every night at 05:15 UTC (just after midnight in New York), where pg_cron exists.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('finish-open-days', '15 5 * * *',
      $job$select public.finish_open_days((now() at time zone 'America/New_York')::date)$job$);
  end if;
end;
$$;
