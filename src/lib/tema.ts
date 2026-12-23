import { useCallback, useLayoutEffect, useState } from 'react'

export type Tema = 'gelap' | 'terang'

const KEY = 'pantau.tema'
// Sama dengan --color-malam tiap tema: warna bilah alamat browser HP.
const BAR: Record<Tema, string> = { gelap: '#121820', terang: '#f4efe6' }

function stored(): Tema {
  try {
    return localStorage.getItem(KEY) === 'terang' ? 'terang' : 'gelap'
  } catch {
    return 'gelap'
  }
}

/**
 * Tema dashboard, dipasang di <html data-tema> supaya dialog dan peta ikut berganti.
 * Bawaan gelap, bukan mengikuti browser. Penanda dilepas saat dashboard ditutup:
 * halaman depan selalu terang.
 */
export function useTema(): [Tema, () => void] {
  const [tema, setTema] = useState<Tema>(stored)

  useLayoutEffect(() => {
    const html = document.documentElement
    html.dataset.tema = tema
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    const before = meta?.content
    if (meta) meta.content = BAR[tema]
    return () => {
      delete html.dataset.tema
      if (meta && before !== undefined) meta.content = before
    }
  }, [tema])

  const toggle = useCallback(() => {
    setTema((t) => {
      const next: Tema = t === 'gelap' ? 'terang' : 'gelap'
      try {
        localStorage.setItem(KEY, next)
      } catch {
        // Penyimpanan diblokir: tema tetap berganti untuk sesi ini.
      }
      return next
    })
  }, [])

  return [tema, toggle]
}
