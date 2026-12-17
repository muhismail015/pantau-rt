import 'leaflet/dist/leaflet.css'
import { MapContainer, Marker, TileLayer } from 'react-leaflet'
import type { AppConfig, Camera, Entry } from '../../../lib/api'
import { cameraIcon } from '../cameraIcon'
import { KameraPopup } from './KameraPopup'
import { hasPos, pinState } from './pin'

type Props = { cameras: Camera[]; fallback: AppConfig['map']; entry: Entry }

/** Peta baca-saja untuk Ringkasan publik. Dimuat lewat React.lazy agar Leaflet tidak ikut di muatan awal. */
export default function PetaKamera({ cameras, fallback, entry }: Props) {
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
        <Marker key={c.id} position={[c.lat, c.lng]} icon={cameraIcon(pinState(c), false, c.heading ?? null)} title={c.name} alt={c.name}>
          <KameraPopup camera={c} entry={entry} />
        </Marker>
      ))}
    </MapContainer>
  )
}
