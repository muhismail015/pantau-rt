import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Camera } from '../lib/api'
import { CameraPlayer } from './CameraPlayer'

const startPlayer = vi.fn()
vi.mock('../lib/players', () => ({ startPlayer: (...a: unknown[]) => startPlayer(...a) }))
const media = vi.hoisted(() => ({
  downloadFile: vi.fn(),
  downloadBlob: vi.fn(),
  captureFrame: vi.fn(),
  toggleFullscreen: vi.fn(),
}))
vi.mock('../lib/media', async (orig) => ({ ...(await orig<typeof import('../lib/media')>()), ...media }))

const cam: Camera = {
  id: 'musholla-depan', name: 'Musholla depan', lat: null, lng: null, online: true, snapshotAt: null,
  hls: '/stream/musholla-depan/sub/index.m3u8', whep: '/webrtc/musholla-depan/sub/whep',
  snapshot: null, hlsMain: null, whepMain: null,
}

let observerCallback: IntersectionObserverCallback | undefined
class FakeObserver {
  constructor(cb: IntersectionObserverCallback) {
    observerCallback = cb
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}

beforeEach(() => {
  startPlayer.mockReset()
  Object.values(media).forEach((m) => m.mockReset())
  vi.stubGlobal('IntersectionObserver', FakeObserver)
})
afterEach(() => vi.unstubAllGlobals())

function setVisible(visible: boolean) {
  act(() => observerCallback?.([{ isIntersecting: visible } as IntersectionObserverEntry], {} as IntersectionObserver))
}

describe('CameraPlayer', () => {
  it('klik putar memulai, menampilkan menyambung, lalu OSD', async () => {
    let resolve!: (stop: () => void) => void
    startPlayer.mockReturnValue(new Promise((r) => (resolve = r)))
    render(<CameraPlayer camera={cam} entry="public" autoPlay={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Putar Musholla depan' }))
    expect(startPlayer).toHaveBeenCalledWith('public', cam, expect.any(HTMLVideoElement), expect.any(Object))
    expect(screen.getByRole('status')).toHaveTextContent('Memuat')
    await act(async () => resolve(vi.fn()))
    expect(screen.getByText(/MUSHOLLA DEPAN/)).toBeInTheDocument()
    expect(screen.queryByText('Memuat')).not.toBeInTheDocument()
  })

  it('gagal menampilkan pesan dan Coba lagi memanggil ulang', async () => {
    startPlayer.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(vi.fn())
    render(<CameraPlayer camera={cam} entry="public" autoPlay={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Putar Musholla depan' }))
    expect(await screen.findByText('Kamera tidak bisa diputar')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(startPlayer).toHaveBeenCalledTimes(2)
  })

  it('unmount saat diputar memanggil stop', async () => {
    const stop = vi.fn()
    startPlayer.mockResolvedValue(stop)
    const { unmount } = render(<CameraPlayer camera={cam} entry="public" autoPlay />)
    setVisible(true)
    await act(async () => {})
    unmount()
    expect(stop).toHaveBeenCalled()
  })

  it('keluar layar menghentikan stream dan kembali idle', async () => {
    const stop = vi.fn()
    startPlayer.mockResolvedValue(stop)
    render(<CameraPlayer camera={cam} entry="public" autoPlay={false} />)
    setVisible(true)
    await userEvent.click(screen.getByRole('button', { name: 'Putar Musholla depan' }))
    setVisible(false)
    expect(stop).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Putar Musholla depan' })).toBeInTheDocument()
  })

  it('autoPlay memulai tanpa klik, tapi baru saat terlihat', async () => {
    startPlayer.mockResolvedValue(vi.fn())
    render(<CameraPlayer camera={cam} entry="local" autoPlay />)
    expect(startPlayer).not.toHaveBeenCalled()
    setVisible(true)
    await act(async () => {})
    expect(startPlayer).toHaveBeenCalledWith('local', cam, expect.any(HTMLVideoElement), expect.any(Object))
  })

  it('kamera mati diberi keterangan tapi tetap bisa dicoba', () => {
    render(<CameraPlayer camera={{ ...cam, online: false }} entry="public" autoPlay={false} />)
    expect(screen.getByText('Kamera sedang mati')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Putar Musholla depan' })).toBeInTheDocument()
  })

  it('start lama yang selesai belakangan tidak mengganggu stream baru', async () => {
    let resolve1!: (stop: () => void) => void
    let resolve2!: (stop: () => void) => void
    startPlayer
      .mockReturnValueOnce(new Promise((r) => (resolve1 = r)))
      .mockReturnValueOnce(new Promise((r) => (resolve2 = r)))
    render(<CameraPlayer camera={cam} entry="public" autoPlay={false} />)
    setVisible(true)
    await userEvent.click(screen.getByRole('button', { name: 'Putar Musholla depan' }))
    setVisible(false)
    setVisible(true)
    await userEvent.click(screen.getByRole('button', { name: 'Putar Musholla depan' }))
    const [, , video1] = startPlayer.mock.calls[0]
    const [, , video2] = startPlayer.mock.calls[1]
    expect(video2).not.toBe(video1)
    const stop1 = vi.fn()
    const stop2 = vi.fn()
    await act(async () => resolve2(stop2))
    await act(async () => resolve1(stop1))
    expect(stop1).toHaveBeenCalled()
    expect(stop2).not.toHaveBeenCalled()
    expect(screen.getByText(/MUSHOLLA DEPAN/)).toBeInTheDocument()
    expect(screen.queryByText('Memuat')).not.toBeInTheDocument()
  })

  it('stream yang mati setelah berjalan menampilkan error', async () => {
    const stop = vi.fn()
    startPlayer.mockResolvedValue(stop)
    render(<CameraPlayer camera={cam} entry="public" autoPlay={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Putar Musholla depan' }))
    const opts = startPlayer.mock.calls[0][3] as { onFail: () => void }
    act(() => opts.onFail())
    expect(screen.getByText('Kamera tidak bisa diputar')).toBeInTheDocument()
    expect(stop).toHaveBeenCalled()
  })

  it('autoPlay berhenti saat keluar layar lalu menyala lagi saat terlihat', async () => {
    const stop = vi.fn()
    startPlayer.mockResolvedValue(stop)
    render(<CameraPlayer camera={cam} entry="public" autoPlay />)
    setVisible(true)
    await act(async () => {})
    setVisible(false)
    expect(stop).toHaveBeenCalledTimes(1)
    setVisible(true)
    await act(async () => {})
    expect(startPlayer).toHaveBeenCalledTimes(2)
  })

  it('tab disembunyikan menghentikan stream, autoPlay menyala lagi saat tab kembali', async () => {
    const stop = vi.fn()
    startPlayer.mockResolvedValue(stop)
    render(<CameraPlayer camera={cam} entry="public" autoPlay />)
    setVisible(true)
    await act(async () => {})
    const setHidden = (hidden: boolean) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
    }
    try {
      setHidden(true)
      expect(stop).toHaveBeenCalledTimes(1)
      setHidden(false)
      await act(async () => {})
      expect(startPlayer).toHaveBeenCalledTimes(2)
    } finally {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    }
  })

  it('kualitas utama memakai URL utama dan meneruskan getToken', async () => {
    startPlayer.mockReturnValue(new Promise(() => {}))
    const withMain = { ...cam, hlsMain: '/stream/musholla-depan/main/index.m3u8', whepMain: '/webrtc/musholla-depan/main/whep' }
    render(<CameraPlayer camera={withMain} entry="local" autoPlay={false} quality="main" />)
    await userEvent.click(screen.getByRole('button', { name: 'Putar Musholla depan' }))
    const [, used, , opts] = startPlayer.mock.calls[0]
    expect(used.hls).toBe('/stream/musholla-depan/main/index.m3u8')
    expect(used.whep).toBe('/webrtc/musholla-depan/main/whep')
    expect(typeof opts.getToken).toBe('function')
  })

  it('kualitas utama tanpa URL utama tetap memakai sub', async () => {
    startPlayer.mockReturnValue(new Promise(() => {}))
    render(<CameraPlayer camera={cam} entry="public" autoPlay={false} quality="main" />)
    await userEvent.click(screen.getByRole('button', { name: 'Putar Musholla depan' }))
    expect(startPlayer.mock.calls[0][1].hls).toBe('/stream/musholla-depan/sub/index.m3u8')
  })

  it('unduh snapshot sebelum diputar memakai gambar diam dari server', async () => {
    const withSnap = { ...cam, snapshot: '/api/cameras/musholla-depan/snapshot.jpg', snapshotAt: '2026-12-17T02:05:03Z' }
    render(<CameraPlayer camera={withSnap} entry="public" autoPlay={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Unduh snapshot Musholla depan' }))
    expect(media.downloadFile).toHaveBeenCalledWith(
      expect.stringContaining('/api/cameras/musholla-depan/snapshot.jpg'),
      expect.stringMatching(/^pantau-musholla-depan-\d{8}-\d{6}\.jpg$/),
    )
  })

  it('unduh snapshot saat diputar mengambil bingkai video yang tampil', async () => {
    startPlayer.mockResolvedValue(vi.fn())
    const blob = new Blob(['x'], { type: 'image/jpeg' })
    media.captureFrame.mockResolvedValue(blob)
    render(<CameraPlayer camera={cam} entry="public" autoPlay={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Putar Musholla depan' }))
    await userEvent.click(screen.getByRole('button', { name: 'Unduh snapshot Musholla depan' }))
    expect(media.captureFrame).toHaveBeenCalledWith(expect.any(HTMLVideoElement))
    expect(media.downloadBlob).toHaveBeenCalledWith(blob, expect.stringMatching(/\.jpg$/))
  })

  it('tanpa snapshot dan belum diputar, tombol unduh tidak ada', () => {
    render(<CameraPlayer camera={cam} entry="public" autoPlay={false} />)
    expect(screen.queryByRole('button', { name: /Unduh snapshot/ })).not.toBeInTheDocument()
  })

  it('layar penuh memutar kamera dan meminta layar penuh pada kotaknya', async () => {
    startPlayer.mockReturnValue(new Promise(() => {}))
    render(<CameraPlayer camera={cam} entry="public" autoPlay={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Layar penuh Musholla depan' }))
    expect(media.toggleFullscreen).toHaveBeenCalledWith(expect.any(HTMLDivElement), expect.any(HTMLVideoElement))
    expect(startPlayer).toHaveBeenCalledTimes(1)
  })
})
