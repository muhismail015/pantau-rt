export type LatLng = { lat: number; lng: number }

export type ParsedLocation =
  | { kind: 'coords'; pos: LatLng }
  | { kind: 'shortlink' }
  | { kind: 'invalid' }
  | { kind: 'nocoords' }
  | { kind: 'text'; query: string }
  | { kind: 'empty' }

const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`
const SHORT_LINK = /(?:^|\/\/|\.)(?:maps\.app\.goo\.gl|goo\.gl\/maps)(?:\/|$)/i
// Link tempat Google Maps: !3d/!4d adalah titik tempatnya, @lat,lng hanya pusat layar.
const PLACE_PIN = new RegExp(String.raw`!3d${NUM}!4d${NUM}`)
const QUERY = new RegExp(String.raw`[?&](?:q|query|ll)=${NUM},\s*${NUM}`)
const VIEW_CENTER = new RegExp(String.raw`@${NUM},${NUM}`)
const PATH = new RegExp(String.raw`/(?:search|place|dir)/${NUM},\s*${NUM}`)
const PLAIN = new RegExp(String.raw`^${NUM}\s*[,\s]\s*${NUM}$`)
// Judul titik di Google Maps: 6°10'31.4"S 106°49'37.8"E
const DMS = /(\d{1,2})°\s*(\d{1,2})['′]\s*([\d.]+)["″]?\s*([NS])[,\s]+(\d{1,3})°\s*(\d{1,2})['′]\s*([\d.]+)["″]?\s*([EW])/i
const LINK = /^https?:\/\/|google\.[a-z.]+\/maps/i

function fromDms(m: RegExpMatchArray): ParsedLocation {
  const part = (d: string, mi: string, se: string, hemi: string, neg: string) =>
    (Number(d) + Number(mi) / 60 + Number(se) / 3600) * (hemi.toUpperCase() === neg ? -1 : 1)
  return inRange(part(m[1], m[2], m[3], m[4], 'S'), part(m[5], m[6], m[7], m[8], 'W'))
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function inRange(lat: number, lng: number): ParsedLocation {
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return { kind: 'invalid' }
  return { kind: 'coords', pos: { lat, lng } }
}

const toPos = (m: RegExpMatchArray) => inRange(Number(m[1]), Number(m[2]))

/** Baca isi kolom "Cari lokasi": koordinat, link Google Maps, atau teks untuk dicari. */
export function parseLocation(input: string): ParsedLocation {
  const raw = input.trim()
  if (!raw) return { kind: 'empty' }
  if (SHORT_LINK.test(raw)) return { kind: 'shortlink' }
  const text = decode(raw).replace(/\+/g, ' ')
  for (const re of [PLACE_PIN, QUERY, VIEW_CENTER, PATH, PLAIN]) {
    const m = text.match(re)
    if (m) return toPos(m)
  }
  const dms = text.match(DMS)
  if (dms) return fromDms(dms)
  // Link tanpa koordinat jangan dikirim utuh ke layanan pencarian.
  if (LINK.test(raw)) return { kind: 'nocoords' }
  return { kind: 'text', query: raw }
}

export type Place = { name: string; detail: string; pos: LatLng }
export type Bounds = { south: number; west: number; north: number; east: number }

export class GeoSearchError extends Error {
  constructor() {
    super('Pencarian tidak bisa dihubungi')
    this.name = 'GeoSearchError'
  }
}

const NOMINATIM = 'https://nominatim.openstreetmap.org/search'

type NominatimHit = { display_name: string; lat: string; lon: string }

/**
 * Cari tempat di OpenStreetMap (Nominatim). Kebijakannya melarang autocomplete,
 * jadi panggil hanya saat admin menekan Cari.
 */
export async function searchPlaces(query: string, near?: Bounds, signal?: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ format: 'jsonv2', q: query, countrycodes: 'id', limit: '5', 'accept-language': 'id' })
  // Condongkan ke area peta yang sedang dilihat, tanpa membatasi.
  if (near) params.set('viewbox', [near.west, near.north, near.east, near.south].join(','))
  let res: Response
  try {
    res = await fetch(`${NOMINATIM}?${params}`, { signal, headers: { Accept: 'application/json' } })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new GeoSearchError()
  }
  if (!res.ok) throw new GeoSearchError()
  const hits = (await res.json()) as NominatimHit[]
  return hits.map((h) => {
    const [name, ...rest] = h.display_name.split(', ')
    return { name, detail: rest.join(', '), pos: { lat: Number(h.lat), lng: Number(h.lon) } }
  })
}
