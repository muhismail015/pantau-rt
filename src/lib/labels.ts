import { Bird, Bicycle, Car, Cat, Dog, Motorcycle, PersonSimpleWalk, Waveform, type Icon } from '@phosphor-icons/react'

type LabelStyle = { color: string; icon: Icon }

// Warna terang supaya terbaca di latar gelap aplikasi: teks di atas tint-nya >= 5:1, teks gelap di atas warna penuh >= 7.7:1.
// "Orang" memakai kuning lampu, warna aksen Pantau, karena paling sering dan paling penting.
const STYLES: Record<string, LabelStyle> = {
  person: { color: '#F2A93B', icon: PersonSimpleWalk },
  car: { color: '#6CB4EE', icon: Car },
  motorcycle: { color: '#B79CF2', icon: Motorcycle },
  bicycle: { color: '#5FD0A4', icon: Bicycle },
  cat: { color: '#F59AC0', icon: Cat },
  dog: { color: '#E4A872', icon: Dog },
  bird: { color: '#A8D86E', icon: Bird },
}
const OTHER: LabelStyle = { color: '#A9B1BB', icon: Waveform }

export const labelStyle = (label: string | null): LabelStyle => (label && Object.hasOwn(STYLES, label) ? STYLES[label] : OTHER)
export const labelColor = (label: string | null): string => labelStyle(label).color

/** Warna dengan alfa, untuk tint latar dan garis badge. */
export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}
