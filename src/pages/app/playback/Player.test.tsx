import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RecordingEvent } from '../../../lib/recordings'
import { Player } from './Player'

const media = vi.hoisted(() => ({ downloadFile: vi.fn(), toggleFullscreen: vi.fn() }))
vi.mock('../../../lib/media', async (orig) => ({ ...(await orig<typeof import('../../../lib/media')>()), ...media }))
const rec = vi.hoisted(() => ({ getMediaProgress: vi.fn() }))
vi.mock('../../../lib/recordings', async (orig) => ({ ...(await orig<typeof import('../../../lib/recordings')>()), ...rec }))

const photo: RecordingEvent = {
  at: '2026-12-17T02:00:05+00:00', label: 'person', photo: '/p/1', thumb: '/t/1', video: null, duration: null,
}
const video: RecordingEvent = { ...photo, video: '/v/2', duration: 4 }

function setup(event: RecordingEvent, playing = true, mediaError = vi.fn().mockResolvedValue(false)) {
  const props = {
    event,
    cameraName: 'Musholla depan',
    tz: 'Asia/Jakarta',
    playing,
    hasPrev: true,
    hasNext: true,
    onTogglePlay: vi.fn(),
    onPlayingChange: vi.fn(),
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onEnded: vi.fn(),
    onMediaError: mediaError,
  }
  const view = render(<Player {...props} />)
  return { ...props, view }
}

afterEach(() => vi.useRealTimers())

