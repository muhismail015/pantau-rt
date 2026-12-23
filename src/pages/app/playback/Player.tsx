import { CornersOut, DownloadSimple, ImageSquare, Pause, Play, SkipBack, SkipForward } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { LabelBadge } from '../../../components/LabelBadge'
import { MediaBadge } from '../../../components/MediaBadge'
import { OsdLabel } from '../../../components/OsdLabel'
import { downloadFile, fileName, toggleFullscreen, unlockOrientationOnExit } from '../../../lib/media'
import { getMediaProgress, labelText, progressUrl, timeIn, type MediaProgress, type RecordingEvent } from '../../../lib/recordings'
import { MediaLoading } from './MediaLoading'

export const PHOTO_MS = 3000
const PROGRESS_POLL_MS = 1000

type Props = {
  event: RecordingEvent | null
  cameraName: string
  tz: string
  playing: boolean
  hasPrev: boolean
  hasNext: boolean
  onTogglePlay: () => void
  /** Jeda/putar lewat kontrol bawaan video, supaya tombol Pantau ikut sinkron. */
  onPlayingChange: (playing: boolean) => void
  onPrev: () => void
  onNext: () => void
  onEnded: () => void
  /** Dipanggil sekali per kejadian saat media gagal (biasanya URL kedaluwarsa). True bila URL baru tersedia. */
  onMediaError: () => Promise<boolean>
}

const ctrl =
  'inline-flex size-11 cursor-pointer items-center justify-center rounded-md border border-garis text-teks hover:border-lampu hover:text-lampu active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-garis disabled:hover:text-teks'

type StageProps = {
  event: RecordingEvent
  cameraName: string
  playing: boolean
  onEnded: () => void
  onError: () => void
  onPlayingChange: (playing: boolean) => void
}

/** Satu media; dipasang ulang (key) tiap kejadian, URL, atau percobaan berganti sehingga statusnya mulai bersih. */
function Stage({ event, cameraName, playing, onEnded, onError, onPlayingChange }: StageProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState<MediaProgress | null>(null)
  const isVideo = Boolean(event.video)
  const showLoading = loading && (playing || !isVideo)
  const pollUrl = progressUrl(event.video ?? event.photo ?? '')

  // Server baru mengirim media setelah selesai diunduh dari Telegram; tanyakan progresnya supaya
  // penonton melihat bahwa prosesnya berjalan, bukan macet.
  useEffect(() => {
    if (!showLoading || !pollUrl) return
    let alive = true
    const tick = () =>
      getMediaProgress(pollUrl).then(
        (p) => alive && setProgress(p),
        () => {},
      )
    const t = setInterval(tick, PROGRESS_POLL_MS)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [showLoading, pollUrl])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    try {
      if (!playing) v.pause()
      else
        void v.play()?.catch((err: unknown) => {
          // Peramban menolak autoplay bersuara: putar tanpa suara agar lanjut otomatis tidak berhenti.
          if (err instanceof Error && err.name === 'NotAllowedError') {
            v.muted = true
            void v.play()?.catch(() => {})
          }
        })
    } catch {
      // jsdom tidak mengimplementasikan pemutaran media
    }
  }, [playing])

  useEffect(() => {
    if (isVideo || !playing || loading) return
    const t = setTimeout(onEnded, PHOTO_MS)
    return () => clearTimeout(t)
  }, [isVideo, playing, loading, onEnded])

  return (
    <>
      {isVideo ? (
        <video
          ref={videoRef}
          src={event.video!}
          poster={event.thumb ?? undefined}
          autoPlay={playing}
          // Belum diputar: jangan unduh apa pun. Metadata pun lambat (diambil dari Telegram) dan
          // membuat peramban menampilkan putaran memuat seolah video sedang diputar.
          preload={playing ? 'auto' : 'none'}
          controls
          playsInline
          width={1280}
          height={720}
          onCanPlay={() => setLoading(false)}
          onEnded={onEnded}
          onPlay={() => onPlayingChange(true)}
          // Peramban juga memicu pause saat klip selesai; itu bukan jeda dari pengguna.
          onPause={(e) => !e.currentTarget.ended && onPlayingChange(false)}
          onError={onError}
          className="h-full w-full"
        />
      ) : (
        <img
          src={event.photo ?? ''}
          alt={`Foto ${cameraName} ${labelText(event.label)}`}
          width={1280}
          height={720}
          fetchPriority="high"
          onLoad={() => setLoading(false)}
          onError={onError}
          className="h-full w-full object-contain"
        />
      )}
      {/* Video yang belum diputar tidak memuat apa pun, jadi canplay tak akan datang: tampilkan posternya saja. */}
      {showLoading && <MediaLoading kind={isVideo ? 'video' : 'photo'} progress={progress} />}
    </>
  )
}

