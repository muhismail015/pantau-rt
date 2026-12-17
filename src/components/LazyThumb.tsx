import { useEffect, useRef, useState } from 'react'

type Props = { src: string; width: number; height: number; className: string }

/**
 * Gambar kecil rekaman yang baru diunduh saat mendekati layar. loading="lazy" bawaan peramban memakai
 * jarak 1250–2500px, sehingga hampir semua baris ikut terunduh dan berebut data dengan gambar utama.
 */
export function LazyThumb({ src, width, height, className }: Props) {
  const ref = useRef<HTMLImageElement>(null)
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    const el = ref.current
    if (near || !el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true)
          io.disconnect()
        }
      },
      { rootMargin: '300px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [near])

  return (
    <img
      ref={ref}
      src={near ? src : undefined}
      alt=""
      width={width}
      height={height}
      decoding="async"
      className={className}
    />
  )
}
