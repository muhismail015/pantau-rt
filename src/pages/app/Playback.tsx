import { CaretLeft, CaretRight, FilmStrip, ImageBroken, VideoCamera, X } from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { StateMessage } from '../../components/StateMessage'
import { MediaBadge } from '../../components/MediaBadge'
import { useScrollLock } from '../../lib/useScrollLock'
import { LabelBadge } from '../../components/LabelBadge'
import { LazyThumb } from '../../components/LazyThumb'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { ApiError } from '../../lib/api'
import {
  dateLabel,
  getRecordingDays,
  getRecordings,
  isKnownLabel,
  isValidDate,
  labelKey,
  labelText,
  shiftDate,
  timeIn,
  todayIn,
  type RecordingDay,
  type RecordingEvent,
} from '../../lib/recordings'
import { chronological, monthOf, secondOfDay } from '../../lib/timeline'
import type { Loadable } from '../../lib/useApi'
import { useAppData } from './context'
import { emptyCameras } from './copy'
import { LabelFilter } from './playback/LabelFilter'
import { MonthCalendar } from './playback/MonthCalendar'
import { Player } from './playback/Player'
import { Timeline } from './playback/Timeline'

const PAGE = 50
const SCAN_NOTICE = 'Riwayat grup sedang dipindai, rekaman lama muncul bertahap.'

const navBtn =
  'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-garis text-teks hover:border-lampu active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-garis'

/** Identitas kejadian: jam saja bisa kembar, jadi ikut path media (tanpa tanda tangan yang berganti). */
const eventId = (e: RecordingEvent) => `${e.at}|${(e.video ?? e.photo ?? '').split('?')[0]}`

const toError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(0, 'Server Pantau tidak terjangkau'))

// Hasil disimpan bersama kunci permintaannya: saat kamera atau tanggal berganti, kunci lama tidak cocok
// dan halaman langsung menampilkan "memuat" tanpa mengosongkan state di dalam effect.
function useRecordings(cameraId: string | null, date: string) {
  const [nonce, setNonce] = useState(0)
  const key = `${cameraId}|${date}|${nonce}`
  const [result, setResult] = useState<{ key: string; value: Loadable<RecordingDay> } | null>(null)

  useEffect(() => {
    if (!cameraId) return
    let alive = true
    getRecordings(cameraId, date).then(
      (data) => alive && setResult({ key, value: { state: 'ready', data } }),
      (e) => alive && setResult({ key, value: { state: 'error', error: toError(e) } }),
    )
    return () => {
      alive = false
    }
  }, [cameraId, date, key])

  /** Ambil ulang tanpa layar "memuat": dipakai saat URL media kedaluwarsa di tengah pemutaran. */
  const refresh = useCallback(async (): Promise<RecordingDay | null> => {
    if (!cameraId) return null
    try {
      const data = await getRecordings(cameraId, date)
      // Jangan timpa hasil kamera/tanggal lain yang sudah dimuat sementara permintaan ini berjalan.
      setResult((prev) => (prev && prev.key !== key ? prev : { key, value: { state: 'ready', data } }))
      return data
    } catch {
      return null
    }
  }, [cameraId, date, key])

  const value: Loadable<RecordingDay> = result?.key === key ? result.value : { state: 'loading' }
  return { value, reload: () => setNonce((n) => n + 1), refresh }
}

/** `ready`: daftar hari yang dibuka sudah dimuat. Penanda kalender menunggu agar tidak berebut server dengan daftar itu. */
function useMarkedDays(cameraId: string | null, month: string, ready: boolean) {
  const key = `${cameraId}|${month}`
  const [result, setResult] = useState<{ key: string; days: Set<string> } | null>(null)
  const requested = useRef<string | null>(null)
  useEffect(() => {
    if (!cameraId || !ready || requested.current === key) return
    requested.current = key
    let alive = true
    let done = false
    getRecordingDays(cameraId, month).then(
      (r) => {
        done = true
        if (alive) setResult({ key, days: new Set(r.days) })
      },
      () => {
        done = true
        if (alive) setResult({ key, days: new Set() })
      },
    )
    return () => {
      alive = false
      // Dibatalkan sebelum selesai: izinkan diambil lagi nanti.
      if (!done) requested.current = null
    }
  }, [cameraId, month, key, ready])
  return result?.key === key ? result.days : new Set<string>()
}

type EventRowProps = { event: RecordingEvent; tz: string; active: boolean; onPick: () => void; card?: boolean }

