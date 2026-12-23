import { ArrowClockwise, ArrowsOut, CircleNotch, CornersIn, CornersOut, DownloadSimple, Play, VideoCameraSlash } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { snapshotUrl, type Camera, type Entry } from '../lib/api'
import { getToken } from '../lib/auth'
import { captureFrame, downloadBlob, downloadFile, fileName, toggleFullscreen, unlockOrientationOnExit } from '../lib/media'
import { startPlayer, type Stop } from '../lib/players'
import { OsdLabel } from './OsdLabel'

type Phase = 'idle' | 'connecting' | 'playing' | 'error'

type Props = {
  camera: Camera
  entry: Entry
  autoPlay: boolean
  onExpand?: () => void
  size?: 'tile' | 'large'
  /** Kualitas utama hanya dipakai kalau kamera punya URL utama (akun login di jaringan lokal). */
  quality?: 'sub' | 'main'
}

function sourceFor(camera: Camera, quality: 'sub' | 'main'): Camera {
  if (quality !== 'main' || !camera.hlsMain) return camera
  return { ...camera, hls: camera.hlsMain, whep: camera.whepMain ?? camera.whep }
}

/**
 * Satu kotak kamera. Stream hanya berjalan saat diminta dan saat kotaknya terlihat:
 * keluar layar atau tab disembunyikan menghentikannya, supaya server kecil tidak terbebani.
 */
