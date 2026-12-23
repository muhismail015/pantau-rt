import { Bird, Bicycle, Car, Cat, Dog, Motorcycle, PersonSimpleWalk, Waveform, type Icon } from '@phosphor-icons/react'

import type { CSSProperties } from 'react'
import type { Tema } from './tema'

type LabelStyle = { color: string; light: string; icon: Icon }

// color: terang, untuk latar gelap (teks di atas tint-nya >= 5:1, teks gelap di atas warna penuh >= 7.7:1).
// light: versi gelapnya untuk tema terang (teks di atas tint-nya >= 4.7:1).
// "Orang" memakai kuning lampu, warna aksen Pantau, karena paling sering dan paling penting.
const STYLES: Record<string, LabelStyle> = {
  person: { color: '#F2A93B', light: '#8A4F00', icon: PersonSimpleWalk },
  car: { color: '#6CB4EE', light: '#1D5C94', icon: Car },
  motorcycle: { color: '#B79CF2', light: '#6440B0', icon: Motorcycle },
  bicycle: { color: '#5FD0A4', light: '#14704C', icon: Bicycle },
  cat: { color: '#F59AC0', light: '#A32F66', icon: Cat },
  dog: { color: '#E4A872', light: '#8A4B1C', icon: Dog },
  bird: { color: '#A8D86E', light: '#4A6B1D', icon: Bird },
}
const OTHER: LabelStyle = { color: '#A9B1BB', light: '#59636F', icon: Waveform }

export const labelStyle = (label: string | null): LabelStyle => (label && Object.hasOwn(STYLES, label) ? STYLES[label] : OTHER)
export const labelColor = (label: string | null, tema: Tema = 'gelap'): string =>
  tema === 'terang' ? labelStyle(label).light : labelStyle(label).color

/** Variabel CSS untuk kelas .lbl / .lbl-tint / .lbl-isi (index.css), yang memilih warna sesuai tema. */
export function labelVars(label: string | null): CSSProperties {
  const s = labelStyle(label)
  return { '--lbl': s.color, '--lbl-t': s.light } as CSSProperties
}
