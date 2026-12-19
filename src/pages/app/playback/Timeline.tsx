import { MagnifyingGlassMinus, MagnifyingGlassPlus } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { labelColor } from '../../../lib/labels'
import { clock, indicesNear, nearestIndex, ZOOMS } from '../../../lib/timeline'

type Props = {
  /** Detik dalam hari tiap kejadian, urut naik. */
  seconds: number[]
  /** Label tiap kejadian (sejajar dengan seconds), untuk mewarnai penanda. */
  labels?: (string | null)[]
  /** Indeks kejadian yang sedang dipilih, -1 bila belum ada. */
  current: number
  onPick: (index: number) => void
  onCluster: (indices: number[]) => void
}

const DAY = 86400
const CLICK_RADIUS_S = 60
const CLICK_RADIUS_PX = 12
const CLICK_RADIUS_MAX_S = 600 // di HP 12 px setara ~48 menit; dibatasi agar ketukan tidak selalu membuka daftar besar
const CLUSTER_MIN = 4
const BUCKETS = 400 // per rentang terlihat; penanda yang jatuh di satu ember digabung jadi satu garis

const ZOOM_LABEL: Record<number, string> = { 86400: '24 jam', 21600: '6 jam', 3600: '1 jam' }
const TICK_EVERY: Record<number, number> = { 86400: 3 * 3600, 21600: 3600, 3600: 600 }

const zoomBtn =
  'inline-flex size-11 cursor-pointer items-center justify-center rounded-md border border-garis text-teks hover:border-lampu hover:text-lampu active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-garis disabled:hover:text-teks'

