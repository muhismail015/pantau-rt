import type { AppConfig } from '../../lib/api'

type Viewer = AppConfig['viewer']

/** Teks keadaan kosong, sesuai siapa yang membuka: publik, user, atau admin. */
export function emptyCameras(viewer: Viewer, where: 'list' | 'map' = 'list'): { title: string; detail: string } {
  if (viewer?.role === 'admin') return { title: 'Belum ada kamera.', detail: 'Tambahkan kamera di menu Kelola.' }
  if (viewer) return { title: 'Belum ada kamera untuk akun ini.', detail: 'Minta admin memberi izin kamera.' }
  return {
    title: 'Belum ada kamera publik.',
    detail: `Kamera akan muncul ${where === 'map' ? 'di peta' : 'di sini'} setelah pengelola membukanya untuk umum.`,
  }
}

export function cameraNoun(viewer: Viewer): string {
  return viewer ? 'kamera' : 'kamera publik'
}
