import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Camera, type Entry } from '../../lib/api'
import type { AppData } from './context'
import Peta from './Peta'

type ClickHandler = (e: { latlng: { lat: number; lng: number } }) => void
let mapClick: ClickHandler | undefined
const flyTo = vi.fn()
const fakeMap = {
  flyTo,
  getBounds: () => ({ getSouth: () => -6.3, getWest: () => 106.7, getNorth: () => -6.1, getEast: () => 106.9 }),
}

vi.mock('react-leaflet', () => ({
  MapContainer: (p: { center?: [number, number]; zoom?: number; bounds?: unknown; children: ReactNode }) => (
    <div data-testid="map" data-center={JSON.stringify(p.center ?? null)} data-zoom={p.zoom} data-bounds={JSON.stringify(p.bounds ?? null)}>
      {p.children}
    </div>
  ),
  TileLayer: () => null,
  Marker: (p: { title?: string; position: [number, number]; children?: ReactNode }) => (
    <div data-testid="marker" data-title={p.title} data-position={JSON.stringify(p.position)}>
      {p.children}
    </div>
  ),
  useMap: () => fakeMap,
  Popup: (p: { children: ReactNode }) => <div>{p.children}</div>,
  useMapEvents: (h: { click: ClickHandler }) => {
    mapClick = h.click
    return null
  },
}))

const setCameraLocation = vi.fn()
vi.mock('../../lib/api', async (orig) => ({
  ...(await orig<typeof import('../../lib/api')>()),
  setCameraLocation: (...a: unknown[]) => setCameraLocation(...a),
}))

const cam = (id: string, name: string, pos?: [number, number]): Camera => ({
  id, name, lat: pos?.[0] ?? null, lng: pos?.[1] ?? null, online: true, snapshotAt: null,
  hls: `/stream/${id}/sub/index.m3u8`, whep: `/webrtc/${id}/sub/whep`,
  snapshot: null, hlsMain: null, whepMain: null,
})

const replace = vi.fn()

function renderPeta(role: 'admin' | 'user' | null, cams: Camera[], entry: Entry = 'public') {
  const viewer = role ? { username: role === 'admin' ? 'ibu' : 'ayah', role } : null
  const ctx: AppData = {
    config: { entry, map: { lat: -2.5, lng: 118, zoom: 5 }, firebase: null, timezone: 'Asia/Jakarta', viewer },
    cameras: { state: 'ready', data: cams, reload: vi.fn(), replace },
  }
  const router = createMemoryRouter(
    [{ path: '/app', element: <Outlet context={ctx} />, children: [{ path: 'peta', element: <Peta /> }] }],
    { initialEntries: ['/app/peta'] },
  )
  render(<RouterProvider router={router} />)
}

beforeEach(() => {
  setCameraLocation.mockReset()
  replace.mockReset()
  flyTo.mockReset()
  mapClick = undefined
})
afterEach(() => vi.unstubAllGlobals())

async function startPlacing(cams: Camera[], pick?: RegExp) {
  renderPeta('admin', cams)
  await userEvent.click(screen.getByRole('button', { name: 'Atur titik' }))
  if (pick) await userEvent.click(screen.getByRole('radio', { name: pick }))
}

async function search(text: string) {
  const box = screen.getByRole('textbox', { name: 'Cari lokasi' })
  await userEvent.clear(box)
  await userEvent.type(box, text)
  await userEvent.click(screen.getByRole('button', { name: 'Cari' }))
}

const draft = () => screen.queryAllByTestId('marker').find((m) => m.dataset.title === 'Titik sementara')

