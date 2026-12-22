import { Pause, Play, X } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CameraPlayer } from '../../components/CameraPlayer'
import { StateMessage } from '../../components/StateMessage'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import type { Camera, Entry } from '../../lib/api'
import { useScrollLock } from '../../lib/useScrollLock'
import { useAppData } from './context'
import { emptyCameras } from './copy'

const AUTOPLAY_KEY = 'pantau.live.autoPlay'

function readAutoPlay(): boolean {
  try {
    return localStorage.getItem(AUTOPLAY_KEY) === 'true'
  } catch {
    return false
  }
}

function CameraDialog({ camera, entry, onClose }: { camera: Camera; entry: Entry; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const hasMain = Boolean(camera.hlsMain)
  const [quality, setQuality] = useState<'main' | 'sub'>(hasMain ? 'main' : 'sub')
  useScrollLock()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (typeof d.showModal === 'function') {
      if (!d.open) d.showModal()
    } else {
      d.setAttribute('open', '')
    }
    // Fokus awal di dalam dialog supaya Escape dan Tab langsung bekerja.
    closeRef.current?.focus()
  }, [])

  // Tutup secara native dulu: selama dialog modal masih terbuka, sisa halaman inert
  // dan fokus tidak bisa dikembalikan ke tombol pemicu.
  function close() {
    const d = ref.current
    if (d?.open && typeof d.close === 'function') d.close()
    onClose()
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-kamera-judul"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
      className="m-auto w-[min(calc(100%-1.5rem),72rem,calc((100dvh-6rem)*16/9))] rounded-md border border-garis bg-permukaan p-0 text-teks backdrop:bg-black/80"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2">
        <h2 id="dialog-kamera-judul" className="mr-auto text-base font-semibold">
          {camera.name}
        </h2>
        {hasMain && (
          <fieldset className="flex items-center gap-1">
            <legend className="sr-only">Kualitas</legend>
            {(['main', 'sub'] as const).map((q) => (
              <label
                key={q}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm text-teks-redup has-[:checked]:bg-malam has-[:checked]:text-lampu has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-lampu"
              >
                <input
                  type="radio"
                  name="kualitas"
                  value={q}
                  checked={quality === q}
                  onChange={() => setQuality(q)}
                  className="sr-only"
                />
                {q === 'main' ? 'Utama' : 'Sub'}
              </label>
            ))}
          </fieldset>
        )}
        <button
          type="button"
          onClick={close}
          ref={closeRef}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm text-teks-redup hover:text-teks"
        >
          <X size={18} aria-hidden="true" />
          Tutup
        </button>
      </div>
      <CameraPlayer key={quality} camera={camera} entry={entry} autoPlay size="large" quality={quality} />
    </dialog>
  )
}

export default function Live() {
  const { config, cameras } = useAppData()
  const [autoPlay, setAutoPlay] = useState(readAutoPlay)
  const [params, setParams] = useSearchParams()
  const triggerRef = useRef<HTMLElement | null>(null)
  const openId = params.get('kamera')

  function toggleAutoPlay() {
    const next = !autoPlay
    setAutoPlay(next)
    try {
      localStorage.setItem(AUTOPLAY_KEY, String(next))
    } catch {
      // Penyimpanan diblokir browser: pilihan berlaku sampai halaman ditutup.
    }
  }

  function openCamera(id: string) {
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setParams({ kamera: id }, { replace: true })
  }

  function closeCamera() {
    setParams({}, { replace: true })
    const trigger = triggerRef.current
    triggerRef.current = null
    // Tunggu dialog dilepas dari DOM, lalu kembalikan fokus ke tombol yang membukanya.
    if (trigger) setTimeout(() => trigger.focus(), 0)
  }

  const list = cameras.state === 'ready' ? cameras.data : []
  const opened = openId ? list.find((c) => c.id === openId) : undefined

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold tracking-tight md:text-2xl">Live</h1>
        {list.length > 0 && (
          <button
            type="button"
            aria-pressed={autoPlay}
            onClick={toggleAutoPlay}
            className={`inline-flex min-h-11 items-center gap-2 rounded-md border px-4 text-sm font-semibold ${
              autoPlay ? 'border-lampu text-lampu' : 'border-garis text-teks hover:border-lampu'
            }`}
          >
            {autoPlay ? <Pause size={18} weight="fill" aria-hidden="true" /> : <Play size={18} weight="fill" aria-hidden="true" />}
            {autoPlay ? 'Hentikan semua' : 'Putar semua'}
          </button>
        )}
      </div>

      {cameras.state === 'loading' && <LoadingSkeleton variant="cards" label="Memuat daftar kamera" />}
      {cameras.state === 'error' && (
        <StateMessage
          kind="error"
          title={cameras.error.message}
          detail="Daftar kamera belum bisa diambil dari server."
          action={{ label: 'Coba lagi', onClick: cameras.reload }}
        />
      )}
      {cameras.state === 'ready' && list.length === 0 && (
        <StateMessage
          kind="empty"
          {...emptyCameras(config.viewer)}
        />
      )}

      {list.length > 0 && (
        <>
          <p className="text-sm text-teks-redup">
            Kamera diputar setelah diklik, dan berhenti sendiri saat tidak terlihat di layar.
          </p>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((c) => (
              <li key={c.id}>
                <CameraPlayer camera={c} entry={config.entry} autoPlay={autoPlay} onExpand={() => openCamera(c.id)} />
              </li>
            ))}
          </ul>
        </>
      )}

      {opened && <CameraDialog key={opened.id} camera={opened} entry={config.entry} onClose={closeCamera} />}
    </section>
  )
}
