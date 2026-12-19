const shielded = new WeakSet<HTMLElement>()
const stop = (e: Event) => e.stopPropagation()

/**
 * Leaflet 1.9 menganggap klik sebagai klik peta (dan menutup popup) bila, dari elemen yang diklik ke atas,
 * tidak ditemukan penanda popup. Tombol yang langsung diganti React saat diklik (Putar -> Memuat) sudah
 * lepas dari DOM, jadi penelusuran itu putus. Klik dihentikan di wadah popup supaya tidak pernah sampai ke peta.
 * Dipasang di wadah, bukan di isi popup, agar handler React di dalamnya tetap jalan lebih dulu.
 */
export function shieldMapClicks(el: HTMLElement | undefined | null): void {
  if (!el || shielded.has(el)) return
  el.addEventListener('click', stop)
  shielded.add(el)
}
