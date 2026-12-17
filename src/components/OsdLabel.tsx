import { useEffect, useState } from 'react'
import { formatOsdTime } from '../lib/osd'


type Props = {
  name: string
  /** Waktu tetap (misalnya waktu snapshot). */
  time?: Date
  /** Jam berjalan, untuk video yang sedang diputar. */
  live?: boolean
  className?: string
}

/**
 * Motif identitas Pantau: label bergaya teks yang tertera di rekaman CCTV (design.md §8).
 */
export function OsdLabel({ name, time, live = false, className = '' }: Props) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    if (!live) return
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [live])

  const shown = live ? now : time
  return (
    <span
      className={`inline-flex flex-wrap items-baseline gap-x-2 rounded-sm bg-black/45 px-1 py-px font-osd text-[10px] leading-tight text-white/90 ${className}`}
    >
      <span className="font-medium">{name.toUpperCase()}</span>
      {shown && <time dateTime={shown.toISOString()}>{formatOsdTime(shown)}</time>}
    </span>
  )
}
