import { describe, expect, it } from 'vitest'
import { sessionComplete } from './finish'

const ladder = { scheme: 'ladder' as const, warmups: [{ pct: 50, reps: 10 }], steps: [{ pct: 80, reps: 5 }, { pct: 90, reps: 1 }], rest_s: 180 }
const item = (id: string, extra: object = {}) => ({ id, exercise_id: 'e-' + id, skipped: false, skipped_sets: [], prescription: { sets: 2, reps: 8 }, ...extra })
const set = (id: string, n: number) => ({ session_exercise_id: id, set_number: n })

describe('sessionComplete', () => {
  it('is complete when every work set is logged or skipped, warm-ups aside', () => {
    const items = [item('a'), item('b', { prescription: ladder, skipped_sets: [3] })]
    // Ladder: set 1 is the warm-up, 2 and 3 are work sets.
    expect(sessionComplete(items, [set('a', 1), set('a', 2), set('b', 2)], new Map([['e-b', 200]]))).toBe(true)
  })

  it('is partial when a work set is missing', () => {
    expect(sessionComplete([item('a')], [set('a', 1)], new Map())).toBe(false)
  })

  it('ignores skipped exercises', () => {
    expect(sessionComplete([item('a'), item('b', { skipped: true })], [set('a', 1), set('a', 2)], new Map())).toBe(true)
  })
})
