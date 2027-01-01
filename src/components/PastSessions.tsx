import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { formatShort } from '../lib/dates'
import { describeSets, type PastSession } from '../lib/progression'
import type { Exercise } from '../lib/types'

/** What you did the last few times: one line per day, every work set. */
export function PastSessions({ history, limit }: { history: PastSession[]; limit: number }) {
  const shown = history.filter((h) => h.sets.some((s) => !s.is_warmup)).slice(0, limit)
  if (!shown.length) return <p className="text-sm text-neutral-500">Nothing logged yet.</p>
  const work = shown.flatMap((h) => h.sets.filter((s) => !s.is_warmup))
  const hasLoad = work.some((s) => s.load_lb != null && s.reps != null)
  const hasRpe = work.some((s) => s.rpe != null)
  return (
    <div>
      <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
        {shown.map((h) => (
          <li key={h.date} className="flex gap-3 py-2 text-sm">
            <Link to={`/day/${h.date}`} className="w-14 shrink-0 text-neutral-500">
              {formatShort(h.date)}
            </Link>
            <span className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1 tabular-nums">
              {describeSets(h).map((text, i) => {
                const [value, rpe] = text.split(' @')
                return (
                  <span key={i} className="whitespace-nowrap">
                    {value}
                    {rpe && <span className="text-neutral-500"> @{rpe}</span>}
                  </span>
                )
              })}
            </span>
          </li>
        ))}
      </ul>
      {(hasLoad || hasRpe) && (
        <p className="mt-1 text-xs text-neutral-500">{[hasLoad && 'lb × reps', hasRpe && '@ RPE'].filter(Boolean).join(' ')}</p>
      )}
    </div>
  )
}

/** Slides up over the workout: an exercise's past sessions, with how to do it folded underneath. */
export function HistorySheet({ exercise, history, onClose }: { exercise: Exercise; history: PastSession[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    // Keep the workout behind it from scrolling.
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = before
    }
  }, [])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      aria-label={`${exercise.name} history`}
      className="mx-auto mt-auto mb-0 w-full max-w-lg rounded-t-3xl bg-white p-0 text-neutral-900 backdrop:bg-black/60 dark:bg-neutral-900 dark:text-neutral-100"
    >
      <div className="max-h-[75dvh] overflow-y-auto overscroll-contain px-5 pt-5" style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{exercise.name}</h2>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="Close"
            className="-mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-2xl text-neutral-500"
          >
            ×
          </button>
        </div>
        <PastSessions history={history} limit={12} />
        {exercise.cues && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer py-2 text-neutral-500">How to do it</summary>
            <p className="text-neutral-700 dark:text-neutral-300">{exercise.cues}</p>
          </details>
        )}
      </div>
    </dialog>
  )
}
