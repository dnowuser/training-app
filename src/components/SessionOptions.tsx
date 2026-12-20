import { useState } from 'react'
import { useNavigate } from 'react-router'
import { moveSession, updateSessionNotes, type DaySession } from '../lib/api'
import { supabase } from '../lib/supabase'
import { MediaGallery } from './MediaGallery'

const field = 'h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 dark:border-neutral-700 dark:bg-neutral-900'

/** Notes, photos and moving the day. Every edit is one-off for this session. */
export function SessionOptions({
  session,
  onChanged,
  onError,
}: {
  session: DaySession
  onChanged: () => void
  onError: (message: string) => void
}) {
  const db = supabase!
  const navigate = useNavigate()
  const [notes, setNotes] = useState(session.notes ?? '')
  const [moveTo, setMoveTo] = useState(session.date)
  const report = (e: unknown) => onError(e instanceof Error ? e.message : String(e))

  async function saveNotes() {
    try {
      await updateSessionNotes(db, session.id, notes.trim())
      onChanged()
    } catch (e) {
      report(e)
    }
  }

  async function move() {
    if (moveTo === session.date) return
    try {
      await moveSession(db, session, moveTo)
      navigate(`/day/${moveTo}`)
    } catch (e) {
      report(e)
    }
  }

  const hasSets = session.status !== 'planned'

  return (
    <details className="mt-6 rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
      <summary className="cursor-pointer font-medium">Notes, photos and moving the day</summary>
      <div className="mt-4 space-y-6">
        <div>
          <label className="block text-sm font-semibold" htmlFor={`notes-${session.id}`}>
            Session notes
          </label>
          <textarea
            id={`notes-${session.id}`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            className="mt-1 w-full rounded-lg border border-neutral-300 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900"
          />
          {notes !== (session.notes ?? '') && (
            <button type="button" onClick={() => void saveNotes()} className="mt-1 rounded-lg bg-emerald-600 px-4 py-2 text-white">
              Save notes
            </button>
          )}
        </div>

        <MediaGallery filter={{ session_id: session.id }} takenOn={session.date} />

        <div>
          <h3 className="text-sm font-semibold">Move this session</h3>
          {hasSets ? (
            <p className="mt-1 text-sm text-neutral-500">Started sessions stay on the day they were done.</p>
          ) : (
            <div className="mt-1 flex gap-2">
              <input type="date" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className={field} />
              <button
                type="button"
                onClick={() => void move()}
                disabled={moveTo === session.date}
                className="rounded-lg bg-neutral-900 px-4 text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900"
              >
                Move
              </button>
            </div>
          )}
        </div>
      </div>
    </details>
  )
}
