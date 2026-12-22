import type { MediaProgress } from '../../../lib/recordings'

type Step = 0 | 1 | 2

export type LoadingStep = {
  step: Step
  /** Persen unduhan Telegram; null bila server belum tahu ukurannya. */
  telegramPercent: number | null
  detail: string | null
  /** Perkiraan seluruh proses untuk bilah progres, 0-100. */
  overall: number
}

const mb = (bytes: number) => (bytes / 1024 / 1024).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

// Unduhan dari Telegram adalah bagian terlama, jadi mengisi hampir seluruh bilah.
export function loadingStep(p: MediaProgress | null): LoadingStep {
  if (!p || p.state === 'idle') return { step: 0, telegramPercent: null, detail: null, overall: 3 }
  if (p.state === 'ready') return { step: 2, telegramPercent: 100, detail: null, overall: 95 }
  if (p.state === 'queued') return { step: 1, telegramPercent: null, detail: 'Menunggu antrean', overall: 5 }
  if (p.total <= 0) return { step: 1, telegramPercent: null, detail: null, overall: 5 }
  const fraction = Math.min(1, p.received / p.total)
  return {
    step: 1,
    telegramPercent: Math.round(fraction * 100),
    detail: `${mb(p.received)} dari ${mb(p.total)} MB`,
    overall: Math.round(5 + fraction * 85),
  }
}
