import { ImageSquare, VideoCamera } from '@phosphor-icons/react'

type Props = { video: boolean; duration: number | null; className?: string }

/** Jenis rekaman (video berdurasi atau foto). Netral dan bersudut, supaya tidak tertukar dengan badge label yang bulat berwarna. */
export function MediaBadge({ video, duration, className = '' }: Props) {
  const secs = Math.round(duration ?? 0)
  const text = !video ? 'Foto' : duration == null ? 'Video' : `Video ${secs < 1 ? '<1' : secs} dtk`
  const IconC = video ? VideoCamera : ImageSquare
  return (
    <span
      data-media={video ? 'video' : 'photo'}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm border border-garis bg-white/5 px-1.5 py-0.5 text-xs font-medium leading-tight text-teks ${className}`}
    >
      <IconC size={13} weight="bold" aria-hidden="true" className="shrink-0 text-teks-redup" />
      {text}
    </span>
  )
}
