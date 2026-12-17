import { Crosshair, MagnifyingGlass } from '@phosphor-icons/react'
import { useState, type FormEvent } from 'react'
import { GeoSearchError, parseLocation, searchPlaces, type Bounds, type LatLng, type Place } from '../../../lib/geo'
import { btnSecondary, hintClass, inputClass, labelClass } from '../kelola/ui'

type Status =
  | { kind: 'idle' }
  | { kind: 'busy'; text: string }
  | { kind: 'results'; places: Place[] }
  | { kind: 'message'; text: string }

const SHORTLINK = 'Link pendek Google Maps tidak bisa dibaca. Buka link-nya, lalu salin koordinat dari Google Maps.'
const INVALID = 'Koordinat tidak valid. Contoh: -6.2345, 106.8123'
const NOCOORDS = 'Link ini tidak berisi koordinat. Di Google Maps, tekan lama titiknya lalu salin koordinatnya.'
const UNREACHABLE = 'Pencarian tidak bisa dihubungi. Coba lagi, atau tempel koordinat dari Google Maps.'

// Lokasi browser hanya diizinkan di halaman aman (HTTPS atau localhost).
const canLocate = () => window.isSecureContext === true && 'geolocation' in navigator

export function CariLokasi({ getBounds, onPick }: { getBounds: () => Bounds | undefined; onPick: (pos: LatLng) => void }) {
  const [text, setText] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const busy = status.kind === 'busy'

  async function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = parseLocation(text)
    if (parsed.kind === 'empty') return
    if (parsed.kind === 'coords') {
      setStatus({ kind: 'idle' })
      onPick(parsed.pos)
      return
    }
    if (parsed.kind === 'shortlink') return setStatus({ kind: 'message', text: SHORTLINK })
    if (parsed.kind === 'invalid') return setStatus({ kind: 'message', text: INVALID })
    if (parsed.kind === 'nocoords') return setStatus({ kind: 'message', text: NOCOORDS })
    setStatus({ kind: 'busy', text: 'Mencari...' })
    try {
      const places = await searchPlaces(parsed.query, getBounds())
      setStatus(
        places.length
          ? { kind: 'results', places }
          : { kind: 'message', text: `Tidak ada hasil untuk "${parsed.query}". Coba nama jalan atau kelurahan, atau tempel koordinat.` },
      )
    } catch (err) {
      setStatus({ kind: 'message', text: err instanceof GeoSearchError ? UNREACHABLE : 'Pencarian gagal.' })
    }
  }

  function locate() {
    setStatus({ kind: 'busy', text: 'Mencari lokasi...' })
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setStatus({ kind: 'idle' })
        onPick({ lat: p.coords.latitude, lng: p.coords.longitude })
      },
      (err) =>
        setStatus({
          kind: 'message',
          text: err.code === err.PERMISSION_DENIED ? 'Browser tidak mengizinkan akses lokasi.' : 'Lokasi belum bisa didapat. Coba lagi di luar ruangan.',
        }),
      { enableHighAccuracy: true, timeout: 15_000 },
    )
  }

  return (
    <div className="space-y-2">
      <form onSubmit={submit} className="space-y-1">
        <label htmlFor="cari-lokasi" className={labelClass}>
          Cari lokasi
        </label>
        <div className="flex gap-2">
          <input
            id="cari-lokasi"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby="cari-lokasi-hint"
            autoComplete="off"
            enterKeyHint="search"
            className={inputClass}
          />
          <button type="submit" disabled={busy} className={btnSecondary}>
            <MagnifyingGlass size={18} aria-hidden="true" />
            Cari
          </button>
        </div>
        <p id="cari-lokasi-hint" className={hintClass}>
          Nama tempat, koordinat, atau link Google Maps.
        </p>
      </form>

      <div aria-live="polite" className="space-y-1">
        {(status.kind === 'busy' || status.kind === 'message') && <p className="text-sm text-teks">{status.text}</p>}
        {status.kind === 'results' && (
          <ul aria-label="Hasil pencarian" className="space-y-1">
            {status.places.map((p) => (
              <li key={`${p.pos.lat},${p.pos.lng}`}>
                <button
                  type="button"
                  onClick={() => {
                    setStatus({ kind: 'idle' })
                    onPick(p.pos)
                  }}
                  className="w-full cursor-pointer rounded-md px-2 py-2 text-left hover:bg-permukaan"
                >
                  <span className="block text-sm font-semibold text-teks">{p.name}</span>
                  <span className="block text-xs text-teks-redup">{p.detail}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {canLocate() && (
        <button type="button" onClick={locate} disabled={busy} className={`${btnSecondary} w-full`}>
          <Crosshair size={18} aria-hidden="true" />
          Pakai lokasi saya
        </button>
      )}
    </div>
  )
}
