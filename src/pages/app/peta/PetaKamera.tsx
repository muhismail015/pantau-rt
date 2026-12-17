import 'leaflet/dist/leaflet.css'
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet'
import { Link } from 'react-router'
import type { AppConfig, Camera } from '../../../lib/api'
import { cameraIcon } from '../cameraIcon'
import { hasPos, pinState, statusText } from './pin'

type Props = { cameras: Camera[]; fallback: AppConfig['map'] }

/** Peta baca-saja untuk Ringkasan publik. Dimuat lewat React.lazy agar Leaflet tidak ikut di muatan awal. */
export default function PetaKamera({ cameras, fallback }: Props) {
  const placed = cameras.filter(hasPos)
  return (
    <MapContainer
      {...(placed.length > 0
        ? { bounds: placed.map((c) => [c.lat, c.lng] as [number, number]), boundsOptions: { padding: [48, 48], maxZoom: 18 } }
        : { center: [fallback.lat, fallback.lng] as [number, number], zoom: fallback.zoom })}
      className="h-full w-full"
      // Peta ada di tengah halaman yang digulir; roda tetap menggulir halaman, zoom lewat tombol atau cubit.
      scrollWheelZoom={false}
    >
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        maxZoom={19}
      />
      {placed.map((c) => (
        <Marker key={c.id} position={[c.lat, c.lng]} icon={cameraIcon(pinState(c))} title={c.name} alt={c.name}>
          <Popup>
            <div className="space-y-1 font-sans">
              <p className="text-sm font-semibold">{c.name}</p>
              <p className="text-xs">{statusText(c)}</p>
              <Link to={`/app/live?kamera=${encodeURIComponent(c.id)}`} aria-label={`Tonton live ${c.name}`} className="inline-block pt-1 text-sm font-semibold">
                Tonton live
              </Link>
            </div>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  )
}
