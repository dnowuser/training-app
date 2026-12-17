import type { SupabaseClient } from '@supabase/supabase-js'
import { check, loadDay, recordTrainingMax, type Day, type DayExercise } from './api'
import { isTimedBlock } from './logging'
import type { LoggedSet } from './types'
import { addDays } from './dates'
import { plannedSets } from './prescription'
import { topPlannedSet, trainingMaxUpdate } from './progression'

/** Saved on the server: not still sending or waiting in the offline queue. */
const isSaved = (id: string) => !id.startsWith('pending-') && !id.startsWith('queued-')

/**
 * After a heavy ladder session, move each lift's training max by how its top
 * set went (see trainingMaxUpdate). Takes effect from the next day so that day's
 * loads don't shift; running it again for the same session doesn't move it twice.
 * Returns a line per lift for the screen.
 */
export async function applyTrainingMaxes(db: SupabaseClient, day: Day, sessionId: string): Promise<string[]> {
  const session = day.sessions.find((s) => s.id === sessionId)
  if (!session) return []
  const notes: string[] = []
  for (const item of day.exercises.filter((e) => e.session_id === sessionId)) {
    if (item.prescription.scheme !== 'ladder' || item.skipped) continue
    const tm = day.trainingMaxes.get(item.exercise_id)
    if (!tm) continue
    const top = topPlannedSet(plannedSets(item.prescription, tm))
    if (!top) continue // light day (no 96% single): the training max stays put
    const logged = day.sets.find((s) => s.session_exercise_id === item.id && s.set_number === top.setNumber && isSaved(s.id))
    const update = trainingMaxUpdate(tm, item.exercise.slug, logged, top.reps ?? 1, session.is_deload)
    const name = item.exercise.name
    if (!update) {
      notes.push(`${name}: training max stays ${tm} lb${logged?.rpe ? ` (top set RPE ${logged.rpe})` : ''}.`)
      continue
    }
    const saved = await recordTrainingMax(db, item.exercise, update.to, addDays(session.date, 1), `Auto: ${update.reason}`)
    notes.push(
      saved
        ? `${name}: training max ${update.from} → ${update.to} lb next time (${update.reason}).`
        : `${name}: training max already updated for this session.`,
    )
  }
  return notes
}

/** For a session finished offline: load its day fresh and apply the training max change. */
export async function applyTrainingMaxesLater(db: SupabaseClient, date: string, sessionId: string): Promise<void> {
  await applyTrainingMaxes(db, await loadDay(db, date), sessionId)
}

/**
 * Whether a session's work is all in: every planned work set (warm-ups don't count)
 * is logged or skipped, on every exercise that isn't skipped. A timed block is one set.
 */
export function sessionComplete(
  items: Pick<DayExercise, 'id' | 'skipped' | 'skipped_sets' | 'prescription' | 'exercise_id'>[],
  sets: Pick<LoggedSet, 'session_exercise_id' | 'set_number'>[],
  trainingMaxes: Map<string, number>,
): boolean {
  return items.every((item) => {
    if (item.skipped) return true
    const planned = isTimedBlock(item.prescription)
      ? [1]
      : plannedSets(item.prescription, trainingMaxes.get(item.exercise_id))
          .filter((p) => !p.isWarmup)
          .map((p) => p.setNumber)
    const done = new Set([...sets.filter((s) => s.session_exercise_id === item.id).map((s) => s.set_number), ...(item.skipped_sets ?? [])])
    return planned.every((n) => done.has(n))
  })
}

/**
 * Finish a past day that was left open, as the Finish button would: done or partial,
 * untouched exercises skipped, the training max moved by the top sets. Times come
 * from the logged sets. Written to the change log as the app's doing.
 */
async function finishLeftOpen(db: SupabaseClient, date: string, sessionId: string): Promise<void> {
  const day = await loadDay(db, date)
  const session = day.sessions.find((s) => s.id === sessionId)
  if (!session || session.status === 'done' || session.status === 'partial') return
  const items = day.exercises.filter((e) => e.session_id === sessionId)
  const sets = day.sets.filter((s) => items.some((i) => i.id === s.session_exercise_id))
  const untouched = items.filter((i) => !i.skipped && !sets.some((s) => s.session_exercise_id === i.id))
  const status = sessionComplete(items, sets, day.trainingMaxes) ? 'done' : 'partial'
  const times = sets.map((s) => s.logged_at).filter(Boolean).sort()
  for (const i of untouched) check(await db.from('session_exercises').update({ skipped: true }).eq('id', i.id))
  check(
    await db
      .from('sessions')
      .update({ status, started_at: session.started_at ?? times[0] ?? null, completed_at: times.at(-1) ?? session.started_at ?? null })
      .eq('id', sessionId),
  )
  await applyTrainingMaxes(db, { ...day, exercises: day.exercises.filter((e) => !untouched.some((u) => u.id === e.id)) }, sessionId)
  check(
    await db.from('changes').insert({
      author: 'app',
      summary: `${session.name} on ${date} finished automatically (${status})`,
      reason: 'The day ended without Finish being tapped.',
      affects_from: date,
      details: { session_id: sessionId, status, skipped_exercises: untouched.length },
    }),
  )
}

/**
 * Days in the past week that were started, or have sets logged, but never finished
 * get finished, and days the database finished overnight get their training max
 * moved. Runs once a day when the app has signal (SyncBanner), after anything saved
 * on the phone has been sent. Returns how many days it handled.
 */
export async function finishPastDays(db: SupabaseClient, today: string): Promise<number> {
  // Only the last week: older days left open are past logs, changed only when Wayson asks.
  const since = addDays(today, -7)
  const [started, logged] = await Promise.all([
    db.from('sessions').select('id, date').eq('status', 'in_progress').lt('date', today).gte('date', since),
    db.from('sessions').select('id, date, session_exercises!inner(sets!inner(id))').eq('status', 'planned').lt('date', today).gte('date', since),
  ])
  const open = new Map<string, string>()
  for (const s of [...check<{ id: string; date: string }[]>(started), ...check<{ id: string; date: string }[]>(logged)]) open.set(s.id, s.date)
  for (const [id, date] of open) await finishLeftOpen(db, date, id)
  // Days the database finished overnight (finish_open_days) still need their training max moved.
  const pending = check<{ id: string; affects_from: string; details: Record<string, unknown> }[]>(
    await db.from('changes').select('id, affects_from, details').eq('author', 'app').eq('details->>tm_pending', 'true').gte('affects_from', since),
  )
  for (const c of pending) {
    await applyTrainingMaxesLater(db, c.affects_from, String(c.details.session_id))
    check(await db.from('changes').update({ details: { ...c.details, tm_pending: false } }).eq('id', c.id))
  }
  return open.size + pending.length
}
