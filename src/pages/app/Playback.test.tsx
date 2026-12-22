import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Camera } from '../../lib/api'
import type { RecordingDay, RecordingDays, RecordingEvent } from '../../lib/recordings'
import type { AppData } from './context'
import Playback from './Playback'

const getRecordings = vi.fn<(camera: string, date: string) => Promise<RecordingDay>>()
const getRecordingDays = vi.fn<(camera: string, month: string) => Promise<RecordingDays>>()

vi.mock('../../lib/recordings', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/recordings')>()
  return {
    ...real,
    getRecordings: (camera: string, date: string) => getRecordings(camera, date),
    getRecordingDays: (camera: string, month: string) => getRecordingDays(camera, month),
  }
})

const cam = (id: string, name: string): Camera => ({
  id, name, lat: null, lng: null, online: true, snapshotAt: null, hls: '', whep: '', snapshot: null, hlsMain: null, whepMain: null,
})
const CAMS = [cam('musholla-depan', 'Musholla depan'), cam('musholla-dalam', 'Musholla dalam')]

const ev = (at: string, over: Partial<RecordingEvent> = {}): RecordingEvent => ({
  at, label: 'person', photo: `/p/${at}`, thumb: `/t/${at}`, video: `/v/${at}`, duration: 12, ...over,
})

const day = (over: Partial<RecordingDay> = {}): RecordingDay => ({
  camera: 'musholla-depan', date: '2026-12-17', mapped: true, scan: { state: 'ready', backfillDone: true }, events: [], ...over,
})

let router: ReturnType<typeof createMemoryRouter>

