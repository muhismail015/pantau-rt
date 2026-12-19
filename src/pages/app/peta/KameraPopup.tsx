import type { ReactNode } from 'react'
import { Popup } from 'react-leaflet'
import { Link } from 'react-router'
import { CameraPlayer } from '../../../components/CameraPlayer'
import type { Camera, Entry } from '../../../lib/api'
import { statusText } from './pin'
import { shieldMapClicks } from './shieldMapClicks'

type Props = {
  camera: Camera
  entry: Entry
  /** Tombol tambahan (misalnya Hapus titik saat mengatur titik). */
  extra?: ReactNode
}

/**
 * Popup titik kamera: pratinjau yang bisa diputar langsung. Isi popup baru dipasang saat dibuka
 * dan dilepas saat ditutup, jadi stream ikut berhenti ketika popup ditutup.
 */
export function KameraPopup({ camera, entry, extra }: Props) {
  return (
    <Popup
      className="pantau-popup"
      minWidth={220}
      maxWidth={360}
      autoPanPaddingTopLeft={[56, 16]}
      autoPanPaddingBottomRight={[16, 16]}
      eventHandlers={{ add: (e) => shieldMapClicks((e.target as { getElement(): HTMLElement | undefined }).getElement()) }}
    >
      <div className="w-[min(20rem,calc(100vw-8.5rem))] space-y-2 font-sans">
        <div className="flex items-baseline justify-between gap-3 pr-5">
          <p className="text-sm font-semibold text-teks">{camera.name}</p>
          <p className="shrink-0 text-xs text-teks-redup">{statusText(camera)}</p>
        </div>
        <CameraPlayer camera={camera} entry={entry} autoPlay={false} />
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <Link
            to={`/app/live?kamera=${encodeURIComponent(camera.id)}`}
            aria-label={`Tonton live ${camera.name}`}
            className="inline-flex min-h-11 items-center text-sm font-semibold text-lampu"
          >
            Buka di Live
          </Link>
          {extra}
        </div>
      </div>
    </Popup>
  )
}
