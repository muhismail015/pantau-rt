import L from 'leaflet'

export type PinState = 'on' | 'off' | 'unknown'

const RING: Record<PinState, string> = { on: '#F2A93B', off: '#A9B1BB', unknown: '#A9B1BB' }
const cache = new Map<string, L.DivIcon>()

/** Simbol logo Pantau di lingkaran gelap. Cincin kuning = menyala, abu = mati atau belum dicek. */
export function cameraIcon(state: PinState, selected = false): L.DivIcon {
  const key = `${state}-${selected}`
  const hit = cache.get(key)
  if (hit) return hit
  const size = selected ? 44 : 36
  const icon = L.divIcon({
    className: 'pantau-pin',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:#121820;border:${selected ? 4 : 3}px solid ${RING[state]};box-shadow:0 1px 4px rgb(0 0 0 / .45);display:flex;align-items:center;justify-content:center${state === 'on' ? '' : ';opacity:.85'}">
<svg viewBox="2 4 60 52" width="${size - 14}" height="${size - 14}" aria-hidden="true">
<path d="M5 30 L32 9 L59 30 L52 30 L32 15.5 L12 30 Z" fill="#B4532A"/>
<rect x="13" y="27" width="38" height="24" rx="6" fill="#F4EFE6"/>
<circle cx="32" cy="39" r="8.5" fill="${state === 'on' ? '#F2A93B' : '#A9B1BB'}"/>
<circle cx="32" cy="39" r="3.6" fill="#121820"/>
</svg></div>`,
  })
  cache.set(key, icon)
  return icon
}

let draft: L.DivIcon | null = null

/** Jarum lampu untuk titik sementara: beda bentuk dari kamera supaya jelas belum tersimpan. */
export function draftIcon(): L.DivIcon {
  draft ??= L.divIcon({
    className: 'pantau-pin',
    iconSize: [32, 44],
    iconAnchor: [16, 42],
    html: `<svg viewBox="0 0 32 44" width="32" height="44" aria-hidden="true" style="filter:drop-shadow(0 1px 3px rgb(0 0 0 / .5))">
<path d="M16 1C7.7 1 1 7.6 1 15.8 1 27 16 43 16 43s15-16 15-27.2C31 7.6 24.3 1 16 1z" fill="#F2A93B" stroke="#121820" stroke-width="2"/>
<circle cx="16" cy="16" r="5.5" fill="#121820"/>
</svg>`,
  })
  return draft
}
