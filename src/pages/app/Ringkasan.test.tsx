import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Camera } from '../../lib/api'
import type { RecordingSummary } from '../../lib/recordings'
import type { CamerasResource } from '../../lib/useApi'
import type { AppData } from './context'
import Ringkasan from './Ringkasan'

const getRecordingSummary = vi.fn<() => Promise<RecordingSummary>>()

vi.mock('../../lib/recordings', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/recordings')>()
  return { ...real, getRecordingSummary: () => getRecordingSummary() }
})

vi.mock('react-leaflet', () => ({
  MapContainer: (p: { center?: [number, number]; bounds?: unknown; children: ReactNode }) => (
    <div data-testid="map" data-center={JSON.stringify(p.center ?? null)} data-bounds={JSON.stringify(p.bounds ?? null)}>
      {p.children}
    </div>
  ),
  TileLayer: () => null,
  Marker: (p: { title?: string; children?: ReactNode }) => (
    <div data-testid="marker" data-title={p.title}>
      {p.children}
    </div>
  ),
  Popup: (p: { children: ReactNode }) => <div>{p.children}</div>,
}))

beforeEach(() => {
  getRecordingSummary.mockReset()
  getRecordingSummary.mockResolvedValue({ connected: false, today: 0, week: 0, latest: [] })
})

const base: Camera = {
  id: 'musholla-depan', name: 'Musholla depan', lat: null, lng: null, online: true,
  snapshotAt: '2026-12-17T07:02:11Z', hls: '/stream/musholla-depan/sub/index.m3u8', whep: '/webrtc/musholla-depan/sub/whep',
  snapshot: '/api/cameras/musholla-depan/snapshot.jpg', hlsMain: null, whepMain: null,
}

function renderWith(cameras: CamerasResource, viewer: AppData['config']['viewer'] = null) {
  const ctx: AppData = { config: { entry: 'public', map: { lat: 0, lng: 0, zoom: 5 }, firebase: null, timezone: 'Asia/Jakarta', viewer }, cameras }
  const router = createMemoryRouter(
    [{ path: '/app', element: <Outlet context={ctx} />, children: [{ index: true, element: <Ringkasan /> }] }],
    { initialEntries: ['/app'] },
  )
  render(<RouterProvider router={router} />)
}

const ready = (data: Camera[]): CamerasResource => ({ state: 'ready', data, reload: vi.fn(), replace: vi.fn() })

describe('Ringkasan', () => {
  it('kalimat status menghitung kamera yang menyala', () => {
    renderWith(ready([base, { ...base, id: 'b', name: 'B', online: false }, { ...base, id: 'c', name: 'C', online: null }]))
    expect(screen.getByText('1 dari 3 kamera publik menyala')).toBeInTheDocument()
    expect(screen.getByText('Status belum dicek')).toBeInTheDocument()
  })

  it('kamera tanpa snapshot menampilkan Belum ada gambar', () => {
    renderWith(ready([{ ...base, snapshotAt: null }]))
    expect(screen.getByText('Belum ada gambar')).toBeInTheDocument()
  })

  it('tautan Tonton live menuju kamera itu', () => {
    renderWith(ready([base]))
    expect(screen.getByRole('link', { name: 'Tonton live Musholla depan' })).toHaveAttribute('href', '/app/live?kamera=musholla-depan')
  })

  it('error menampilkan Coba lagi yang memanggil reload', async () => {
    const reload = vi.fn()
    renderWith({ state: 'error', error: new ApiError(0, 'Server Pantau tidak terjangkau'), reload, replace: vi.fn() })
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(reload).toHaveBeenCalled()
  })

  it('daftar kosong', () => {
    renderWith(ready([]))
    expect(screen.getByText('Belum ada kamera publik.')).toBeInTheDocument()
  })

  it('akun login: tidak menyebut kamera publik', () => {
    renderWith(ready([{ ...base, online: true }]), { username: 'ayah', role: 'user' })
    expect(screen.getByText('1 dari 1 kamera menyala')).toBeInTheDocument()
  })

  it('akun login tanpa kamera: arahkan ke admin', () => {
    renderWith(ready([]), { username: 'ayah', role: 'user' })
    expect(screen.getByText('Belum ada kamera untuk akun ini.')).toBeInTheDocument()
    expect(screen.getByText('Minta admin memberi izin kamera.')).toBeInTheDocument()
  })

  it('bagian rekaman tidak tampil bila belum tersambung', async () => {
    renderWith(ready([base]))
    await waitFor(() => expect(getRecordingSummary).toHaveBeenCalled())
    expect(screen.queryByRole('heading', { name: 'Rekaman' })).toBeNull()
  })

  it('menampilkan jumlah dan tautan ke playback', async () => {
    getRecordingSummary.mockResolvedValue({
      connected: true, today: 4, week: 31,
      latest: [
        { cameraId: 'musholla-depan', cameraName: 'Musholla depan', at: '2026-12-17T07:02:11Z', label: 'person', thumb: '/t/1', date: '2026-12-17' },
        { cameraId: 'musholla-dalam', cameraName: 'Musholla dalam', at: '2026-12-16T23:00:00Z', label: null, thumb: null, date: '2026-12-17' },
      ],
    })
    renderWith(ready([base]))
    expect(await screen.findByRole('heading', { name: 'Rekaman' })).toBeInTheDocument()
    expect(screen.getByText('4 kejadian hari ini, 31 dalam 7 hari terakhir')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Buka rekaman Musholla depan 14:02:11' })
    expect(link).toHaveAttribute('href', '/app/playback?kamera=musholla-depan&tanggal=2026-12-17')
    expect(screen.getByText('orang')).toBeInTheDocument()
    expect(screen.getByText('gerakan')).toBeInTheDocument()
    expect(screen.getByText('Tanpa foto')).toBeInTheDocument()
  })

  it('error ringkasan tidak mengganggu daftar kamera', async () => {
    getRecordingSummary.mockRejectedValue(new ApiError(0, 'Server Pantau tidak terjangkau'))
    renderWith(ready([base]))
    await waitFor(() => expect(getRecordingSummary).toHaveBeenCalled())
    expect(screen.getByText('1 dari 1 kamera publik menyala')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Rekaman' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('publik: peta tampil dulu, daftar kamera di bawahnya', async () => {
    renderWith(ready([{ ...base, lat: -6.2, lng: 106.8 }, { ...base, id: 'b', name: 'B' }]))
    const mapRegion = screen.getByRole('region', { name: 'Peta kamera' })
    const map = await screen.findByTestId('map')
    expect(mapRegion).toContainElement(map)
    expect(map.dataset.bounds).toBe('[[-6.2,106.8]]')
    expect(screen.getAllByTestId('marker').map((m) => m.dataset.title)).toEqual(['Musholla depan'])
    expect(screen.getByText('1 kamera belum ditandai di peta.')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Daftar kamera' })
    expect(mapRegion.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('publik tanpa titik: peta di pusat bawaan', async () => {
    renderWith(ready([base]))
    expect((await screen.findByTestId('map')).dataset.center).toBe('[0,0]')
  })

  it('akun login: Ringkasan tanpa peta', async () => {
    renderWith(ready([{ ...base, lat: -6.2, lng: 106.8 }]), { username: 'ayah', role: 'user' })
    await waitFor(() => expect(getRecordingSummary).toHaveBeenCalled())
    expect(screen.queryByRole('region', { name: 'Peta kamera' })).toBeNull()
    expect(screen.queryByTestId('map')).toBeNull()
    expect(screen.getByRole('link', { name: 'Tonton live Musholla depan' })).toBeInTheDocument()
  })
})
