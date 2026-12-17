import { lazy, Suspense, useEffect, useState } from 'react'
import foto1x from './adegan-1x.webp'
import foto2x from './adegan-2x.webp'

const Alley3D = lazy(() => import('./Alley3D').then((m) => ({ default: m.Alley3D })))

const WAKE_EVENTS = ['pointermove', 'pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll'] as const

/** Satuan adegan yang sama dengan --u di alley3d.css; foto diambil dengan --u = 1px, berpusat di pusat adegan. */
const U = 'min(100cqw / 980, 100cqh / 720)'

function Mounted({ onMount }: { onMount: () => void }) {
  useEffect(onMount, [onMount])
  return null
}

/**
 * Foto adegan saat diam tampil lebih dulu; adegan 3D (ratusan bidang yang mahal digambar pertama kali)
 * baru dipasang setelah pengunjung bergerak, menyentuh, menggulir, atau menekan tombol.
 */
export function AlleyScene({ paused }: { paused: boolean }) {
  const [awake, setAwake] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const wake = () => {
      setAwake(true)
      stop()
    }
    const stop = () => WAKE_EVENTS.forEach((e) => window.removeEventListener(e, wake))
    WAKE_EVENTS.forEach((e) => window.addEventListener(e, wake, { passive: true }))
    return stop
  }, [])

  return (
    <div className="relative size-full overflow-hidden [container-type:size]" data-testid={ready ? 'adegan-hidup' : undefined}>
      <img
        src={foto1x}
        srcSet={`${foto1x} 870w, ${foto2x} 1740w`}
        sizes="(min-width: 768px) 650px, 320px"
        alt=""
        aria-hidden="true"
        fetchPriority="high"
        decoding="async"
        className={`pointer-events-none absolute top-1/2 left-1/2 max-w-none -translate-x-1/2 -translate-y-1/2 select-none transition-opacity duration-300 ${ready ? 'opacity-0' : ''}`}
        style={{ width: `calc(${U} * 870)`, height: `calc(${U} * 598)` }}
      />
      {awake && (
        <Suspense fallback={null}>
          <Alley3D paused={paused} />
          <Mounted onMount={() => setReady(true)} />
        </Suspense>
      )}
    </div>
  )
}
