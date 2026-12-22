import { CheckCircle, Circle, CircleNotch } from '@phosphor-icons/react'
import type { MediaProgress } from '../../../lib/recordings'
import { loadingStep } from './loadingStep'

type Props = { kind: 'video' | 'photo'; progress: MediaProgress | null }

export function MediaLoading({ kind, progress }: Props) {
  const s = loadingStep(progress)
  const word = kind === 'video' ? 'video' : 'foto'
  const labels = ['Meminta rekaman ke server', `Mengambil ${word} dari server penyimpanan`, 'Mengirim ke perangkatmu']
  return (
    <div role="status" className="absolute inset-0 flex items-center justify-center bg-black/60 p-3">
      <div className="w-full max-w-72 rounded-md border border-garis bg-malam/90 px-3.5 py-3 text-teks shadow-lg sm:px-4">
        <ol className="space-y-1.5 text-xs sm:text-sm">
          {labels.map((label, i) => {
            const state = i < s.step ? 'done' : i === s.step ? 'current' : 'todo'
            return (
              <li key={label} data-state={state} className={`flex items-start gap-2 ${state === 'todo' ? 'text-teks-redup' : ''}`}>
                {state === 'done' && <CheckCircle size={16} weight="fill" aria-hidden="true" className="mt-px shrink-0 text-lampu" />}
                {state === 'current' && (
                  <CircleNotch size={16} weight="bold" aria-hidden="true" className="mt-px shrink-0 animate-spin text-lampu motion-reduce:animate-none" />
                )}
                {state === 'todo' && <Circle size={16} aria-hidden="true" className="mt-px shrink-0" />}
                <span className="min-w-0">
                  <span className={state === 'current' ? 'font-semibold' : ''}>{label}</span>
                  {state === 'current' && i === 1 && s.telegramPercent !== null && (
                    <span className="font-osd text-lampu"> {s.telegramPercent}%</span>
                  )}
                  {state === 'current' && s.detail && <span className="block text-teks-redup">{s.detail}</span>}
                </span>
              </li>
            )
          })}
        </ol>
        <div
          role="progressbar"
          aria-label={`Memuat ${word}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={s.overall}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"
        >
          <div className="h-full rounded-full bg-lampu transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${s.overall}%` }} />
        </div>
      </div>
    </div>
  )
}
