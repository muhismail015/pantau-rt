import { apiRequest } from './api'

export type ScanState = 'disconnected' | 'scanning' | 'ready' | 'error'

export type RecordingEvent = {
  at: string
  label: string | null
  /** URL bertanda tangan, berlaku sekitar 15 menit. */
  photo: string | null
  thumb: string | null
  video: string | null
  duration: number | null
}

export type RecordingDay = {
  camera: string
  date: string
  mapped: boolean
  scan: { state: ScanState; backfillDone: boolean }
  events: RecordingEvent[]
}

export type RecordingSummary = {
  connected: boolean
  today: number
  week: number
  latest: { cameraId: string; cameraName: string; at: string; label: string | null; thumb: string | null; date: string }[]
  /** Tujuh tanggal (YYYY-MM-DD), terlama dulu, berakhir hari ini. */
  days: string[]
  /** Hanya kamera yang boleh dilihat; daily sejajar dengan days. */
  cameras: RecordingCameraCount[]
}

export type RecordingCameraCount = { id: string; name: string; today: number; week: number; daily: number[] }

export type AdminRecordingTopic = { id: number; title: string; cameraId: string | null; cameraName: string | null; count: number }

export type AdminRecordings = {
  state: ScanState
  message: string | null
  group: string | null
  count: number
  oldest: string | null
  backfillDone: boolean
  skippedNonBot: number
  topics: AdminRecordingTopic[]
}

export function getRecordings(cameraId: string, date: string): Promise<RecordingDay> {
  const q = new URLSearchParams({ camera: cameraId, date })
  return apiRequest(`/api/recordings?${q}`)
}

export type RecordingDays = { camera: string; month: string; days: string[] }

export function getRecordingDays(cameraId: string, month: string): Promise<RecordingDays> {
  const q = new URLSearchParams({ camera: cameraId, month })
  return apiRequest(`/api/recordings/days?${q}`)
}

export const getRecordingSummary = (): Promise<RecordingSummary> => apiRequest('/api/recordings/summary')

/** Keadaan unduhan media dari Telegram di server (lihat /api/recordings/media/{id}/progress). */
export type MediaProgress = { state: 'idle' | 'queued' | 'downloading' | 'ready'; received: number; total: number }

/** Alamat progres untuk URL media rekaman bertanda tangan; null untuk URL lain. */
export function progressUrl(mediaUrl: string): string | null {
  const m = mediaUrl.match(/^(\/api\/recordings\/media\/\d+)(\?.*)?$/)
  return m ? `${m[1]}/progress${m[2] ?? ''}` : null
}

export const getMediaProgress = (url: string): Promise<MediaProgress> => apiRequest(url)
export const adminRecordings = (): Promise<AdminRecordings> => apiRequest('/api/admin/recordings')

const LABELS: Record<string, string> = {
  person: 'orang',
  car: 'mobil',
  motorcycle: 'motor',
  bicycle: 'sepeda',
  cat: 'kucing',
  dog: 'anjing',
  bird: 'burung',
}

export function labelText(label: string | null): string {
  if (!label) return 'gerakan'
  return LABELS[label] ?? label
}

/** Kunci filter tag di URL. Kejadian tanpa label (tampil "gerakan") memakai kunci "lainnya". */
export const OTHER_LABEL = 'lainnya'

export const labelKey = (label: string | null): string => label ?? OTHER_LABEL

export const labelFromKey = (key: string): string | null => (key === OTHER_LABEL ? null : key)

// hasOwn, bukan `in`: "toString" di URL tidak boleh dianggap label.
export const isKnownLabel = (key: string): boolean => key === OTHER_LABEL || Object.hasOwn(LABELS, key)

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

export function isValidDate(date: string): boolean {
  const m = DATE_RE.exec(date)
  if (!m) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.toISOString().slice(0, 10) === date
}

/** Tanggal YYYY-MM-DD di zona waktu server, supaya "hari ini" sama dengan batas hari di server. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  // en-CA memformat tanggal sebagai YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

// Membuat Intl.DateTimeFormat itu mahal; Playback memformat ratusan kejadian per hari, jadi formatter disimpan per zona.
const clockFormats = new Map<string, Intl.DateTimeFormat>()

/** Jam:menit:detik (angka) sebuah waktu di zona tertentu. */
export function clockParts(iso: string, timeZone: string): [number, number, number] {
  let fmt = clockFormats.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    clockFormats.set(timeZone, fmt)
  }
  const parts = fmt.formatToParts(new Date(iso))
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return [get('hour'), get('minute'), get('second')]
}

/** Jam kejadian gaya teks rekaman CCTV (HH:MM:SS), di zona waktu server. */
export function timeIn(iso: string, timeZone: string): string {
  return clockParts(iso, timeZone).map((n) => String(n).padStart(2, '0')).join(':')
}

let dateFormat: Intl.DateTimeFormat | null = null

export function dateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  dateFormat ??= new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return dateFormat.format(new Date(Date.UTC(y, m - 1, d)))
}
