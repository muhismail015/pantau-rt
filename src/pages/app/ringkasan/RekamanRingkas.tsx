import { ImageBroken } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { LabelBadge } from '../../../components/LabelBadge'
import { LazyThumb } from '../../../components/LazyThumb'
import { getRecordingSummary, timeIn, type RecordingSummary } from '../../../lib/recordings'
import { GrafikKejadian } from './GrafikKejadian'

/** Jumlah kejadian, grafik 7 hari, dan foto terbaru dari rekaman. Tidak tampil sebelum rekaman tersambung. */
export function RekamanRingkas({ timeZone }: { timeZone: string }) {
  const [summary, setSummary] = useState<RecordingSummary | null>(null)

  useEffect(() => {
    let alive = true
    // Gagal dimuat: bagian ini dilewati saja, daftar kamera di bawahnya tetap berguna.
    getRecordingSummary().then(
      (s) => alive && setSummary(s),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [])

  if (!summary?.connected) return null

  return (
    <section aria-labelledby="ringkasan-rekaman" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="ringkasan-rekaman" className="text-base font-semibold">
          Rekaman
        </h2>
        <p className="text-sm text-teks-redup">
          {summary.today} kejadian hari ini, {summary.week} dalam 7 hari terakhir
        </p>
      </div>
      <GrafikKejadian days={summary.days ?? []} cameras={summary.cameras ?? []} />
      {summary.latest.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {summary.latest.map((item) => {
            const time = timeIn(item.at, timeZone)
            return (
              <li key={`${item.cameraId}-${item.at}`}>
                <Link
                  to={`/app/playback?kamera=${encodeURIComponent(item.cameraId)}&tanggal=${item.date}`}
                  aria-label={`Buka rekaman ${item.cameraName} ${time}`}
                  className="group block rounded-md"
                >
                  {item.thumb ? (
                    <LazyThumb
                      src={item.thumb}
                      width={320}
                      height={180}
                      className="aspect-video w-full rounded-sm bg-black object-cover group-hover:brightness-110"
                    />
                  ) : (
                    <div className="flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-sm bg-malam text-teks-redup">
                      <ImageBroken size={20} aria-hidden="true" />
                      <span className="text-xs">Tanpa foto</span>
                    </div>
                  )}
                  <p className="mt-1.5 truncate text-sm font-medium text-teks group-hover:text-lampu">{item.cameraName}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-teks-redup">
                    <span className="font-osd">{time}</span>
                    <LabelBadge label={item.label} />
                  </p>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
