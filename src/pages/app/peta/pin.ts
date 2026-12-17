import type { Camera } from '../../../lib/api'
import type { PinState } from '../cameraIcon'

// Tanpa impor Leaflet supaya Ringkasan bisa memakainya tanpa ikut mengunduh peta.
export const pinState = (c: Camera): PinState => (c.online === true ? 'on' : c.online === false ? 'off' : 'unknown')
export const statusText = (c: Camera) => (c.online === true ? 'Menyala' : c.online === false ? 'Mati' : 'Status belum dicek')
export const hasPos = (c: Camera): c is Camera & { lat: number; lng: number } => c.lat !== null && c.lng !== null