export function CameraPlayer({ camera, entry, autoPlay, onExpand, size = 'tile', quality = 'sub' }: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  // Setiap percobaan memakai elemen <video> baru (key). Start lama yang selesai belakangan
  // hanya membereskan elemen miliknya sendiri, tidak mengganggu stream yang sedang jalan.
  const [attempt, setAttempt] = useState(0)
  // Tanpa IntersectionObserver (peramban lama) kotak dianggap selalu terlihat.
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined')
  const [tabVisible, setTabVisible] = useState(() => !document.hidden)
  const [fullscreen, setFullscreen] = useState(false)
  const canRun = inView && tabVisible

  const play = useCallback(() => {
    setAttempt((n) => n + 1)
    setPhase('connecting')
  }, [])

  const pause = useCallback(() => {
    setAttempt(0)
    setPhase((p) => (p === 'error' ? p : 'idle'))
  }, [])

  // Satu percobaan = satu sambungan. Cleanup memutusnya (ganti percobaan, berhenti, unmount).
  useEffect(() => {
    const video = videoRef.current
    if (attempt === 0 || !video) return
    let cancelled = false
    let stop: Stop | null = null
    const onFail = () => {
      if (cancelled) return
      cancelled = true
      stop?.()
      stop = null
      setPhase('error')
    }
    startPlayer(entry, sourceFor(camera, quality), video, { onFail, getToken: () => getToken().catch(() => null) }).then(
      (s) => {
        if (cancelled) {
          s()
          return
        }
        stop = s
        setPhase('playing')
      },
      () => {
        if (!cancelled) setPhase('error')
      },
    )
    return () => {
      cancelled = true
      stop?.()
    }
    // Hanya percobaan baru yang memulai ulang; data kamera yang diperbarui polling tidak.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  // Tidak terlihat (keluar layar atau tab disembunyikan): berhenti. Mode putar semua: jalan lagi saat terlihat.
  useEffect(() => {
    // Sinkronisasi dengan keadaan luar (viewport, tab, mode putar semua), jadi memang di effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!canRun) pause()
    else if (autoPlay) play()
    else pause()
  }, [autoPlay, canRun, camera.id, entry, play, pause])

  useEffect(() => {
    const el = rootRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => setInView(entries.some((e) => e.isIntersecting)))
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current)
    document.addEventListener('fullscreenchange', onChange)
    const unlock = unlockOrientationOnExit()
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      unlock()
    }
  }, [])

  useEffect(() => {
    const onVisibility = () => setTabVisible(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  const snap = snapshotUrl(camera)
  const offline = camera.online === false
  const label = `Putar ${camera.name}`
  const canDownload = phase === 'playing' || Boolean(snap)

  async function downloadSnapshot() {
    const name = fileName(camera.name, new Date(), 'jpg')
    const video = videoRef.current
    if (phase === 'playing' && video) {
      const blob = await captureFrame(video)
      if (blob) return downloadBlob(blob, name)
    }
    if (snap) downloadFile(snap, name)
  }

  function enterFullscreen() {
    const root = rootRef.current
    if (!root) return
    if (phase === 'idle' || phase === 'error') play()
    void toggleFullscreen(root, videoRef.current)
  }

  const toolBtn =
    'flex h-10 w-10 cursor-pointer items-center justify-center rounded-md bg-black/60 text-teks hover:text-lampu focus-visible:text-lampu'

  return (
    <div
      ref={rootRef}
      className="group relative aspect-video w-full overflow-hidden rounded-md border border-garis bg-black [&:fullscreen]:rounded-none [&:fullscreen]:border-0"
    >
      {phase !== 'playing' && snap && (
        <img src={snap} alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" />
      )}
      {phase === 'idle' && !snap && (
        <div aria-hidden className="absolute inset-0 flex items-center justify-center text-teks-redup">
          <VideoCameraSlash size={size === 'large' ? 48 : 32} />
        </div>
      )}

      <video
        key={attempt}
        ref={videoRef}
        muted
        playsInline
        className={`absolute inset-0 h-full w-full object-contain ${phase === 'playing' ? '' : 'invisible'}`}
      />

      <div className="pointer-events-none absolute right-1.5 top-1.5 max-w-[calc(100%-0.75rem)]">
        <OsdLabel
          name={camera.name}
          live={phase === 'playing'}
          time={phase === 'playing' || !camera.snapshotAt ? undefined : new Date(camera.snapshotAt)}
        />
      </div>

      {phase === 'idle' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
          <button
            type="button"
            onClick={play}
            aria-label={label}
            className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-full bg-lampu text-di-lampu shadow transition-transform hover:scale-105 active:scale-95"
          >
            <Play size={22} weight="fill" />
          </button>
          {offline && <p className="rounded-sm bg-black/60 px-2 py-0.5 text-sm text-teks">Kamera sedang mati</p>}
        </div>
      )}

      {phase === 'connecting' && (
        <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60">
          <CircleNotch size={size === 'large' ? 40 : 32} aria-hidden="true" className="animate-spin text-lampu motion-reduce:animate-none" />
          <p className="text-sm text-teks [text-shadow:0_1px_2px_rgb(0_0_0/0.8)]">Memuat</p>
        </div>
      )}

      {phase === 'error' && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/50 px-4 text-center">
          <p className="text-sm text-teks">Kamera tidak bisa diputar</p>
          <button
            type="button"
            onClick={play}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-garis bg-permukaan px-3 py-1.5 text-sm text-teks hover:border-lampu"
          >
            <ArrowClockwise size={16} />
            Coba lagi
          </button>
        </div>
      )}

      {phase === 'playing' && (
        <button
          type="button"
          onClick={pause}
          className="absolute bottom-2 left-2 cursor-pointer rounded-md bg-black/60 px-2 py-1 text-xs text-teks opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
        >
          Hentikan
        </button>
      )}

      <div className="absolute bottom-2 right-2 flex gap-1.5">
        {canDownload && (
          <button type="button" onClick={() => void downloadSnapshot()} aria-label={`Unduh snapshot ${camera.name}`} title="Unduh snapshot" className={toolBtn}>
            <DownloadSimple size={18} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={fullscreen ? () => void toggleFullscreen(rootRef.current!) : enterFullscreen}
          aria-label={fullscreen ? 'Keluar layar penuh' : `Layar penuh ${camera.name}`}
          title={fullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
          className={toolBtn}
        >
          {fullscreen ? <CornersIn size={18} aria-hidden="true" /> : <CornersOut size={18} aria-hidden="true" />}
        </button>
        {onExpand && !fullscreen && (
          <button type="button" onClick={onExpand} aria-label={`Perbesar ${camera.name}`} title="Perbesar" className={toolBtn}>
            <ArrowsOut size={18} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
}
