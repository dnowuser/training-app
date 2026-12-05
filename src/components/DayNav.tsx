import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { addDays, formatDay, localISODate } from '../lib/dates'

/**
 * The ‹ date › bar for Today and Day detail, with "Back to today" on any other day.
 * No swiping between days: it was too easy to change day by accident.
 */
export function DayNav({ date, children }: { date: string; children: ReactNode }) {
  const today = localISODate()
  const href = (d: string) => (d === today ? '/' : `/day/${d}`)
  return (
    <div>
      <div className="flex items-center justify-between">
        <Link to={href(addDays(date, -1))} className="-ml-3 px-4 py-2 text-2xl" aria-label="Previous day">
          ‹
        </Link>
        <div className="text-center">
          <p className="font-medium">{formatDay(date)}</p>
          {date === today ? (
            <p className="text-xs text-neutral-500">Today</p>
          ) : (
            <Link to="/" className="text-xs text-emerald-700 underline dark:text-emerald-400">
              Back to today
            </Link>
          )}
        </div>
        <Link to={href(addDays(date, 1))} className="-mr-3 px-4 py-2 text-2xl" aria-label="Next day">
          ›
        </Link>
      </div>
      {children}
    </div>
  )
}