export function Player(props: Props) {
  const { event, cameraName, tz, playing, hasPrev, hasNext, onTogglePlay, onPlayingChange, onPrev, onNext, onEnded, onMediaError } = props
  const [attempt, setAttempt] = useState(0)
  const [refreshedFor, setRefreshedFor] = useState<string | null>(null)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const src = event ? (event.video ?? event.photo ?? '') : ''

  useEffect(() => unlockOrientationOnExit(), [])

  async function handleError() {
    if (!event) return
    if (refreshedFor !== event.at) {
      setRefreshedFor(event.at)
      if (await onMediaError()) return
    }
    setFailedSrc(src)
  }

  if (!event) {
    return (
      <div className="flex aspect-video items-center justify-center rounded-md border border-garis bg-black text-sm text-teks-redup">
        Pilih kejadian di garis waktu atau daftar.
      </div>
    )
  }

  const failed = failedSrc === src
  const time = timeIn(event.at, tz)
  const current = event
  const isPhoto = !event.video

  function download() {
    const at = new Date(current.at)
    if (current.video) downloadFile(current.video, fileName(cameraName, at, 'mp4'))
    else if (current.photo) downloadFile(current.photo, fileName(cameraName, at, 'jpg'))
  }

  function fullscreen() {
    const el = stageRef.current
    if (el) void toggleFullscreen(el, el.querySelector('video'))
  }

  return (
    <div className="space-y-2">
      <div ref={stageRef} className="relative aspect-video w-full overflow-hidden rounded-md bg-black [&:fullscreen]:rounded-none">
        <Stage
          key={`${src}|${attempt}`}
          event={event}
          cameraName={cameraName}
          playing={playing && !failed}
          onEnded={onEnded}
          onError={handleError}
          onPlayingChange={onPlayingChange}
        />
        <div className="pointer-events-none absolute right-1.5 top-1.5 max-w-[calc(100%-0.75rem)]">
          <OsdLabel name={cameraName} time={new Date(event.at)} />
        </div>
        {isPhoto && (
          <span
            data-stage-tag="photo"
            className="pointer-events-none absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-sm bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white"
          >
            <ImageSquare size={13} weight="bold" aria-hidden="true" />
            Foto
          </span>
        )}
        {failed && (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 px-4 text-center">
            <p className="text-base font-semibold text-white">
              {event.video ? 'Video gagal diambil dari server penyimpanan.' : 'Foto gagal diambil dari server penyimpanan.'}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setFailedSrc(null)
                  setAttempt((n) => n + 1)
                }}
                className="min-h-11 cursor-pointer rounded-md border border-garis px-4 text-sm font-semibold text-teks hover:border-lampu hover:text-lampu"
              >
                Coba lagi
              </button>
              <button
                type="button"
                onClick={onNext}
                disabled={!hasNext}
                className="min-h-11 cursor-pointer rounded-md border border-garis px-4 text-sm font-semibold text-teks hover:border-lampu hover:text-lampu disabled:cursor-not-allowed disabled:opacity-40"
              >
                Lewati
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex gap-2">
          <button type="button" aria-label="Kejadian sebelumnya" disabled={!hasPrev} onClick={onPrev} className={ctrl}>
            <SkipBack size={18} weight="fill" aria-hidden="true" />
          </button>
          {!isPhoto && (
            <button
              type="button"
              aria-label={playing ? 'Jeda' : 'Putar'}
              onClick={onTogglePlay}
              className={`${ctrl} border-lampu text-lampu`}
            >
              {playing ? <Pause size={18} weight="fill" aria-hidden="true" /> : <Play size={18} weight="fill" aria-hidden="true" />}
            </button>
          )}
          <button type="button" aria-label="Kejadian berikutnya" disabled={!hasNext} onClick={onNext} className={ctrl}>
            <SkipForward size={18} weight="fill" aria-hidden="true" />
          </button>
        </div>
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-teks-redup">
          <span className="font-osd text-base text-teks">{time}</span>
          <LabelBadge label={event.label} />
          <MediaBadge video={Boolean(event.video)} duration={event.duration} />
        </p>
        <div className="ml-auto flex gap-2">
          <button
            type="button"
            onClick={download}
            disabled={!event.video && !event.photo}
            aria-label={event.video ? 'Unduh video' : 'Unduh foto'}
            title={event.video ? 'Unduh video' : 'Unduh foto'}
            className={ctrl}
          >
            <DownloadSimple size={18} aria-hidden="true" />
          </button>
          <button type="button" onClick={fullscreen} aria-label="Layar penuh" title="Layar penuh" className={ctrl}>
            <CornersOut size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )
}
