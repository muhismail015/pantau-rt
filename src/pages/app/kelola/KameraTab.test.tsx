import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type AdminCamera } from '../../../lib/api'
import { KameraTab } from './KameraTab'

const api = vi.hoisted(() => ({
  adminListCameras: vi.fn(),
  adminCreateCamera: vi.fn(),
  adminUpdateCamera: vi.fn(),
  adminDeleteCamera: vi.fn(),
  adminTestCamera: vi.fn(),
}))
vi.mock('../../../lib/api', async (orig) => ({ ...(await orig<typeof import('../../../lib/api')>()), ...api }))

const rec = vi.hoisted(() => ({ adminRecordings: vi.fn() }))
vi.mock('../../../lib/recordings', async (orig) => ({ ...(await orig<typeof import('../../../lib/recordings')>()), ...rec }))

const TOPICS = {
  state: 'ready', message: null, group: 'CCTV Rumah', count: 10, oldest: null, backfillDone: true, skippedNonBot: 0,
  topics: [
    { id: 2, title: 'Musholla Depan', cameraId: null, cameraName: null, count: 5 },
    { id: 5, title: 'Rumah Pintu', cameraId: 'rumah-depan', cameraName: 'Rumah depan', count: 5 },
  ],
}

const pub: AdminCamera = {
  id: 'musholla-depan', name: 'Musholla depan', mainUrl: 'rtsp://u:***@h/1', subUrl: 'rtsp://u:***@h/1s',
  isPublic: true, lockedPrivate: false, transcodeSub: true, lat: null, lng: null, online: true, telegramTopic: null,
}
const home: AdminCamera = {
  id: 'rumah-depan', name: 'Rumah depan', mainUrl: 'rtsp://u:***@h/2', subUrl: null,
  isPublic: false, lockedPrivate: true, transcodeSub: false, lat: null, lng: null, online: false, telegramTopic: 5,
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  api.adminListCameras.mockResolvedValue([pub, home])
  rec.adminRecordings.mockReset()
  rec.adminRecordings.mockResolvedValue(TOPICS)
  // jsdom belum punya showModal
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
})

const row = (name: string) => screen.getByRole('listitem', { name })

