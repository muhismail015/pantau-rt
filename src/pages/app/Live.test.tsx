import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Camera } from '../../lib/api'
import type { AppData } from './context'
import Live from './Live'

vi.mock('../../components/CameraPlayer', () => ({
  CameraPlayer: (p: { camera: Camera; autoPlay: boolean; size?: string; quality?: string; onExpand?: () => void }) => (
    <div data-testid={`tile-${p.size ?? 'tile'}`} data-autoplay={String(p.autoPlay)} data-quality={p.quality ?? 'sub'}>
      {p.onExpand && (
        <button type="button" onClick={p.onExpand}>
          Perbesar {p.camera.name}
        </button>
      )}
    </div>
  ),
}))

const cam = (id: string, name: string): Camera => ({
  id, name, lat: null, lng: null, online: true, snapshotAt: null, hls: `/stream/${id}/sub/index.m3u8`, whep: `/webrtc/${id}/sub/whep`,
  snapshot: null, hlsMain: null, whepMain: null,
})
const cams = [cam('musholla-depan', 'Musholla depan'), cam('musholla-dalam', 'Musholla dalam')]

function renderAt(path = '/app/live', list: Camera[] = cams) {
  const ctx: AppData = {
    config: { entry: 'public', map: { lat: 0, lng: 0, zoom: 5 }, firebase: null, timezone: 'Asia/Jakarta', viewer: null },
    cameras: { state: 'ready', data: list, reload: vi.fn(), replace: vi.fn() },
  }
  const router = createMemoryRouter(
    [{ path: '/app', element: <Outlet context={ctx} />, children: [{ path: 'live', element: <Live /> }] }],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
}

const autoplays = () => screen.getAllByTestId('tile-tile').map((t) => t.dataset.autoplay)

describe('Live', () => {
  it('default klik dulu, Putar semua menyalakan semua tile dan disimpan', async () => {
    renderAt()
    expect(autoplays()).toEqual(['false', 'false'])
    const btn = screen.getByRole('button', { name: 'Putar semua' })
    expect(btn).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(btn)
    expect(autoplays()).toEqual(['true', 'true'])
    expect(localStorage.getItem('pantau.live.autoPlay')).toBe('true')
    expect(screen.getByRole('button', { name: 'Hentikan semua' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('membaca pilihan tersimpan saat dibuka', () => {
    localStorage.setItem('pantau.live.autoPlay', 'true')
    renderAt()
    expect(autoplays()).toEqual(['true', 'true'])
  })

  it('?kamera membuka dialog kamera itu, Escape menutup', async () => {
    renderAt('/app/live?kamera=musholla-depan')
    const dialog = screen.getByRole('dialog', { name: 'Musholla depan' })
    expect(screen.getByTestId('tile-large')).toHaveAttribute('data-autoplay', 'true')
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('Perbesar membuka dialog, Tutup mengembalikan fokus', async () => {
    renderAt()
    const trigger = screen.getByRole('button', { name: 'Perbesar Musholla dalam' })
    await userEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: 'Musholla dalam' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('menutup dialog secara native dulu supaya fokus bisa kembali (halaman tidak lagi inert)', async () => {
    const proto = HTMLDialogElement.prototype as HTMLDialogElement & { close: () => void }
    const original = proto.close
    const close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open')
    })
    proto.close = close
    try {
      renderAt('/app/live?kamera=musholla-depan')
      await userEvent.keyboard('{Escape}')
      expect(close).toHaveBeenCalled()
    } finally {
      proto.close = original
    }
  })

  it('kamera dengan kualitas utama menawarkan Utama dan Sub, default Utama', async () => {
    const home = { ...cam('rumah-depan', 'Rumah depan'), hlsMain: '/stream/rumah-depan/main/index.m3u8', whepMain: '/webrtc/rumah-depan/main/whep' }
    renderAt('/app/live?kamera=rumah-depan', [home])
    const utama = await screen.findByRole('radio', { name: 'Utama' })
    expect(utama).toBeChecked()
    expect(screen.getByTestId('tile-large').dataset.quality).toBe('main')
    await userEvent.click(screen.getByRole('radio', { name: 'Sub' }))
    expect(screen.getByTestId('tile-large').dataset.quality).toBe('sub')
  })

  it('tanpa kualitas utama tidak ada pilihan', async () => {
    renderAt('/app/live?kamera=musholla-depan')
    await screen.findByTestId('tile-large')
    expect(screen.queryByRole('radio')).toBeNull()
  })
})