describe('Player', () => {
  it('foto tanpa video tampil 3 detik lalu lanjut', () => {
    vi.useFakeTimers()
    const { onEnded, view } = setup(photo)
    act(() => vi.advanceTimersByTime(5000))
    expect(onEnded).not.toHaveBeenCalled() // hitungan mulai setelah foto tampil
    fireEvent.load(view.container.querySelector('img')!)
    act(() => vi.advanceTimersByTime(2999))
    expect(onEnded).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(onEnded).toHaveBeenCalledTimes(1)
  })

  it('foto tidak lanjut saat dijeda', () => {
    vi.useFakeTimers()
    const { onEnded, view } = setup(photo, false)
    fireEvent.load(view.container.querySelector('img')!)
    act(() => vi.advanceTimersByTime(5000))
    expect(onEnded).not.toHaveBeenCalled()
  })

  it('video yang belum diputar menampilkan poster tanpa status memuat', () => {
    setup(video, false)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('video yang belum diputar tidak mengunduh apa pun, supaya tidak muncul putaran memuat', () => {
    const { view, ...props } = setup(video, false)
    expect(view.container.querySelector('video')).toHaveAttribute('preload', 'none')
    view.rerender(<Player {...props} playing />)
    expect(view.container.querySelector('video')).toHaveAttribute('preload', 'auto')
  })

  it('jenis media tampil sebagai badge', () => {
    const { view } = setup(photo, false)
    expect(view.container.querySelector('[data-media="photo"]')).toHaveTextContent('Foto')
  })

  it('foto diberi tanda Foto di layar pemutar dan tanpa tombol putar', () => {
    const { view } = setup(photo, false)
    expect(view.container.querySelector('[data-stage-tag="photo"]')).toHaveTextContent('Foto')
    expect(screen.queryByRole('button', { name: 'Putar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Jeda' })).toBeNull()
  })

  it('video tidak diberi tanda foto dan tetap punya tombol putar', () => {
    const { view } = setup(video, false)
    expect(view.container.querySelector('[data-stage-tag]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Putar' })).toBeInTheDocument()
  })

  it('video yang sedang diputar menampilkan status memuat sampai siap', () => {
    const { view } = setup(video, true)
    expect(screen.getByRole('status')).toHaveTextContent('Mengambil video dari server penyimpanan')
    expect(screen.getByRole('status')).toHaveTextContent('Meminta rekaman')
    fireEvent.canPlay(view.container.querySelector('video')!)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('video selesai memanggil onEnded', () => {
    const { onEnded, view } = setup(video)
    fireEvent.ended(view.container.querySelector('video')!)
    expect(onEnded).toHaveBeenCalledTimes(1)
  })

  it('video gagal: minta URL baru dulu, lalu tampilkan galat dengan Lewati', async () => {
    const mediaError = vi.fn().mockResolvedValue(false)
    const { onNext, view } = setup(video, true, mediaError)
    await act(async () => {
      fireEvent.error(view.container.querySelector('video')!)
    })
    expect(mediaError).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toHaveTextContent('Video gagal diambil dari server penyimpanan.')
    fireEvent.click(screen.getByRole('button', { name: 'Lewati' }))
    expect(onNext).toHaveBeenCalled()
  })

  it('jeda/putar lewat kontrol bawaan video ikut menyinkronkan tombol', () => {
    const { onPlayingChange, view } = setup(video)
    const el = view.container.querySelector('video')!
    fireEvent.pause(el)
    expect(onPlayingChange).toHaveBeenLastCalledWith(false)
    fireEvent.play(el)
    expect(onPlayingChange).toHaveBeenLastCalledWith(true)
  })

  it('tombol kendali memanggil callback', () => {
    const { onPrev, onNext, onTogglePlay } = setup(video)
    fireEvent.click(screen.getByRole('button', { name: 'Kejadian sebelumnya' }))
    fireEvent.click(screen.getByRole('button', { name: 'Jeda' }))
    fireEvent.click(screen.getByRole('button', { name: 'Kejadian berikutnya' }))
    expect([onPrev, onTogglePlay, onNext].map((f) => f.mock.calls.length)).toEqual([1, 1, 1])
  })
})

describe('Player autoplay', () => {
  it('bila peramban menolak autoplay bersuara, video diputar tanpa suara', async () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }))
      .mockResolvedValue(undefined)
    const { view } = setup(video)
    const el = view.container.querySelector('video')!
    await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(2))
    expect(el.muted).toBe(true)
    play.mockRestore()
  })

  it('unduh video memakai berkas klip dengan nama kamera dan waktu kejadian', () => {
    setup(video)
    fireEvent.click(screen.getByRole('button', { name: 'Unduh video' }))
    expect(media.downloadFile).toHaveBeenCalledWith('/v/2', expect.stringMatching(/^pantau-musholla-depan-20261217-\d{6}\.mp4$/))
  })

  it('kejadian tanpa video mengunduh fotonya', () => {
    setup(photo)
    fireEvent.click(screen.getByRole('button', { name: 'Unduh foto' }))
    expect(media.downloadFile).toHaveBeenCalledWith('/p/1', expect.stringMatching(/\.jpg$/))
  })

  it('tombol layar penuh meminta layar penuh untuk kotak pemutar', () => {
    setup(video)
    fireEvent.click(screen.getByRole('button', { name: 'Layar penuh' }))
    expect(media.toggleFullscreen).toHaveBeenCalledWith(expect.any(HTMLDivElement), expect.any(HTMLVideoElement))
  })

  it('selama memuat, progres unduhan ditanyakan ke server memakai URL bertanda tangan yang sama', async () => {
    vi.useFakeTimers()
    rec.getMediaProgress.mockReset().mockResolvedValue({ state: 'downloading', received: 30, total: 100 })
    const signed: RecordingEvent = { ...video, video: '/api/recordings/media/2?v=full&c=a&exp=1&sig=x' }
    setup(signed, true)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(rec.getMediaProgress).toHaveBeenCalledWith('/api/recordings/media/2/progress?v=full&c=a&exp=1&sig=x')
    expect(screen.getByRole('status')).toHaveTextContent('30%')
  })

  it('setelah media siap, progres tidak ditanyakan lagi', async () => {
    vi.useFakeTimers()
    rec.getMediaProgress.mockReset().mockResolvedValue({ state: 'ready', received: 0, total: 0 })
    const signed: RecordingEvent = { ...video, video: '/api/recordings/media/2?v=full&c=a&exp=1&sig=x' }
    const { view } = setup(signed, true)
    fireEvent.canPlay(view.container.querySelector('video')!)
    rec.getMediaProgress.mockClear()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(rec.getMediaProgress).not.toHaveBeenCalled()
  })
})
