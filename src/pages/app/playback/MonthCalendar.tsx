import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { useEffect, useRef } from 'react'
import { dateLabel } from '../../../lib/recordings'
import { monthGrid, monthOf, shiftMonth } from '../../../lib/timeline'

type Props = {
  month: string
  selected: string
  today: string
  marked: Set<string>
  onSelect: (date: string) => void
  onMonth: (month: string) => void
}

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, 1)))
}

function weekdayShort(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return WEEKDAYS[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7]
}

const arrow =
  'inline-flex size-11 cursor-pointer items-center justify-center rounded-md text-teks hover:bg-malam hover:text-lampu disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-teks'

/**
 * Kalender yang selalu terbuka. Di layar lebar berupa grid bulan; di HP satu baris tanggal yang digeser,
 * memakai tombol yang sama supaya hanya ada satu daftar tanggal untuk keyboard dan pembaca layar.
 */
export function MonthCalendar({ month, selected, today, marked, onSelect, onMonth }: Props) {
  const label = monthLabel(month)
  const stripRef = useRef<HTMLDivElement>(null)
  const selectedRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const strip = stripRef.current
    const el = selectedRef.current
    if (!strip || !el || strip.scrollWidth <= strip.clientWidth) return
    strip.scrollTo?.({ left: el.offsetLeft - strip.clientWidth / 2 + el.clientWidth / 2 })
  }, [month, selected])

  return (
    <div className="rounded-md border border-garis bg-permukaan p-2">
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Bulan sebelumnya" onClick={() => onMonth(shiftMonth(month, -1))} className={arrow}>
          <CaretLeft size={18} aria-hidden="true" />
        </button>
        <p className="text-base font-semibold capitalize text-teks">{label}</p>
        <button
          type="button"
          aria-label="Bulan berikutnya"
          disabled={month >= monthOf(today)}
          onClick={() => onMonth(shiftMonth(month, 1))}
          className={arrow}
        >
          <CaretRight size={18} aria-hidden="true" />
        </button>
      </div>
      <div aria-hidden="true" className="hidden grid-cols-7 pb-1 pt-2 text-center text-xs text-teks-redup md:grid">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div
        ref={stripRef}
        role="group"
        aria-label={`Kalender ${label}`}
        className="flex snap-x gap-1 overflow-x-auto pb-1 md:grid md:grid-cols-7 md:overflow-visible md:pb-0"
      >
        {monthGrid(month).map((date, i) => {
          if (!date) return <span key={`kosong-${i}`} className="hidden md:block" />
          const isSelected = date === selected
          const hasRecords = marked.has(date)
          return (
            <button
              key={date}
              ref={isSelected ? selectedRef : undefined}
              type="button"
              aria-pressed={isSelected}
              aria-label={`${dateLabel(date)}${hasRecords ? ', ada rekaman' : ''}`}
              disabled={date > today}
              onClick={() => onSelect(date)}
              className={`flex min-h-14 min-w-12 shrink-0 snap-center cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md text-sm md:min-h-11 md:min-w-0 disabled:cursor-not-allowed disabled:opacity-35 ${
                isSelected ? 'bg-lampu font-semibold text-di-lampu' : 'text-teks hover:bg-malam disabled:hover:bg-transparent'
              }`}
            >
              <span className={`text-xs md:hidden ${isSelected ? 'text-di-lampu' : 'text-teks-redup'}`}>{weekdayShort(date)}</span>
              <span className="font-osd">{Number(date.slice(8))}</span>
              <span className={`size-1 rounded-full ${hasRecords ? (isSelected ? 'bg-malam' : 'bg-lampu') : 'bg-transparent'}`} />
            </button>
          )
        })}
      </div>
    </div>
  )
}
