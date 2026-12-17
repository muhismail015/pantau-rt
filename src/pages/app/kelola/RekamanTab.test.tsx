import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../lib/api'
import type { AdminRecordings } from '../../../lib/recordings'
import { RekamanTab } from './RekamanTab'

const rec = vi.hoisted(() => ({ adminRecordings: vi.fn() }))
vi.mock('../../../lib/recordings', async (orig) => ({ ...(await orig<typeof import('../../../lib/recordings')>()), ...rec }))

const base: AdminRecordings = {
  state: 'ready', message: null, group: 'CCTV Rumah', count: 1200, oldest: '2026-09-02T03:00:00+00:00', backfillDone: true,
  skippedNonBot: 0,
  topics: [
    { id: 2, title: 'Musholla Depan', cameraId: 'musholla-depan', cameraName: 'Musholla depan', count: 900 },
    { id: 7, title: 'Rumah Ruang Tamu', cameraId: null, cameraName: null, count: 300 },
  ],
}

beforeEach(() => rec.adminRecordings.mockReset())

describe('RekamanTab', () => {
  it('belum disambungkan menampilkan perintah login', async () => {
    rec.adminRecordings.mockResolvedValue({ ...base, state: 'disconnected', group: null, count: 0, oldest: null, topics: [] })
    render(<RekamanTab />)
    expect(await screen.findByText('Belum disambungkan')).toBeInTheDocument()
    expect(screen.getByText('docker compose -p pantau exec -it api python -m pantau.telegram login')).toBeInTheDocument()
  })

  it('belum disambungkan karena sesi dicabut menampilkan pesannya', async () => {
    rec.adminRecordings.mockResolvedValue({
      ...base, state: 'disconnected', message: 'Sesi Telegram tidak berlaku lagi. Jalankan login ulang.', topics: [],
    })
    render(<RekamanTab />)
    expect(await screen.findByText('Sesi Telegram tidak berlaku lagi. Jalankan login ulang.')).toBeInTheDocument()
  })

  it('memindai menampilkan jumlah dan tanggal terlama', async () => {
    rec.adminRecordings.mockResolvedValue({ ...base, state: 'scanning', backfillDone: false })
    render(<RekamanTab />)
    expect(await screen.findByText('Memindai riwayat: 1.200 pesan tercatat, sudah sampai 2 September 2026')).toBeInTheDocument()
    expect(screen.getByText('Grup: CCTV Rumah')).toBeInTheDocument()
  })

  it('siap menampilkan jumlah', async () => {
    rec.adminRecordings.mockResolvedValue(base)
    render(<RekamanTab />)
    expect(await screen.findByText('Terbaru: 1.200 pesan tercatat')).toBeInTheDocument()
  })

  it('topik belum dipetakan disebut di atas tabel', async () => {
    rec.adminRecordings.mockResolvedValue(base)
    render(<RekamanTab />)
    expect(await screen.findByText('1 topik belum dipetakan. Pilih topiknya di form kamera.')).toBeInTheDocument()
    const rows = screen.getAllByRole('row')
    expect(rows[1]).toHaveTextContent('Musholla Depan')
    expect(rows[1]).toHaveTextContent('Musholla depan')
    expect(rows[2]).toHaveTextContent('Belum dipetakan')
    expect(rows[2]).toHaveTextContent('300')
  })

  it('jumlah media non-bot hanya tampil bila ada', async () => {
    rec.adminRecordings.mockResolvedValue(base)
    const { unmount } = render(<RekamanTab />)
    await screen.findByText('Terbaru: 1.200 pesan tercatat')
    expect(screen.queryByText(/selain bot/)).toBeNull()
    unmount()
    rec.adminRecordings.mockResolvedValue({ ...base, skippedNonBot: 4 })
    render(<RekamanTab />)
    expect(await screen.findByText('Media dari selain bot dilewati: 4')).toBeInTheDocument()
  })

  it('error lalu Muat ulang', async () => {
    rec.adminRecordings.mockRejectedValueOnce(new ApiError(0, 'Server Pantau tidak terjangkau')).mockResolvedValue(base)
    render(<RekamanTab />)
    expect(await screen.findByText('Server Pantau tidak terjangkau')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(await screen.findByText('Terbaru: 1.200 pesan tercatat')).toBeInTheDocument()
  })
})
