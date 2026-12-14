-- Do a different day's workout on one day, without moving any other day.
--
-- use_template_day(session, slot) replaces a planned session's exercises with a
-- fresh copy of another weekday's template, built the way generate_sessions
-- builds days (that session's cycle week, deload and odd/even weeks apply). The
-- session takes the slot's name and day type and becomes customized, so
-- regeneration leaves it alone. Refused once anything is logged on it.

create or replace function public.use_template_day(p_session uuid, p_slot uuid)
returns integer
language plpgsql
as $$
declare
  v_session public.sessions%rowtype;
  v_slot public.template_slots%rowtype;
  v_week smallint;
  v_count integer;
begin
  select * into v_session from public.sessions where id = p_session;
  if not found then
    raise exception 'use_template_day: no such session';
  end if;
  select * into v_slot from public.template_slots where id = p_slot;
  if not found then
    raise exception 'use_template_day: no such template day';
  end if;
  if exists (
    select 1 from public.sets x join public.session_exercises se on se.id = x.session_exercise_id
     where se.session_id = p_session
  ) then
    raise exception 'use_template_day: this day already has logged sets';
  end if;

  v_week := coalesce(v_session.week, 1);

  delete from public.session_exercises where session_id = p_session;

  insert into public.session_exercises
    (user_id, session_id, position, exercise_id, block, prescription, notes, template_item_id)
  select
    v_session.user_id,
    p_session,
    row_number() over (order by ti.position),
    ti.exercise_id,
    ti.block,
    case when v_session.is_deload then public.deload_prescription(ti.block, ti.prescription) else ti.prescription end,
    ti.notes,
    ti.id
  from public.template_items ti
  where ti.slot_id = p_slot
    and (ti.min_week is null or v_week >= ti.min_week)
    and (ti.max_week is null or v_week <= ti.max_week)
    and (
      ti.week_parity is null
      or (ti.week_parity = 'odd' and v_week % 2 = 1)
      or (ti.week_parity = 'even' and v_week % 2 = 0)
    );
  get diagnostics v_count = row_count;

  update public.sessions
     set name = v_slot.name, day_type = v_slot.day_type, customized = true
   where id = p_session;

  return v_count;
end $$;

comment on function public.use_template_day(uuid, uuid) is
  'Replace a session''s exercises with another weekday''s template (its week, deload and parity rules applied); the session becomes customized. Refused once sets are logged.';
