import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadFile, fileName, toggleFullscreen } from './media'

afterEach(() => {
  vi.restoreAllMocks()
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
})

describe('fileName', () => {
  it('menyusun nama dari kamera dan waktu lokal', () => {
    expect(fileName('Musholla depan', new Date(2026, 11, 17, 9, 5, 3), 'jpg')).toBe('pantau-musholla-depan-20261217-090503.jpg')
  })
})

describe('downloadFile', () => {
  it('mengklik tautan dengan atribut download lalu melepasnya', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    downloadFile('/api/recordings/media/7?sig=x', 'a.mp4')
    expect(click).toHaveBeenCalledTimes(1)
    const a = click.mock.contexts[0] as HTMLAnchorElement
    expect(a.getAttribute('href')).toBe('/api/recordings/media/7?sig=x')
    expect(a.download).toBe('a.mp4')
    expect(document.querySelector('a[download]')).toBeNull()
  })
})

describe('toggleFullscreen', () => {
  it('meminta layar penuh lalu mencoba memutar ke mendatar', async () => {
    const el = document.createElement('div')
    el.requestFullscreen = vi.fn().mockResolvedValue(undefined)
    const lock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(screen, 'orientation', { configurable: true, value: { lock, unlock: vi.fn() } })
    await toggleFullscreen(el)
    expect(el.requestFullscreen).toHaveBeenCalled()
    expect(lock).toHaveBeenCalledWith('landscape')
  })

  it('keluar bila sudah layar penuh', async () => {
    const el = document.createElement('div')
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: el })
    document.exitFullscreen = vi.fn().mockResolvedValue(undefined)
    await toggleFullscreen(el)
    expect(document.exitFullscreen).toHaveBeenCalled()
  })

  it('iPhone tanpa Fullscreen API memakai layar penuh bawaan video', async () => {
    const el = document.createElement('div')
    const video = document.createElement('video') as HTMLVideoElement & { webkitEnterFullscreen?: () => void }
    video.webkitEnterFullscreen = vi.fn()
    await toggleFullscreen(el, video)
    expect(video.webkitEnterFullscreen).toHaveBeenCalled()
  })

  it('kunci orientasi yang ditolak tidak membuat gagal', async () => {
    const el = document.createElement('div')
    el.requestFullscreen = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(screen, 'orientation', { configurable: true, value: { lock: vi.fn().mockRejectedValue(new Error('no')) } })
    await expect(toggleFullscreen(el)).resolves.toBeUndefined()
  })
})