describe('Peta', () => {
  it('popup titik berisi pratinjau kamera dengan tombol putar', () => {
    renderPeta(null, [cam('musholla-depan', 'Musholla depan', [-6.2, 106.8])])
    expect(screen.getByRole('button', { name: 'Putar Musholla depan' })).toBeInTheDocument()
    expect(screen.getByText('Menyala')).toBeInTheDocument()
  })

  it('kamera bertitik yang dipilih bisa diatur arahnya lalu disimpan', async () => {
    const placed = { ...cam('musholla-depan', 'Musholla depan', [-6.2, 106.8]), heading: null }
    setCameraLocation.mockResolvedValue({ ...placed, heading: 90 })
    await startPlacing([placed], /Musholla depan/)
    const slider = screen.getByRole('slider', { name: 'Arah kamera' })
    expect(screen.getByText(/0° · Utara/)).toBeInTheDocument()
    fireEvent.change(slider, { target: { value: '90' } })
    expect(screen.getByText(/90° · Timur/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Simpan arah' }))
    expect(setCameraLocation).toHaveBeenCalledWith('musholla-depan', { lat: -6.2, lng: 106.8 }, 90)
    expect(replace).toHaveBeenCalledWith({ ...placed, heading: 90 })
  })

  it('kamera tanpa titik belum bisa diatur arahnya', async () => {
    await startPlacing([cam('musholla-depan', 'Musholla depan')], /Musholla depan/)
    expect(screen.queryByRole('slider', { name: 'Arah kamera' })).not.toBeInTheDocument()
  })

  it('tanpa login tidak punya tombol Atur titik', () => {
    renderPeta(null, [cam('musholla-depan', 'Musholla depan')])
    expect(screen.queryByRole('button', { name: 'Atur titik' })).not.toBeInTheDocument()
  })

  it('tanpa koordinat: semua kamera di Belum ada titik dan peta di pusat bawaan', () => {
    renderPeta(null, [cam('musholla-depan', 'Musholla depan'), cam('musholla-dalam', 'Musholla dalam')])
    const list = screen.getByRole('list', { name: 'Belum ada titik' })
    expect(list).toHaveTextContent('Musholla depan')
    expect(list).toHaveTextContent('Musholla dalam')
    const map = screen.getByTestId('map')
    expect(map.dataset.center).toBe('[-2.5,118]')
    expect(map.dataset.zoom).toBe('5')
    expect(screen.queryAllByTestId('marker')).toHaveLength(0)
  })

  it('dengan koordinat: peta memuat semua titik dan popup punya Tonton live', () => {
    renderPeta(null, [cam('musholla-depan', 'Musholla depan', [-6.2, 106.8])])
    expect(screen.getByTestId('map').dataset.bounds).toBe('[[-6.2,106.8]]')
    expect(screen.getByRole('link', { name: 'Tonton live Musholla depan' })).toHaveAttribute('href', '/app/live?kamera=musholla-depan')
  })

  it('admin: klik peta menaruh titik sementara, baru tersimpan lewat tombol', async () => {
    const saved = cam('musholla-depan', 'Musholla depan', [-6.2, 106.8])
    setCameraLocation.mockResolvedValue(saved)
    await startPlacing([cam('musholla-depan', 'Musholla depan')], /Musholla depan/)
    await act(async () => mapClick?.({ latlng: { lat: -6.2, lng: 106.8 } }))
    expect(setCameraLocation).not.toHaveBeenCalled()
    expect(draft()?.dataset.position).toBe('[-6.2,106.8]')
    await userEvent.click(screen.getByRole('button', { name: 'Simpan titik untuk Musholla depan' }))
    expect(setCameraLocation).toHaveBeenCalledWith('musholla-depan', { lat: -6.2, lng: 106.8 })
    expect(replace).toHaveBeenCalledWith(saved)
    expect(draft()).toBeUndefined()
  })

  it('gagal simpan menampilkan alasan dari server dan titik sementara tetap ada', async () => {
    setCameraLocation.mockRejectedValue(new ApiError(403, 'Atur titik khusus admin'))
    await startPlacing([cam('musholla-depan', 'Musholla depan')], /Musholla depan/)
    await act(async () => mapClick?.({ latlng: { lat: -6.2, lng: 106.8 } }))
    await userEvent.click(screen.getByRole('button', { name: 'Simpan titik untuk Musholla depan' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Atur titik khusus admin')
    expect(replace).not.toHaveBeenCalled()
    expect(draft()).toBeDefined()
  })

  it('tempel koordinat: peta terbang ke sana dan simpan memakai koordinat itu', async () => {
    setCameraLocation.mockResolvedValue(cam('musholla-depan', 'Musholla depan', [-6.2345, 106.8123]))
    await startPlacing([cam('musholla-depan', 'Musholla depan')], /Musholla depan/)
    await search('-6.2345, 106.8123')
    expect(flyTo).toHaveBeenCalledWith([-6.2345, 106.8123], 18)
    await userEvent.click(screen.getByRole('button', { name: 'Simpan titik untuk Musholla depan' }))
    expect(setCameraLocation).toHaveBeenCalledWith('musholla-depan', { lat: -6.2345, lng: 106.8123 })
  })

  it('teks dicari di OpenStreetMap; hasil yang diklik menjadi titik sementara', async () => {
    const fetchFn = vi.fn<(url: string) => Promise<Response>>(async () =>
      new Response(JSON.stringify([{ display_name: 'Masjid Al-Ikhlas, Jalan Melati, Bogor', lat: '-6.5', lon: '106.7' }]), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchFn)
    await startPlacing([cam('musholla-depan', 'Musholla depan')], /Musholla depan/)
    await search('masjid al ikhlas')
    expect(new URL(fetchFn.mock.calls[0][0]).searchParams.get('viewbox')).toBe('106.7,-6.1,106.9,-6.3')
    await userEvent.click(await screen.findByRole('button', { name: /Masjid Al-Ikhlas/ }))
    expect(draft()?.dataset.position).toBe('[-6.5,106.7]')
    expect(flyTo).toHaveBeenCalledWith([-6.5, 106.7], 18)
    expect(screen.queryByRole('list', { name: 'Hasil pencarian' })).toBeNull()
    // Fokus pindah ke kartu titik sementara, bukan hilang ke body.
    expect(document.activeElement).toBe(screen.getByRole('region', { name: /Titik sementara/ }))
  })

  it('di HP peta ada di bawah panel: setelah lokasi dipilih, layar bergulir ke peta', async () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    await startPlacing([cam('musholla-depan', 'Musholla depan')])
    await search('-6.2, 106.8')
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'nearest' })
    expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByTestId('map').parentElement)
  })

  it('tanpa hasil memberi saran', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })))
    await startPlacing([cam('musholla-depan', 'Musholla depan')])
    await search('gang buntu')
    expect(await screen.findByText(/Tidak ada hasil untuk "gang buntu"/)).toBeInTheDocument()
  })

  it('pencarian gagal memberi jalan lain', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 503 })))
    await startPlacing([cam('musholla-depan', 'Musholla depan')])
    await search('masjid')
    expect(await screen.findByText(/Pencarian tidak bisa dihubungi/)).toBeInTheDocument()
  })

  it.each([
    ['https://maps.app.goo.gl/AbC', /Link pendek Google Maps tidak bisa dibaca/],
    ['200, 10', /Koordinat tidak valid/],
  ])('isian %s dijelaskan tanpa memindah peta', async (text, message) => {
    const fetchFn = vi.fn()
    vi.stubGlobal('fetch', fetchFn)
    await startPlacing([cam('musholla-depan', 'Musholla depan')])
    await search(text)
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(fetchFn).not.toHaveBeenCalled()
    expect(flyTo).not.toHaveBeenCalled()
  })

  it('link tanpa koordinat dijelaskan, tidak dicari', async () => {
    const fetchFn = vi.fn()
    vi.stubGlobal('fetch', fetchFn)
    await startPlacing([cam('musholla-depan', 'Musholla depan')])
    await search('https://www.google.com/maps/place/Masjid+Al-Ikhlas')
    expect(screen.getByText(/Link ini tidak berisi koordinat/)).toBeInTheDocument()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('tombol simpan menyebut kamera yang dipilih sekarang', async () => {
    await startPlacing([cam('musholla-depan', 'Musholla depan'), cam('rumah-depan', 'Rumah depan')], /Musholla depan/)
    await search('-6.2, 106.8')
    await userEvent.click(screen.getByRole('radio', { name: /Rumah depan/ }))
    expect(screen.getByRole('button', { name: 'Simpan titik untuk Rumah depan' })).toBeEnabled()
  })

  it('tanpa kamera dipilih: titik sementara ada, tombol meminta pilih kamera dulu', async () => {
    await startPlacing([cam('musholla-depan', 'Musholla depan')])
    await search('-6.2, 106.8')
    expect(screen.getByRole('button', { name: 'Pilih kamera dulu' })).toBeDisabled()
    await userEvent.click(screen.getByRole('radio', { name: /Musholla depan/ }))
    expect(screen.getByRole('button', { name: 'Simpan titik untuk Musholla depan' })).toBeEnabled()
  })

  it('Batal dan Selesai atur titik membuang titik sementara', async () => {
    await startPlacing([cam('musholla-depan', 'Musholla depan')], /Musholla depan/)
    await search('-6.2, 106.8')
    await userEvent.click(screen.getByRole('button', { name: 'Batal' }))
    expect(draft()).toBeUndefined()
    await search('-6.2, 106.8')
    await userEvent.click(screen.getByRole('button', { name: 'Selesai atur titik' }))
    expect(draft()).toBeUndefined()
  })

  it('Pakai lokasi saya hanya ada di halaman aman, dan menaruh titik sementara', async () => {
    await startPlacing([cam('musholla-depan', 'Musholla depan')])
    expect(screen.queryByRole('button', { name: 'Pakai lokasi saya' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Selesai atur titik' }))

    vi.stubGlobal('isSecureContext', true)
    const getCurrentPosition = vi.fn((ok: PositionCallback) =>
      ok({ coords: { latitude: -6.3, longitude: 106.9 } } as GeolocationPosition),
    )
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } })
    await userEvent.click(screen.getByRole('button', { name: 'Atur titik' }))
    await userEvent.click(screen.getByRole('button', { name: 'Pakai lokasi saya' }))
    expect(draft()?.dataset.position).toBe('[-6.3,106.9]')
  })

  it('hanya admin yang bisa atur titik, dari pintu mana pun', () => {
    renderPeta(null, [cam('musholla-depan', 'Musholla depan')], 'local')
    expect(screen.queryByRole('button', { name: 'Atur titik' })).toBeNull()
  })

  it('user biasa tidak punya tombol Atur titik', () => {
    renderPeta('user', [cam('musholla-depan', 'Musholla depan')], 'local')
    expect(screen.queryByRole('button', { name: 'Atur titik' })).toBeNull()
  })
})
