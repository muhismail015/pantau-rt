const pad = (n: number) => String(n).padStart(2, '0')

/** pantau-musholla-depan-20261217-090503.jpg (jam lokal perangkat). */
export function fileName(cameraName: string, at: Date, ext: string): string {
  const slug = cameraName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kamera'
  const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`
  return `pantau-${slug}-${stamp}.${ext}`
}

/** Unduh lewat tautan sementara; URL harus satu origin supaya atribut download dipatuhi. */
export function downloadFile(href: string, name: string): void {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  a.rel = 'noopener'
  document.body.append(a)
  a.click()
  a.remove()
}

/** Gambar dari bingkai video yang sedang tampil. Null bila belum ada bingkai atau kanvas ditolak. */
export function captureFrame(video: HTMLVideoElement): Promise<Blob | null> {
  const w = video.videoWidth
  const h = video.videoHeight
  if (!w || !h) return Promise.resolve(null)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  try {
    canvas.getContext('2d')?.drawImage(video, 0, 0, w, h)
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92))
  } catch {
    return Promise.resolve(null)
  }
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  downloadFile(url, name)
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

type IosVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void }
type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> }

/**
 * Layar penuh untuk kotak video, lalu minta HP berputar mendatar (Android Chrome).
 * iPhone tidak punya Fullscreen API untuk elemen biasa: pakai layar penuh bawaan videonya,
 * yang ikut berputar mengikuti posisi HP.
 */
export async function toggleFullscreen(el: HTMLElement, video?: HTMLVideoElement | null): Promise<void> {
  if (document.fullscreenElement) {
    await document.exitFullscreen?.().catch(() => {})
    return
  }
  if (typeof el.requestFullscreen === 'function') {
    try {
      await el.requestFullscreen()
    } catch {
      return
    }
    const orientation = screen.orientation as LockableOrientation | undefined
    await orientation?.lock?.('landscape').catch(() => {})
    return
  }
  ;(video as IosVideo | null | undefined)?.webkitEnterFullscreen?.()
}

/** Lepas kunci mendatar setelah keluar layar penuh (tombol Kembali atau Esc). */
export function unlockOrientationOnExit(): () => void {
  const onChange = () => {
    if (!document.fullscreenElement) screen.orientation?.unlock?.()
  }
  document.addEventListener('fullscreenchange', onChange)
  return () => document.removeEventListener('fullscreenchange', onChange)
}
