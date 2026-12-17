import { clockParts, type RecordingEvent } from './recordings'

/** Rentang yang terlihat di garis waktu, dalam detik: 24 jam, 6 jam, 1 jam. */
export const ZOOMS = [86400, 21600, 3600] as const

export function secondOfDay(iso: string, timeZone: string): number {
  const [h, m, sec] = clockParts(iso, timeZone)
  return h * 3600 + m * 60 + sec
}

export function chronological(events: RecordingEvent[]): RecordingEvent[] {
  return [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/** `seconds` urut naik. */
export function nearestIndex(seconds: number[], target: number): number {
  let best = -1
  for (let i = 0; i < seconds.length; i++) {
    if (best === -1 || Math.abs(seconds[i] - target) < Math.abs(seconds[best] - target)) best = i
  }
  return best
}

export function indicesNear(seconds: number[], target: number, radius: number): number[] {
  const out: number[] = []
  seconds.forEach((s, i) => {
    if (Math.abs(s - target) <= radius) out.push(i)
  })
  return out
}

export const monthOf = (date: string): string => date.slice(0, 7)

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}

export function monthDates(month: string): string[] {
  const [y, m] = month.split('-').map(Number)
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
}

/** Sel kalender bulan, minggu dimulai Senin; sel di luar bulan bernilai null. */
export function monthGrid(month: string): (string | null)[] {
  const dates = monthDates(month)
  const [y, m] = month.split('-').map(Number)
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...dates]
  while (cells.length % 7) cells.push(null)
  return cells
}

/** Detik dalam hari sebagai HH:MM:SS. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.min(86399, Math.round(sec)))
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}