export function Timeline({ seconds, labels, current, onPick, onCluster }: Props) {
  const [zoom, setZoom] = useState(0)
  const [dragSec, setDragSec] = useState<number | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const span = ZOOMS[zoom]
  const currentSec = current >= 0 ? seconds[current] : null
  const headSec = dragSec ?? currentSec

  const bars = useMemo(() => {
    const size = span / BUCKETS
    // Per ember: jumlah kejadian dan hitungan tiap label; warna penanda = label terbanyak.
    const buckets = new Map<number, { n: number; byLabel: Map<string, number> }>()
    seconds.forEach((s, i) => {
      const b = Math.floor(s / size)
      const entry = buckets.get(b) ?? { n: 0, byLabel: new Map<string, number>() }
      entry.n += 1
      const key = labels?.[i] ?? ''
      entry.byLabel.set(key, (entry.byLabel.get(key) ?? 0) + 1)
      buckets.set(b, entry)
    })
    const max = Math.max(1, ...[...buckets.values()].map((e) => e.n))
    return [...buckets].map(([b, { n, byLabel }]) => {
      const top = [...byLabel].reduce((a, c) => (c[1] > a[1] ? c : a))[0]
      return {
        left: ((b * size) / DAY) * 100,
        width: (size / DAY) * 100,
        height: 35 + 65 * (n / max),
        label: labels ? top : null,
      }
    })
  }, [seconds, labels, span])

  // Jaga penanda posisi tetap terlihat saat diperbesar atau saat pemutar pindah kejadian.
  useEffect(() => {
    const box = scrollRef.current
    if (!box || currentSec === null || box.scrollWidth <= box.clientWidth) return
    const x = (currentSec / DAY) * box.scrollWidth
    if (x < box.scrollLeft + 24 || x > box.scrollLeft + box.clientWidth - 24) {
      box.scrollTo?.({ left: x - box.clientWidth / 2 })
    }
  }, [currentSec, span])

  function secAt(clientX: number): number {
    const rect = trackRef.current!.getBoundingClientRect()
    return Math.max(0, Math.min(DAY - 1, ((clientX - rect.left) / rect.width) * DAY))
  }

  function handleClick(e: React.MouseEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('[role="slider"]') || seconds.length === 0) return
    const rect = trackRef.current!.getBoundingClientRect()
    const target = secAt(e.clientX)
    const radius = Math.min(CLICK_RADIUS_MAX_S, Math.max(CLICK_RADIUS_S, (CLICK_RADIUS_PX / rect.width) * DAY))
    const near = indicesNear(seconds, target, radius)
    if (near.length >= CLUSTER_MIN) onCluster(near)
    else if (near.length > 0) onPick(near[nearestIndex(near.map((i) => seconds[i]), target)])
    else onPick(nearestIndex(seconds, target))
  }

  function handleKey(e: React.KeyboardEvent) {
    if (seconds.length === 0) return
    const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0
    if (e.key === 'Home') onPick(0)
    else if (e.key === 'End') onPick(seconds.length - 1)
    else if (step) onPick(Math.max(0, Math.min(seconds.length - 1, (current < 0 ? 0 : current) + step)))
    else return
    e.preventDefault()
  }

  const ticks: number[] = []
  for (let t = 0; t <= DAY; t += TICK_EVERY[span]) ticks.push(t)

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-teks-redup">
          <span>Rentang {ZOOM_LABEL[span]}</span>
        </p>
        <div className="flex gap-2">
          <button type="button" aria-label="Perkecil" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)} className={zoomBtn}>
            <MagnifyingGlassMinus size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Perbesar"
            disabled={zoom === ZOOMS.length - 1}
            onClick={() => setZoom(zoom + 1)}
            className={zoomBtn}
          >
            <MagnifyingGlassPlus size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div ref={scrollRef} className="overflow-x-auto rounded-md border border-garis bg-malam">
        {/* overflow-x-clip: area sentuh penanda (44 px) di ujung hari tidak boleh menambah lebar geser. */}
        <div style={{ width: `${(DAY / span) * 100}%` }} className="relative overflow-x-clip">
          <div
            ref={trackRef}
            data-testid="garis-waktu"
            onClick={handleClick}
            className="relative h-14 cursor-pointer touch-pan-x"
          >
            {bars.map((b) => (
              <span
                key={b.left}
                data-bar={b.label ?? ''}
                className={`absolute bottom-0 rounded-t-[1px] opacity-80 ${b.label === null ? 'bg-lampu' : ''}`}
                style={{
                  left: `${b.left}%`,
                  width: `max(2px, ${b.width}%)`,
                  height: `${b.height}%`,
                  ...(b.label !== null && { backgroundColor: labelColor(b.label || null) }),
                }}
              />
            ))}
            {headSec !== null && (
              <div
                role="slider"
                tabIndex={0}
                aria-label="Posisi putar"
                aria-valuemin={0}
                aria-valuemax={DAY - 1}
                aria-valuenow={Math.round(headSec)}
                aria-valuetext={clock(headSec)}
                onKeyDown={handleKey}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture?.(e.pointerId)
                  setDragSec(secAt(e.clientX))
                }}
                onPointerMove={(e) => dragSec !== null && setDragSec(secAt(e.clientX))}
                onPointerUp={(e) => {
                  if (dragSec === null) return
                  setDragSec(null)
                  const i = nearestIndex(seconds, secAt(e.clientX))
                  if (i >= 0) onPick(i)
                }}
                onPointerCancel={() => setDragSec(null)}
                className="absolute inset-y-0 z-10 flex w-11 -translate-x-1/2 cursor-grab touch-none justify-center active:cursor-grabbing"
                style={{ left: `${(headSec / DAY) * 100}%` }}
              >
                <span className="h-full w-0.5 bg-teks" />
                <span className="absolute -top-0 size-2.5 -translate-y-1/2 rotate-45 bg-teks" />
              </div>
            )}
          </div>
          <div aria-hidden="true" className="relative h-6 border-t border-garis">
            {ticks.map((t, i) => (
              <span
                key={t}
                // Di layar sempit hanya tiap label kedua yang tampil supaya jam tidak bertumpuk.
                className={`absolute top-1 -translate-x-1/2 font-osd text-xs text-teks-redup first:translate-x-0 last:-translate-x-full ${i % 2 ? 'max-sm:hidden' : ''}`}
                style={{ left: `${(t / DAY) * 100}%` }}
              >
                {String((t / 3600) | 0).padStart(2, '0')}
                {/* Di layar sempit label per jam cukup "06", bukan "06:00", agar tidak bertumpuk. */}
                <span className={span === 3600 ? '' : 'max-sm:hidden'}>:{String(((t % 3600) / 60) | 0).padStart(2, '0')}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
      {dragSec !== null && (
        <p role="status" className="font-osd text-sm text-teks">
          {clock(dragSec)}
        </p>
      )}
    </div>
  )
}
