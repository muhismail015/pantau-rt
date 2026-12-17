import L from 'leaflet'

export type PinState = 'on' | 'off' | 'unknown'

const RING: Record<PinState, string> = { on: '#F2A93B', off: '#A9B1BB', unknown: '#A9B1BB' }
const cache = new Map<string, L.DivIcon>()

// Kotak ikon 100px: lingkaran kamera di tengah, kerucut pandang (60°) menjulur sejauh 48px ke arah heading.
const BOX = 100
const C = BOX / 2

/**
 * Kamera CCTV di lingkaran gelap. Cincin kuning = menyala, abu = mati atau belum dicek.
 * Kamera menghadap ke heading dengan kerucut pandangnya; tanpa heading kerucutnya putus-putus ke utara.
 * Hanya lingkaran yang bisa diklik/diseret; kerucut tembus klik supaya peta di bawahnya tetap bisa dipakai.
 */
export function cameraIcon(state: PinState, selected = false, heading: number | null = null): L.DivIcon {
  const key = `${state}-${selected}-${heading}`
  const hit = cache.get(key)
  if (hit) return hit
  const ring = RING[state]
  const r = selected ? 19 : 16
  const rot = heading ?? 0
  // Arah belum diatur: kerucut putus-putus ke utara, tanda bahwa arahnya masih perlu disetel.
  const unset = heading === null
  const cone = `<path d="M${C} ${C} L${C - 24} ${C - 41.6} A48 48 0 0 1 ${C + 24} ${C - 41.6} Z" fill="${ring}" fill-opacity="${unset ? 0.12 : 0.28}" stroke="${ring}" stroke-opacity=".75" stroke-width="1.5"${unset ? ' stroke-dasharray="4 3"' : ''} transform="rotate(${rot} ${C} ${C})"/>`
  const icon = L.divIcon({
    className: 'pantau-pin',
    iconSize: [BOX, BOX],
    iconAnchor: [C, C],
    popupAnchor: [0, -r],
    html: `<svg viewBox="0 0 ${BOX} ${BOX}" width="${BOX}" height="${BOX}" aria-hidden="true" style="overflow:visible${state === 'on' ? '' : ';opacity:.85'}">
${cone}
<g class="pantau-pin-hit" style="filter:drop-shadow(0 1px 3px rgb(0 0 0 / .5))">
<circle cx="${C}" cy="${C}" r="${r}" fill="#121820" stroke="${selected ? '#F4EFE6' : ring}" stroke-width="${selected ? 4 : 3}"/>
<g transform="rotate(${rot} ${C} ${C})">
<rect x="${C - 2}" y="${C + 5}" width="4" height="6" fill="#A9B1BB"/>
<rect x="${C - 5}" y="${C - 6}" width="10" height="13" rx="2" fill="#F4EFE6"/>
<path d="M${C - 7.5} ${C - 5} L${C - 6} ${C - 10.5} H${C + 6} L${C + 7.5} ${C - 5} Z" fill="#F4EFE6"/>
<circle cx="${C}" cy="${C - 6.5}" r="3" fill="${ring}"/>
<circle cx="${C}" cy="${C - 6.5}" r="1.2" fill="#121820"/>
</g>
</g>
</svg>`,
  })
  cache.set(key, icon)
  return icon
}

let draft: L.DivIcon | null = null

/** Jarum lampu untuk titik sementara: beda bentuk dari kamera supaya jelas belum tersimpan. */
export function draftIcon(): L.DivIcon {
  draft ??= L.divIcon({
    className: 'pantau-pin-draft',
    iconSize: [32, 44],
    iconAnchor: [16, 42],
    html: `<svg viewBox="0 0 32 44" width="32" height="44" aria-hidden="true" style="filter:drop-shadow(0 1px 3px rgb(0 0 0 / .5))">
<path d="M16 1C7.7 1 1 7.6 1 15.8 1 27 16 43 16 43s15-16 15-27.2C31 7.6 24.3 1 16 1z" fill="#F2A93B" stroke="#121820" stroke-width="2"/>
<circle cx="16" cy="16" r="5.5" fill="#121820"/>
</svg>`,
  })
  return draft
}
