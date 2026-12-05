import type { ReactNode } from 'react'
import { BACK, FRONT, type Figure } from '../lib/anatomy'

export interface MuscleFill {
  fill: string
  title?: string
}

/**
 * Front and back anatomy figures with every muscle drawn separately and outlined,
 * coloured per muscle (muscle_ref names). Muscles without a fill stay neutral.
 */
/** How the face feels about your training: 0 happy (trained lately) to 3 angry (a week or more off). */
export type Mood = 0 | 1 | 2 | 3

export function AnatomyMap({
  fills,
  label,
  className = 'w-full max-w-sm',
  mood = 0,
  children,
}: {
  fills: Record<string, MuscleFill>
  label: string
  className?: string
  mood?: Mood
  children?: ReactNode
}) {
  return (
    <figure className={className}>
      <svg viewBox="0 0 214 214" role="img" aria-label={label} className="w-full">
        <Body figure={FRONT} fills={fills} dx={2} label="Front" mood={mood} />
        <Body figure={BACK} fills={fills} dx={112} label="Back" />
      </svg>
      {children}
    </figure>
  )
}

function Body({ figure, fills, dx, label, mood = 0 }: { figure: Figure; fills: Record<string, MuscleFill>; dx: number; label: string; mood?: Mood }) {
  const shape = (name: string, d: string, key: string) => {
    const f = fills[name]
    return (
      <path key={key} d={d} fill={f?.fill ?? 'var(--body-muscle)'}>
        <title>{f?.title ?? name}</title>
      </path>
    )
  }
  const muscles = Object.entries(figure.muscles)
  return (
    <g transform={`translate(${dx} 0)`}>
      <g fill="var(--body-fill)" stroke="var(--anatomy-line)" strokeWidth={0.8} strokeLinejoin="round">
        <path d={figure.silhouette} />
        <path d={figure.silhouette} transform="translate(100 0) scale(-1 1)" />
        <circle cx={figure.head.cx} cy={figure.head.cy} r={figure.head.r} />
      </g>
      {figure.face && <Face cx={figure.head.cx} cy={figure.head.cy} r={figure.head.r} mood={mood} />}
      {/* Bold outlines keep every muscle visibly separate. */}
      <g stroke="var(--anatomy-line)" strokeWidth={0.7} strokeLinejoin="round">
        {muscles.map(([name, d]) => shape(name, d, name))}
        <g transform="translate(100 0) scale(-1 1)">{muscles.map(([name, d]) => shape(name, d, name + '-r'))}</g>
        {Object.entries(figure.center ?? {}).map(([name, d]) => shape(name, d, name + '-c'))}
      </g>
      {/* Fibre lines for texture; they don't take taps. */}
      <g fill="none" stroke="var(--anatomy-line)" strokeWidth={0.35} strokeLinecap="round" opacity={0.45} pointerEvents="none">
        <path d={figure.fibers} />
        <path d={figure.fibers} transform="translate(100 0) scale(-1 1)" />
      </g>
      <text x={50} y={210} textAnchor="middle" fontSize={7} fill="var(--chart-ink)">
        {label}
      </text>
    </g>
  )
}

/** A smiley that sours the longer it's been since you trained: smile, flat, frown, then angry brows and a red face. */
function Face({ cx, cy, r, mood }: { cx: number; cy: number; r: number; mood: Mood }) {
  // Mouth: the control point drops from a smile (below the corners) to a frown (above them).
  const curve = [7, 2.5, -1, -2.5][mood]
  const corners = cy + (mood >= 2 ? 4 : 2.5)
  return (
    <g stroke="var(--anatomy-line)" strokeWidth={0.8} strokeLinecap="round" fill="var(--anatomy-line)">
      {mood === 3 && <circle cx={cx} cy={cy} r={r - 0.4} fill="#ef4444" fillOpacity={0.35} stroke="none" />}
      <circle cx={cx - 3.5} cy={cy - 2} r={1.1} stroke="none" />
      <circle cx={cx + 3.5} cy={cy - 2} r={1.1} stroke="none" />
      {mood >= 2 && (
        <path
          d={`M${cx - 5.5} ${cy - 5.5 + (mood === 3 ? -0.5 : 0)} L${cx - 1.8} ${cy - 3.8} M${cx + 5.5} ${cy - 5.5 + (mood === 3 ? -0.5 : 0)} L${cx + 1.8} ${cy - 3.8}`}
          fill="none"
          strokeWidth={mood === 3 ? 1.1 : 0.8}
        />
      )}
      <path d={`M${cx - 4.5} ${corners} Q${cx} ${corners + curve} ${cx + 4.5} ${corners}`} fill="none" />
    </g>
  )
}