function renderAt(path = '/app/playback', viewer: AppData['config']['viewer'] = null, list: Camera[] = CAMS) {
  const ctx: AppData = {
    config: { entry: 'public', map: { lat: 0, lng: 0, zoom: 5 }, firebase: null, viewer, timezone: 'Asia/Jakarta' },
    cameras: { state: 'ready', data: list, reload: vi.fn(), replace: vi.fn() },
  }
  router = createMemoryRouter(
    [{ path: '/app', element: <Outlet context={ctx} />, children: [{ path: 'playback', element: <Playback /> }] }],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
}

const search = () => new URLSearchParams(router.state.location.search)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-17T05:00:00Z')) // 12:00 WIB
  getRecordings.mockReset()
  getRecordingDays.mockReset()
  getRecordingDays.mockResolvedValue({ camera: 'musholla-depan', month: '2026-12', days: ['2026-12-15', '2026-12-17'] })
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

afterEach(() => vi.useRealTimers())

describe('Playback', () => {
  it('menampilkan kejadian terbaru dulu dengan label Indonesia', async () => {
    getRecordings.mockResolvedValue(day({
      events: [ev('2026-12-17T03:30:00Z', { label: 'car' }), ev('2026-12-17T02:00:05Z')],
    }))
    renderAt()
    expect(await screen.findByText('2 kejadian')).toBeInTheDocument()
    expect(getRecordings).toHaveBeenCalledWith('musholla-depan', '2026-12-17')
    const rows = within(screen.getByRole('list', { name: 'Daftar kejadian' })).getAllByRole('listitem')
    expect(within(rows[0]).getByText('10:30:00')).toBeInTheDocument()
    expect(within(rows[0]).getByText('mobil')).toBeInTheDocument()
    expect(within(rows[1]).getByText('orang')).toBeInTheDocument()
    expect(screen.getByText('Kamis, 17 Desember 2026')).toBeInTheDocument()
  })

  it('klik baris memutar di pemutar, selesai lanjut ke kejadian berikutnya', async () => {
    getRecordings.mockResolvedValue(day({
      events: [ev('2026-12-17T03:30:00Z'), ev('2026-12-17T02:10:00Z'), ev('2026-12-17T02:00:05Z')],
    }))
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Putar 09:00:05/ }))
    const player = screen.getByTestId('pemutar')
    expect(player.querySelector('video')).toHaveAttribute('src', '/v/2026-12-17T02:00:05Z')
    expect(within(player).getByText('MUSHOLLA DEPAN')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Jeda' })).toBeInTheDocument()
    fireEvent.ended(player.querySelector('video')!)
    expect(player.querySelector('video')).toHaveAttribute('src', '/v/2026-12-17T02:10:00Z')
    fireEvent.ended(player.querySelector('video')!)
    fireEvent.ended(player.querySelector('video')!)
    expect(player.querySelector('video')).toHaveAttribute('src', '/v/2026-12-17T03:30:00Z')
    expect(screen.getByRole('button', { name: 'Kejadian berikutnya' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Putar' })).toBeInTheDocument()
  })

  it('awalnya memilih kejadian terbaru tanpa memutar', async () => {
    getRecordings.mockResolvedValue(day({ events: [ev('2026-12-17T03:30:00Z'), ev('2026-12-17T02:00:05Z')] }))
    renderAt()
    const player = await screen.findByTestId('pemutar')
    expect(player.querySelector('video')).toHaveAttribute('src', '/v/2026-12-17T03:30:00Z')
    expect(player.querySelector('video')).not.toHaveAttribute('autoplay')
    expect(screen.getByRole('button', { name: 'Putar' })).toBeInTheDocument()
  })

  it('URL kedaluwarsa: muat ulang hari lalu memutar URL baru untuk kejadian yang sama', async () => {
    getRecordings
      .mockResolvedValueOnce(day({ events: [ev('2026-12-17T03:30:00Z'), ev('2026-12-17T02:00:05Z')] }))
      .mockResolvedValue(day({
        events: [ev('2026-12-17T04:00:00Z'), ev('2026-12-17T03:30:00Z'), ev('2026-12-17T02:00:05Z', { video: '/v/2026-12-17T02:00:05Z?sig=baru' })],
      }))
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Putar 09:00:05/ }))
    const player = screen.getByTestId('pemutar')
    await act(async () => {
      fireEvent.error(player.querySelector('video')!)
    })
    await waitFor(() => expect(player.querySelector('video')).toHaveAttribute('src', '/v/2026-12-17T02:00:05Z?sig=baru'))
    expect(getRecordings).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('klik di titik ramai garis waktu membuka daftar pilihan', async () => {
    const base = Date.UTC(2026, 11, 17, 5, 0, 0) // 12:00 WIB
    getRecordings.mockResolvedValue(day({
      events: [0, 10, 20, 30, 40].map((s) => ev(new Date(base - s * 1000).toISOString())),
    }))
    renderAt()
    const track = await screen.findByTestId('garis-waktu')
    track.getBoundingClientRect = () => ({ left: 0, width: 1000, top: 0, height: 40, right: 1000, bottom: 40, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.click(track, { clientX: 500 })
    const dialog = screen.getByRole('dialog', { name: '5 kejadian sekitar 11:59:20' })
    fireEvent.click(dialog)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(track, { clientX: 500 })
    const reopened = screen.getByRole('dialog', { name: '5 kejadian sekitar 11:59:20' })
    await userEvent.click(within(reopened).getByRole('button', { name: /^Putar 11:59:40/ }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('pemutar').querySelector('video')).toHaveAttribute('src', `/v/${new Date(base - 20_000).toISOString()}`)
  })

  it('dua kejadian di detik yang sama tetap lanjut otomatis', async () => {
    getRecordings.mockResolvedValue(day({
      events: [
        ev('2026-12-17T02:00:05Z', { video: null, photo: '/p/foto', thumb: '/t/foto' }),
        ev('2026-12-17T02:00:05Z', { video: '/v/video', photo: null, thumb: null }),
        ev('2026-12-17T01:00:00Z'),
      ],
    }))
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Putar 08:00:00/ }))
    const player = screen.getByTestId('pemutar')
    fireEvent.ended(player.querySelector('video')!)
    const first = player.querySelector('video')?.getAttribute('src') ?? player.querySelector('img')?.getAttribute('src')
    if (player.querySelector('video')) fireEvent.ended(player.querySelector('video')!)
    else fireEvent.load(player.querySelector('img')!)
    await waitFor(() => {
      const now = player.querySelector('video')?.getAttribute('src') ?? player.querySelector('img')?.getAttribute('src')
      expect(now).not.toBe(first)
    }, { timeout: 4000 })
    expect(screen.getAllByRole('button', { current: true })).toHaveLength(1)
  })

  it('hasil muat ulang yang terlambat tidak menimpa tanggal yang baru dibuka', async () => {
    let finishOld: (d: RecordingDay) => void = () => {}
    getRecordings
      .mockResolvedValueOnce(day({ events: [ev('2026-12-17T02:00:05Z')] }))
      .mockImplementationOnce(() => new Promise((r) => { finishOld = r }))
      .mockResolvedValue(day({ date: '2026-12-16', events: [ev('2026-12-16T02:00:00Z')] }))
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Putar 09:00:05/ }))
    fireEvent.error(screen.getByTestId('pemutar').querySelector('video')!)
    await userEvent.click(screen.getByRole('button', { name: 'Hari sebelumnya' }))
    expect(await screen.findByRole('button', { name: /^Putar 09:00:00/ })).toBeInTheDocument()
    await act(async () => finishOld(day({ events: [ev('2026-12-17T02:00:05Z')] })))
    expect(screen.getByRole('button', { name: /^Putar 09:00:00/ })).toBeInTheDocument()
    expect(screen.queryByText('Memuat rekaman')).not.toBeInTheDocument()
  })

  it('penanda kalender baru diambil setelah daftar hari itu dimuat', async () => {
    let finish!: (d: RecordingDay) => void
    getRecordings.mockReturnValue(new Promise((r) => { finish = r }))
    renderAt()
    await act(async () => {})
    expect(getRecordingDays).not.toHaveBeenCalled()
    await act(async () => finish(day()))
    await waitFor(() => expect(getRecordingDays).toHaveBeenCalledTimes(1))
  })

  it('kalender menandai hari berekaman dan memilih tanggal', async () => {
    getRecordings.mockResolvedValue(day())
    renderAt()
    const cal = await screen.findByRole('group', { name: 'Kalender Desember 2026' })
    await waitFor(() => expect(within(cal).getByRole('button', { name: 'Selasa, 15 Desember 2026, ada rekaman' })).toBeInTheDocument())
    expect(getRecordingDays).toHaveBeenCalledWith('musholla-depan', '2026-12')
    await userEvent.click(within(cal).getByRole('button', { name: 'Selasa, 15 Desember 2026, ada rekaman' }))
    expect(search().get('tanggal')).toBe('2026-12-15')
    await waitFor(() => expect(getRecordings).toHaveBeenLastCalledWith('musholla-depan', '2026-12-15'))
  })

  it('penyimpanan bermasalah dan hari kosong tidak disebut kosong', async () => {
    getRecordings.mockResolvedValue(day({ scan: { state: 'error', backfillDone: true } }))
    renderAt()
    expect(await screen.findByText('Server penyimpanan sedang bermasalah')).toBeInTheDocument()
    expect(screen.queryByText('Belum ada rekaman di tanggal ini')).not.toBeInTheDocument()
  })

  it('kejadian foto saja tampil di pemutar sebagai foto', async () => {
    getRecordings.mockResolvedValue(day({
      events: [ev('2026-12-17T03:00:00Z', { video: null }), ev('2026-12-17T02:00:00Z', { photo: null, thumb: null })],
    }))
    renderAt()
    expect((await screen.findAllByText('Foto')).length).toBeGreaterThan(0)
    expect(screen.getByText('Tanpa foto')).toBeInTheDocument()
    expect(screen.getByTestId('pemutar').querySelector('img')).toHaveAttribute('src', '/p/2026-12-17T03:00:00Z')
  })

  it('hari berikutnya nonaktif pada hari ini, hari sebelumnya menggeser tanggal', async () => {
    getRecordings.mockResolvedValue(day())
    renderAt()
    await screen.findByText('Belum ada rekaman di tanggal ini')
    expect(screen.getByRole('button', { name: 'Hari berikutnya' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Hari sebelumnya' }))
    expect(search().get('tanggal')).toBe('2026-12-16')
    await waitFor(() => expect(getRecordings).toHaveBeenLastCalledWith('musholla-depan', '2026-12-16'))
    expect(screen.getByRole('button', { name: 'Hari berikutnya' })).toBeEnabled()
  })

  it('mengganti kamera menulis ?kamera= dan memuat ulang', async () => {
    getRecordings.mockResolvedValue(day())
    renderAt()
    await screen.findByText('Belum ada rekaman di tanggal ini')
    const group = screen.getByRole('group', { name: 'Kamera' })
    expect(within(group).getByRole('button', { name: 'Musholla depan' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(group).getByRole('button', { name: 'Musholla dalam' }))
    expect(search().get('kamera')).toBe('musholla-dalam')
    expect(within(group).getByRole('button', { name: 'Musholla dalam' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(getRecordings).toHaveBeenLastCalledWith('musholla-dalam', '2026-12-17'))
  })

  it('tanggal masa depan atau rusak di URL jatuh ke hari ini, kamera tak dikenal jatuh ke kamera pertama', async () => {
    getRecordings.mockResolvedValue(day())
    renderAt('/app/playback?kamera=rumah-depan&tanggal=2027-01-01')
    await waitFor(() => expect(getRecordings).toHaveBeenCalledWith('musholla-depan', '2026-12-17'))
    const cal = screen.getByRole('group', { name: 'Kalender Desember 2026' })
    expect(within(cal).getByRole('button', { pressed: true })).toHaveAccessibleName(/Kamis, 17 Desember 2026/)
  })

  it('belum disambungkan: pesan beda untuk admin dan publik', async () => {
    getRecordings.mockResolvedValue(day({ scan: { state: 'disconnected', backfillDone: false } }))
    renderAt('/app/playback', { username: 'ibu', role: 'admin' })
    expect(await screen.findByText('Rekaman belum disambungkan')).toBeInTheDocument()
    expect(screen.getByText('Sambungkan akun Telegram di Kelola → Rekaman.')).toBeInTheDocument()
  })

  it('belum disambungkan, publik', async () => {
    getRecordings.mockResolvedValue(day({ scan: { state: 'disconnected', backfillDone: false } }))
    renderAt()
    expect(await screen.findByText('Pengelola belum menyambungkan rekaman.')).toBeInTheDocument()
  })

  it('kamera belum dipetakan', async () => {
    getRecordings.mockResolvedValue(day({ mapped: false }))
    renderAt('/app/playback', { username: 'ibu', role: 'admin' })
    expect(await screen.findByText('Rekaman kamera ini belum dihubungkan')).toBeInTheDocument()
    expect(screen.getByText('Pilih topik Telegram-nya di Kelola → Kamera.')).toBeInTheDocument()
  })

  it('kosong saat memindai menyebut pemindaian', async () => {
    getRecordings.mockResolvedValue(day({ scan: { state: 'scanning', backfillDone: false } }))
    renderAt()
    expect(await screen.findByText('Belum ada rekaman di tanggal ini')).toBeInTheDocument()
    expect(screen.getByText('Riwayat grup masih dipindai, rekaman lama muncul bertahap.')).toBeInTheDocument()
  })

  it('daftar berisi saat memindai menampilkan pemberitahuan', async () => {
    getRecordings.mockResolvedValue(day({ scan: { state: 'scanning', backfillDone: false }, events: [ev('2026-12-17T02:00:00Z')] }))
    renderAt()
    expect(await screen.findByText('Riwayat grup sedang dipindai, rekaman lama muncul bertahap.')).toBeInTheDocument()
  })

  it('klip di bawah satu detik tidak tertulis 0 detik', async () => {
    getRecordings.mockResolvedValue(day({ events: [ev('2026-12-17T02:00:05Z', { duration: 0.4 })] }))
    renderAt()
    expect((await screen.findAllByText('Video <1 dtk')).length).toBeGreaterThan(0)
  })

  it('daftar kejadian dibatasi tingginya dan bisa digulir dengan papan ketik', async () => {
    getRecordings.mockResolvedValue(day({ events: [ev('2026-12-17T02:00:05Z')] }))
    renderAt()
    const region = await screen.findByRole('region', { name: 'Daftar kejadian, bisa digulir' })
    expect(region).toHaveAttribute('tabindex', '0')
    expect(within(region).getByRole('list', { name: 'Daftar kejadian' })).toBeInTheDocument()
  })

  it('Tampilkan 50 lagi menambah baris', async () => {
    const events = Array.from({ length: 120 }, (_, i) => ev(new Date(Date.UTC(2026, 11, 17, 4, 0, 0) - i * 60_000).toISOString()))
    getRecordings.mockResolvedValue(day({ events }))
    renderAt()
    expect(await screen.findByText('120 kejadian')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Daftar kejadian' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(50)
    await userEvent.click(screen.getByRole('button', { name: 'Tampilkan 50 lagi' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(100)
  })

  it('error menampilkan Coba lagi yang memuat ulang', async () => {
    getRecordings.mockRejectedValueOnce(new ApiError(0, 'Server Pantau tidak terjangkau')).mockResolvedValue(day())
    renderAt()
    expect(await screen.findByText('Server Pantau tidak terjangkau')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(await screen.findByText('Belum ada rekaman di tanggal ini')).toBeInTheDocument()
  })

  it('tanpa kamera menampilkan pesan kamera kosong', () => {
    renderAt('/app/playback', null, [])
    expect(screen.getByText('Belum ada kamera publik.')).toBeInTheDocument()
    expect(getRecordings).not.toHaveBeenCalled()
  })

  describe('filter tag', () => {
    const mixed = () => day({
      events: [
        ev('2026-12-17T04:00:00Z', { label: 'car' }),
        ev('2026-12-17T03:00:00Z'),
        ev('2026-12-17T02:30:00Z', { label: null }),
        ev('2026-12-17T02:00:00Z', { label: 'car' }),
        ev('2026-12-17T01:00:00Z'),
        ev('2026-12-17T00:30:00Z'),
      ],
    })
    const rows = () => within(screen.getByRole('list', { name: 'Daftar kejadian' })).getAllByRole('listitem')

    it('chip berlabel Indonesia dengan jumlah per hari', async () => {
      getRecordings.mockResolvedValue(mixed())
      renderAt()
      const group = await screen.findByRole('group', { name: 'Filter tag' })
      expect(within(group).getByRole('button', { name: 'Semua' })).toHaveAttribute('aria-pressed', 'true')
      expect(within(group).getByRole('button', { name: 'Orang 3' })).toBeInTheDocument()
      expect(within(group).getByRole('button', { name: 'Mobil 2' })).toBeInTheDocument()
      expect(within(group).getByRole('button', { name: 'Gerakan 1' })).toBeInTheDocument()
    })

    it('memilih chip menulis ?label= dan menyaring daftar serta garis waktu', async () => {
      getRecordings.mockResolvedValue(mixed())
      renderAt()
      await userEvent.click(await screen.findByRole('button', { name: 'Mobil 2' }))
      expect(search().get('label')).toBe('car')
      expect(search().get('kamera')).toBe('musholla-depan')
      expect(screen.getByText('2 kejadian')).toBeInTheDocument()
      expect(rows()).toHaveLength(2)
      // Garis waktu hanya berisi kejadian mobil: Home melompat ke mobil paling awal (09:00), bukan 07:30.
      const slider = screen.getByRole('slider', { name: 'Posisi putar' })
      fireEvent.keyDown(slider, { key: 'Home' })
      expect(slider).toHaveAttribute('aria-valuetext', '09:00:00')
      await userEvent.click(screen.getByRole('button', { name: 'Gerakan 1' }))
      expect(search().get('label')).toBe('car,lainnya')
      expect(screen.getByText('3 kejadian')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Semua' }))
      expect(search().has('label')).toBe(false)
      expect(screen.getByText('6 kejadian')).toBeInTheDocument()
    })

    it('lanjut otomatis melewati kejadian yang tersaring', async () => {
      getRecordings.mockResolvedValue(mixed())
      renderAt('/app/playback?label=car')
      await userEvent.click(await screen.findByRole('button', { name: /^Putar 09:00:00/ }))
      const player = screen.getByTestId('pemutar')
      fireEvent.ended(player.querySelector('video')!)
      expect(player.querySelector('video')).toHaveAttribute('src', '/v/2026-12-17T04:00:00Z')
      expect(screen.getByRole('button', { name: 'Kejadian berikutnya' })).toBeDisabled()
    })

    it('kejadian aktif yang tersaring pindah ke kejadian terbaru yang lolos tanpa memutar', async () => {
      getRecordings.mockResolvedValue(mixed())
      renderAt()
      await userEvent.click(await screen.findByRole('button', { name: /^Putar 10:00:00/ }))
      expect(screen.getByRole('button', { name: 'Jeda' })).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Mobil 2' }))
      const player = screen.getByTestId('pemutar')
      expect(player.querySelector('video')).toHaveAttribute('src', '/v/2026-12-17T04:00:00Z')
      expect(screen.getByRole('button', { name: 'Putar' })).toBeInTheDocument()
    })

    it('?label= di URL memilih chip sejak awal, label tak dikenal diabaikan', async () => {
      getRecordings.mockResolvedValue(mixed())
      renderAt('/app/playback?label=lainnya,ufo')
      expect(await screen.findByRole('button', { name: 'Gerakan 1' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('button', { name: 'Semua' })).toHaveAttribute('aria-pressed', 'false')
      expect(screen.getByText('1 kejadian')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /ufo/i })).not.toBeInTheDocument()
    })

    it('hanya label tak dikenal di URL berarti semua', async () => {
      getRecordings.mockResolvedValue(mixed())
      renderAt('/app/playback?label=ufo')
      expect(await screen.findByText('6 kejadian')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Semua' })).toHaveAttribute('aria-pressed', 'true')
    })

    it('filter tanpa hasil menampilkan keadaan kosong dan Tampilkan semua', async () => {
      getRecordings.mockResolvedValue(mixed())
      renderAt('/app/playback?label=dog')
      expect(await screen.findByText('Tidak ada kejadian dengan tag ini')).toBeInTheDocument()
      expect(screen.queryByTestId('pemutar')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Anjing 0' })).toHaveAttribute('aria-pressed', 'true')
      await userEvent.click(screen.getByRole('button', { name: 'Tampilkan semua' }))
      expect(search().has('label')).toBe(false)
      expect(screen.getByText('6 kejadian')).toBeInTheDocument()
      expect(screen.getByTestId('pemutar')).toBeInTheDocument()
    })

    it('ganti tanggal dan kamera mempertahankan filter', async () => {
      getRecordings.mockResolvedValue(mixed())
      renderAt('/app/playback?label=car')
      await screen.findByText('2 kejadian')
      await userEvent.click(screen.getByRole('button', { name: 'Hari sebelumnya' }))
      expect(search().get('label')).toBe('car')
      expect(search().get('tanggal')).toBe('2026-12-16')
      await userEvent.click(within(screen.getByRole('group', { name: 'Kamera' })).getByRole('button', { name: 'Musholla dalam' }))
      expect(search().get('label')).toBe('car')
    })
  })
})