describe('KameraTab', () => {
  it('memuat lalu menampilkan daftar dengan status', async () => {
    render(<KameraTab />)
    expect(screen.getByText('Memuat kamera')).toBeInTheDocument()
    expect(await screen.findByRole('listitem', { name: 'Musholla depan' })).toBeInTheDocument()
    expect(within(row('Musholla depan')).getByText('Menyala')).toBeInTheDocument()
    expect(within(row('Rumah depan')).getByText('Mati')).toBeInTheDocument()
    expect(within(row('Rumah depan')).getByText('Terkunci privat')).toBeInTheDocument()
  })

  it('kosong dan error', async () => {
    api.adminListCameras.mockResolvedValueOnce([])
    const { unmount } = render(<KameraTab />)
    expect(await screen.findByText('Belum ada kamera.')).toBeInTheDocument()
    unmount()
    api.adminListCameras.mockRejectedValueOnce(new ApiError(0, 'Server Pantau tidak terjangkau'))
    render(<KameraTab />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Server Pantau tidak terjangkau')
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(await screen.findByRole('listitem', { name: 'Musholla depan' })).toBeInTheDocument()
  })

  it('tambah kamera', async () => {
    api.adminCreateCamera.mockResolvedValue({ ...home, id: 'teras', name: 'Teras', lockedPrivate: false })
    render(<KameraTab />)
    await userEvent.click(await screen.findByRole('button', { name: 'Tambah kamera' }))
    await userEvent.type(screen.getByLabelText('Nama'), 'Teras')
    await userEvent.type(screen.getByLabelText('URL utama'), 'rtsp://admin:pw@192.168.1.9/h264')
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    expect(api.adminCreateCamera).toHaveBeenCalledWith({
      name: 'Teras', mainUrl: 'rtsp://admin:pw@192.168.1.9/h264', subUrl: undefined, transcodeSub: false,
    })
    expect(api.adminListCameras).toHaveBeenCalledTimes(2)
  })

  it('ubah: URL kosong tidak dikirim, Hapus URL sub mengirim null', async () => {
    api.adminUpdateCamera.mockResolvedValue(pub)
    render(<KameraTab />)
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah Musholla depan' }))
    expect(screen.getByLabelText('URL utama')).toHaveValue('')
    expect(screen.getByLabelText('URL utama')).toHaveAttribute('placeholder', 'rtsp://u:***@h/1')
    await userEvent.click(screen.getByLabelText('Hapus URL sub'))
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    expect(api.adminUpdateCamera).toHaveBeenCalledWith('musholla-depan', { name: 'Musholla depan', subUrl: null, transcodeSub: true })
  })

  it('saklar publik nonaktif saat terkunci, lepas kunci lewat konfirmasi', async () => {
    api.adminUpdateCamera.mockResolvedValue({ ...home, lockedPrivate: false })
    render(<KameraTab />)
    await screen.findByRole('listitem', { name: 'Rumah depan' })
    expect(within(row('Rumah depan')).getByRole('switch', { name: 'Publik' })).toBeDisabled()
    expect(within(row('Musholla depan')).getByRole('switch', { name: 'Publik' })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(within(row('Rumah depan')).getByRole('button', { name: 'Lepas kunci privat' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Rumah depan')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lepas kunci privat' }))
    expect(api.adminUpdateCamera).toHaveBeenCalledWith('rumah-depan', { lockedPrivate: false, confirmUnlock: true })
  })

  it('saklar publik mengirim perubahan', async () => {
    api.adminUpdateCamera.mockResolvedValue({ ...pub, isPublic: false })
    render(<KameraTab />)
    await screen.findByRole('listitem', { name: 'Musholla depan' })
    await userEvent.click(within(row('Musholla depan')).getByRole('switch', { name: 'Publik' }))
    expect(api.adminUpdateCamera).toHaveBeenCalledWith('musholla-depan', { isPublic: false })
  })

  it('hapus kamera lewat konfirmasi', async () => {
    api.adminDeleteCamera.mockResolvedValue(undefined)
    render(<KameraTab />)
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah Rumah depan' }))
    await userEvent.click(screen.getByRole('button', { name: 'Hapus kamera' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Kamera ini juga hilang dari izin semua user.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hapus kamera' }))
    expect(api.adminDeleteCamera).toHaveBeenCalledWith('rumah-depan')
  })

  it('tes koneksi menampilkan hasil', async () => {
    api.adminTestCamera.mockResolvedValue({ reachable: true, codec: 'h264', width: 1920, height: 1080, playable: true, message: 'Bisa diputar browser' })
    render(<KameraTab />)
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah Musholla depan' }))
    await userEvent.click(screen.getByRole('button', { name: 'Tes koneksi' }))
    expect(api.adminTestCamera).toHaveBeenCalledWith({ id: 'musholla-depan' })
    expect(await screen.findByText('Bisa diputar browser')).toBeInTheDocument()
    expect(screen.getByText('h264, 1920x1080')).toBeInTheDocument()
  })

  it('error dari server tampil di form', async () => {
    api.adminCreateCamera.mockRejectedValue(new ApiError(422, 'URL utama harus diawali rtsp://'))
    render(<KameraTab />)
    await userEvent.click(await screen.findByRole('button', { name: 'Tambah kamera' }))
    await userEvent.type(screen.getByLabelText('Nama'), 'Teras')
    await userEvent.type(screen.getByLabelText('URL utama'), 'rtsp://x')
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('URL utama harus diawali rtsp://')
  })

  it('form kamera memilih topik dan menyimpan telegramTopic', async () => {
    api.adminUpdateCamera.mockResolvedValue({ ...pub, telegramTopic: 2 })
    render(<KameraTab />)
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah Musholla depan' }))
    const select = await screen.findByLabelText('Topik Telegram')
    expect(select).toHaveValue('')
    await userEvent.selectOptions(select, '2')
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    expect(api.adminUpdateCamera).toHaveBeenCalledWith('musholla-depan', { name: 'Musholla depan', transcodeSub: true, telegramTopic: 2 })
  })

  it('topik yang dipakai kamera lain nonaktif, topik sendiri terpilih', async () => {
    render(<KameraTab />)
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah Musholla depan' }))
    const used = await screen.findByRole('option', { name: 'Rumah Pintu (dipakai Rumah depan)' })
    expect(used).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Batal' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah Rumah depan' }))
    await screen.findByRole('option', { name: 'Rumah Pintu' })
    expect(screen.getByLabelText('Topik Telegram')).toHaveValue('5')
  })

  it('topik tidak bisa dimuat: select nonaktif dengan petunjuk', async () => {
    rec.adminRecordings.mockRejectedValue(new ApiError(0, 'Server Pantau tidak terjangkau'))
    render(<KameraTab />)
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah Rumah depan' }))
    expect(await screen.findByText('Sambungkan Telegram dulu untuk memilih topik.')).toBeInTheDocument()
    const select = screen.getByLabelText('Topik Telegram')
    expect(select).toBeDisabled()
    expect(select).toHaveValue('5')
    expect(screen.getByRole('option', { name: 'Topik 5' })).toBeInTheDocument()
  })
})
