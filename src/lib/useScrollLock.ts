import { useEffect } from 'react'

let locks = 0
// Scrollbar klasik paling lebar sekitar 20px. Selisih yang lebih besar berarti isi halaman meluap ke samping
// (di HP), dan menjadikannya padding akan menghimpit seluruh halaman.
const MAX_SCROLLBAR_PX = 40
let saved = { overflow: '', paddingRight: '' }

/** Kunci gulir halaman selama popup terbuka. Bisa bertumpuk: dilepas setelah popup terakhir tutup. */
export function useScrollLock(active = true): void {
  useEffect(() => {
    if (!active) return
    const html = document.documentElement
    if (locks === 0) {
      saved = { overflow: html.style.overflow, paddingRight: html.style.paddingRight }
      // Ganti lebar scrollbar yang hilang supaya isi halaman tidak bergeser.
      const gap = window.innerWidth - html.clientWidth
      html.style.overflow = 'hidden'
      if (gap > 0 && gap <= MAX_SCROLLBAR_PX) html.style.paddingRight = `${gap}px`
    }
    locks += 1
    return () => {
      locks -= 1
      if (locks === 0) {
        html.style.overflow = saved.overflow
        html.style.paddingRight = saved.paddingRight
      }
    }
  }, [active])
}
