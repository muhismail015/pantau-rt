import { useEffect, useState, type ReactNode } from 'react'
import { getCameraStats, type CameraStats } from '../../../lib/api'

function Tile({ label, value, dot }: { label: string; value: number; dot?: string }) {
  return (
    <div className="rounded-md border border-garis bg-permukaan px-3 py-2.5">
      <dt className="flex items-center gap-2 text-sm text-teks-redup">
        {dot && <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />}
        {label}
      </dt>
      <dd className="mt-1 font-osd text-2xl text-teks">{value}</dd>
    </div>
  )
}

/** Angka semua kamera RT, termasuk yang privat. Bila gagal dimuat, tampilkan fallback. */
export function StatKamera({ fallback }: { fallback: ReactNode }) {
  const [stats, setStats] = useState<CameraStats | null>(null)

  useEffect(() => {
    let alive = true
    getCameraStats().then(
      (s) => alive && setStats(s),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [])

  if (!stats) return fallback

  return (
    <section aria-labelledby="statistik-kamera" className="space-y-2">
      <h2 id="statistik-kamera" className="sr-only">
        Statistik kamera
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Total kamera" value={stats.total} />
        <Tile label="Kamera publik" value={stats.public} />
        <Tile label="Online" value={stats.online} dot="bg-lampu" />
        <Tile label="Offline/error" value={stats.offline} dot="bg-bahaya" />
      </dl>
      {stats.unknown > 0 && <p className="text-sm text-teks-redup">{stats.unknown} kamera belum dicek.</p>}
    </section>
  )
}