function EventRow({ event, tz, active, onPick, card = false }: EventRowProps) {
  const time = timeIn(event.at, tz)
  const shape = card
    ? `h-full rounded-md border p-2 ${active ? 'border-lampu bg-permukaan' : 'border-garis hover:border-teks-redup'}`
    : `px-2 py-2.5 ${active ? 'bg-permukaan' : ''}`
  return (
    <li>
      <button
        type="button"
        aria-label={`Putar ${time}, ${labelText(event.label)}`}
        aria-current={active ? 'true' : undefined}
        onClick={onPick}
        className={`flex w-full cursor-pointer items-center gap-3 text-left hover:bg-permukaan ${shape}`}
      >
        {event.thumb ? (
          <LazyThumb src={event.thumb} width={160} height={90} className="aspect-video w-24 shrink-0 rounded-sm bg-black object-cover sm:w-32" />
        ) : (
          <span className="flex aspect-video w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-sm bg-malam text-teks-redup sm:w-32">
            <ImageBroken size={18} aria-hidden="true" />
            <span className="text-xs">Tanpa foto</span>
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className={`block font-osd text-base ${active ? 'text-lampu' : 'text-teks'}`}>{time}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-teks-redup">
            <LabelBadge label={event.label} />
            <MediaBadge video={Boolean(event.video)} duration={event.duration} />
          </span>
        </span>
      </button>
    </li>
  )
}

function ClusterDialog({ events, tz, onPick, onClose }: { events: RecordingEvent[]; tz: string; onPick: (e: RecordingEvent) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useScrollLock()
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  const title = `${events.length} kejadian sekitar ${timeIn(events[0].at, tz)}`
  return (
    <dialog
      ref={ref}
      aria-label={title}
      // Klik di luar kotak (di latar) menutup daftar.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      // Kotak tidak ikut bergulir; hanya daftar di bawah judul yang bergulir.
      className="m-auto max-h-[80dvh] w-[min(calc(100%-1.5rem),32rem)] flex-col overflow-hidden rounded-md border border-garis bg-permukaan p-0 text-teks backdrop:bg-black/70 open:flex"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-garis px-4 py-2">
        <h2 className="text-base font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm text-teks-redup hover:text-teks">
          <X size={18} aria-hidden="true" />
          Tutup
        </button>
      </div>
      <ul className="scroll-tipis min-h-0 flex-1 divide-y divide-garis overflow-y-auto overscroll-contain">
        {events.map((e) => (
          <EventRow key={eventId(e)} event={e} tz={tz} active={false} onPick={() => onPick(e)} />
        ))}
      </ul>
    </dialog>
  )
}

export default function Playback() {
  const { config, cameras } = useAppData()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tz = config.timezone
  const today = todayIn(tz)
  const list = cameras.state === 'ready' ? cameras.data : []
  const camera = list.find((c) => c.id === params.get('kamera')) ?? list[0] ?? null
  const rawDate = params.get('tanggal') ?? ''
  const date = isValidDate(rawDate) && rawDate <= today ? rawDate : today
  const { value, reload, refresh } = useRecordings(camera?.id ?? null, date)
  const listKey = `${camera?.id}|${date}`
  const isAdmin = config.viewer?.role === 'admin'

  const [calMonth, setCalMonth] = useState({ key: listKey, month: monthOf(date) })
  const month = calMonth.key === listKey ? calMonth.month : monthOf(date)
  const marked = useMarkedDays(camera?.id ?? null, month, value.state !== 'loading')

  const labelParam = params.get('label') ?? ''

  function go(next: { kamera?: string; tanggal?: string; label?: string }) {
    const label = next.label ?? labelParam
    setParams(
      { kamera: next.kamera ?? camera?.id ?? '', tanggal: next.tanggal ?? date, ...(label ? { label } : {}) },
      { replace: true },
    )
  }

  return (
    <section className="space-y-5">
      <div className="space-y-3">
        <h1 className="text-xl font-bold tracking-tight md:text-2xl">Playback</h1>
        {camera && (
          // Di HP chip digeser ke samping, tidak turun baris.
          <div role="group" aria-label="Kamera" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {list.map((c) => {
              const on = c.id === camera.id
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => !on && go({ kamera: c.id })}
                  className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-md border px-3.5 text-sm font-semibold transition-colors active:translate-y-px ${
                    on ? 'border-lampu bg-lampu text-di-lampu' : 'border-garis text-teks hover:border-lampu hover:text-lampu'
                  }`}
                >
                  <VideoCamera size={16} weight={on ? 'fill' : 'regular'} aria-hidden="true" className="shrink-0" />
                  {c.name}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {cameras.state === 'loading' && <LoadingSkeleton variant="playback" label="Memuat daftar kamera" />}
      {cameras.state === 'error' && (
        <StateMessage
          kind="error"
          title={cameras.error.message}
          detail="Daftar kamera belum bisa diambil dari server."
          action={{ label: 'Coba lagi', onClick: cameras.reload }}
        />
      )}
      {cameras.state === 'ready' && list.length === 0 && <StateMessage kind="empty" {...emptyCameras(config.viewer)} />}

      {camera && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <div className="min-w-0 lg:sticky lg:top-20 lg:order-2">
            <MonthCalendar
              month={month}
              selected={date}
              today={today}
              marked={marked}
              onSelect={(d) => go({ tanggal: d })}
              onMonth={(m) => setCalMonth({ key: listKey, month: m })}
            />
          </div>
          <div className="min-w-0 space-y-4 lg:order-1">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold">{dateLabel(date)}</h2>
              {/* Di HP baris tanggal di atas sudah menggantikan tombol ini. */}
              <div className="hidden gap-2 sm:flex">
                <button type="button" aria-label="Hari sebelumnya" onClick={() => go({ tanggal: shiftDate(date, -1) })} className={navBtn}>
                  <CaretLeft size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Hari berikutnya"
                  disabled={date >= today}
                  onClick={() => go({ tanggal: shiftDate(date, 1) })}
                  className={navBtn}
                >
                  <CaretRight size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            {value.state === 'loading' && <LoadingSkeleton variant="playback" label="Memuat rekaman" />}
            {value.state === 'error' && (
              <StateMessage
                kind="error"
                title={value.error.message}
                detail="Daftar rekaman belum bisa diambil dari server."
                action={{ label: 'Coba lagi', onClick: reload }}
              />
            )}
            {value.state === 'ready' && (
              <Day
                key={listKey}
                data={value.data}
                cameraName={camera.name}
                isAdmin={isAdmin}
                tz={tz}
                labelParam={labelParam}
                onLabels={(keys) => go({ label: keys.join(',') })}
                onReload={reload}
                onRefresh={refresh}
                onKelola={(path) => navigate(path)}
              />
            )}
          </div>
        </div>
      )}
    </section>
  )
}

type DayProps = {
  data: RecordingDay
  cameraName: string
  isAdmin: boolean
  tz: string
  /** Isi mentah ?label= (kunci dipisah koma). */
  labelParam: string
  onLabels: (keys: string[]) => void
  onReload: () => void
  onRefresh: () => Promise<RecordingDay | null>
  onKelola: (path: string) => void
}

/** Satu hari rekaman. Dipasang ulang per kamera+tanggal, jadi pilihan kejadian dan halaman daftar mulai bersih. */
function Day({ data, cameraName, isAdmin, tz, labelParam, onLabels, onReload, onRefresh, onKelola }: DayProps) {
  const scanning = data.scan.state === 'scanning' && !data.scan.backfillDone
  const { events } = data

  const { options, selected } = useMemo(() => {
    const counts = new Map<string, number>()
    for (const e of events) counts.set(labelKey(e.label), (counts.get(labelKey(e.label)) ?? 0) + 1)
    const picked = [...new Set(labelParam.split(',').filter((k) => k && (counts.has(k) || isKnownLabel(k))))]
    // Tag terpilih yang tidak ada hari ini tetap tampil (jumlah 0) supaya bisa dilepas lagi.
    for (const k of picked) if (!counts.has(k)) counts.set(k, 0)
    const opts = [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count)
    return { options: opts, selected: picked }
  }, [events, labelParam])

  const visible = useMemo(
    () => (selected.length === 0 ? events : events.filter((e) => selected.includes(labelKey(e.label)))),
    [events, selected],
  )
  const chrono = useMemo(() => chronological(visible), [visible])
  const seconds = useMemo(() => chrono.map((e) => secondOfDay(e.at, tz)), [chrono, tz])
  const timelineLabels = useMemo(() => chrono.map((e) => e.label), [chrono])
  // Kejadian dipegang lewat identitasnya, bukan indeks: data yang dimuat ulang bisa bertambah di depan.
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [shown, setShown] = useState(PAGE)
  const [cluster, setCluster] = useState<RecordingEvent[] | null>(null)
  const playerRef = useRef<HTMLDivElement>(null)

  const found = currentId ? chrono.findIndex((e) => eventId(e) === currentId) : -1
  const index = found >= 0 ? found : chrono.length - 1
  const event = index >= 0 ? chrono[index] : null

  const pick = useCallback((e: RecordingEvent) => {
    setCurrentId(eventId(e))
    setPlaying(true)
  }, [])

  function pickFromList(e: RecordingEvent) {
    pick(e)
    playerRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }

  function changeLabels(next: string[]) {
    if (event && next.length > 0 && !next.includes(labelKey(event.label))) {
      setCurrentId(null)
      setPlaying(false)
    }
    onLabels(next)
  }

  const onEnded = useCallback(() => {
    if (index < chrono.length - 1) setCurrentId(eventId(chrono[index + 1]))
    else setPlaying(false)
  }, [chrono, index])

  const onMediaError = useCallback(async () => {
    if (!event) return false
    const fresh = await onRefresh()
    const again = fresh?.events.find((e) => eventId(e) === eventId(event))
    return Boolean(again && (again.video ?? again.photo) !== (event.video ?? event.photo))
  }, [event, onRefresh])

  if (data.scan.state === 'disconnected' && events.length === 0) {
    return (
      <StateMessage
        kind="empty"
        title="Rekaman belum disambungkan"
        detail={isAdmin ? 'Sambungkan akun Telegram di Kelola → Rekaman.' : 'Pengelola belum menyambungkan rekaman.'}
        action={isAdmin ? { label: 'Buka Kelola', onClick: () => onKelola('/app/kelola?tab=rekaman') } : undefined}
      />
    )
  }
  if (!data.mapped) {
    return (
      <StateMessage
        kind="empty"
        title="Rekaman kamera ini belum dihubungkan"
        detail={isAdmin ? 'Pilih topik Telegram-nya di Kelola → Kamera.' : 'Rekaman kamera ini belum tersedia.'}
        action={isAdmin ? { label: 'Buka Kelola', onClick: () => onKelola('/app/kelola') } : undefined}
      />
    )
  }
  if (data.scan.state === 'error' && events.length === 0) {
    return (
      <StateMessage
        kind="error"
        title="Server penyimpanan sedang bermasalah"
        detail="Rekaman belum bisa diambil. Pantau mencoba menyambung lagi sendiri."
        action={{ label: 'Coba lagi', onClick: onReload }}
      />
    )
  }
  if (events.length === 0) {
    return (
      <StateMessage
        kind="empty"
        title="Belum ada rekaman di tanggal ini"
        detail={scanning ? 'Riwayat grup masih dipindai, rekaman lama muncul bertahap.' : undefined}
      />
    )
  }

  return (
    <div className="space-y-4">
      {scanning && (
        <p role="status" className="text-sm text-teks-redup">
          {SCAN_NOTICE}
        </p>
      )}
      {chrono.length > 0 && (
        <div ref={playerRef} data-testid="pemutar" className="scroll-mt-4">
          <Player
            event={event}
            cameraName={cameraName}
            tz={tz}
            playing={playing}
            hasPrev={index > 0}
            hasNext={index < chrono.length - 1}
            onTogglePlay={() => setPlaying((p) => !p)}
            onPlayingChange={setPlaying}
            onPrev={() => index > 0 && pick(chrono[index - 1])}
            onNext={() => index < chrono.length - 1 && pick(chrono[index + 1])}
            onEnded={onEnded}
            onMediaError={onMediaError}
          />
        </div>
      )}
      {/* Satu jenis tag saja tidak perlu disaring. */}
      {(options.length > 1 || selected.length > 0) && (
        <LabelFilter options={options} selected={selected} onChange={changeLabels} />
      )}
      {chrono.length === 0 ? (
        <StateMessage
          kind="empty"
          title="Tidak ada kejadian dengan tag ini"
          action={{ label: 'Tampilkan semua', onClick: () => changeLabels([]) }}
        />
      ) : (
        <>
          <Timeline
            seconds={seconds}
            labels={timelineLabels}
            current={index}
            onPick={(i) => pick(chrono[i])}
            onCluster={(indices) => setCluster(indices.map((i) => chrono[i]))}
          />

          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-teks">
              <FilmStrip size={16} aria-hidden="true" />
              {visible.length} kejadian
            </h3>
            {/* Tinggi dibatasi supaya daftar panjang tidak mendorong halaman; container query membuat kartu
                berjajar sesuai lebar kolom, bukan lebar layar (kolom menyempit karena kalender di sampingnya). */}
            <div
              role="region"
              aria-label="Daftar kejadian, bisa digulir"
              tabIndex={0}
              className="scroll-tipis @container max-h-[min(36rem,70dvh)] overflow-y-auto overscroll-contain rounded-md border border-garis p-2 focus-visible:outline-2 focus-visible:outline-lampu"
            >
              <ul aria-label="Daftar kejadian" className="grid gap-2 @xl:grid-cols-2 @4xl:grid-cols-3">
                {visible.slice(0, shown).map((e) => (
                  <EventRow card key={eventId(e)} event={e} tz={tz} active={event !== null && eventId(e) === eventId(event)} onPick={() => pickFromList(e)} />
                ))}
              </ul>
              {visible.length > shown && (
                <button
                  type="button"
                  onClick={() => setShown(shown + PAGE)}
                  className="mt-2 min-h-11 w-full cursor-pointer rounded-md border border-garis px-4 text-sm font-semibold text-teks hover:border-lampu hover:text-lampu active:translate-y-px"
                >
                  Tampilkan {Math.min(PAGE, visible.length - shown)} lagi
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {cluster && (
        <ClusterDialog
          events={cluster}
          tz={tz}
          onClose={() => setCluster(null)}
          onPick={(e) => {
            setCluster(null)
            pickFromList(e)
          }}
        />
      )}
    </div>
  )
}
