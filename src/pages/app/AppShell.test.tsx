import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import AppShell from './AppShell'

const useConfig = vi.fn()
const useCameras = vi.fn()
vi.mock('../../lib/useApi', () => ({ useConfig: () => useConfig(), useCameras: () => useCameras() }))
const signOut = vi.fn(async () => {})
vi.mock('../../lib/auth', () => ({ signOut: () => signOut() }))

const reload = vi.fn()

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/app',
        element: <AppShell />,
        children: [
          { index: true, element: <p>isi ringkasan</p> },
          { path: 'peta', element: <p>isi peta</p> },
          { path: 'live', element: <p>isi live</p> },
          { path: 'kelola', element: <p>isi kelola</p> },
        ],
      },
      { path: '/', element: <p>halaman awal</p> },
    ],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
}

beforeEach(() => {
  reload.mockReset()
  signOut.mockClear()
  useConfig.mockReturnValue({ state: 'ready', data: { entry: 'public', map: { lat: 0, lng: 0, zoom: 5 }, firebase: null, timezone: 'Asia/Jakarta', viewer: null }, reload })
  useCameras.mockReturnValue({ state: 'ready', data: [], reload: vi.fn(), replace: vi.fn() })
})

describe('AppShell', () => {
  it('navigasi publik tiga tujuan: peta sudah ada di Ringkasan', () => {
    renderAt('/app')
    const nav = screen.getByRole('navigation', { name: 'Menu utama' })
    const links = Array.from(nav.querySelectorAll('a')).map((a) => a.getAttribute('href'))
    expect(links).toEqual(['/app', '/app/live', '/app/playback'])
    expect(nav.querySelector('ul')).toHaveClass('grid-cols-3')
  })

  it('publik: tautan lama /app/peta tetap terbuka', () => {
    renderAt('/app/peta')
    expect(screen.getByText('isi peta')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Peta' })).toBeNull()
  })

  it('menampilkan mode publik dan tautan keluar', () => {
    renderAt('/app')
    expect(screen.getByText('Mode publik')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Keluar' })).toHaveAttribute('href', '/')
  })

  it('config gagal menampilkan error dan muat ulang', async () => {
    useConfig.mockReturnValue({ state: 'error', error: new ApiError(0, 'x'), reload })
    renderAt('/app')
    expect(screen.getByText('Server Pantau tidak terjangkau')).toBeInTheDocument()
    expect(screen.queryByText('isi ringkasan')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang' }))
    expect(reload).toHaveBeenCalled()
  })

  function asViewer(username: string, role: 'admin' | 'user') {
    useConfig.mockReturnValue({
      state: 'ready',
      data: { entry: 'public', map: { lat: 0, lng: 0, zoom: 5 }, firebase: null, timezone: 'Asia/Jakarta', viewer: { username, role } },
      reload,
    })
  }

  it('admin melihat menu Kelola dan label admin', () => {
    asViewer('ibu', 'admin')
    renderAt('/app')
    const nav = screen.getByRole('navigation', { name: 'Menu utama' })
    const links = Array.from(nav.querySelectorAll('a')).map((a) => a.getAttribute('href'))
    expect(links).toEqual(['/app', '/app/peta', '/app/live', '/app/playback', '/app/kelola'])
    expect(nav.querySelector('ul')).toHaveClass('grid-cols-5')
    expect(screen.getByText('ibu (admin)')).toBeInTheDocument()
  })

  it('akun login: menu Peta ada dan tautan aktif ditandai aria-current', () => {
    asViewer('ayah', 'user')
    renderAt('/app/peta')
    const nav = screen.getByRole('navigation', { name: 'Menu utama' })
    const links = Array.from(nav.querySelectorAll('a')).map((a) => a.getAttribute('href'))
    expect(links).toEqual(['/app', '/app/peta', '/app/live', '/app/playback'])
    expect(nav.querySelector('ul')).toHaveClass('grid-cols-4')
    expect(screen.getByRole('link', { name: 'Peta' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Ringkasan' })).not.toHaveAttribute('aria-current')
    expect(screen.getByText('isi peta')).toBeInTheDocument()
  })

  it('user biasa tanpa Kelola, Keluar mengakhiri sesi', async () => {
    asViewer('ayah', 'user')
    renderAt('/app')
    expect(screen.getByText('ayah')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Kelola' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Keluar' }))
    expect(signOut).toHaveBeenCalled()
    expect(await screen.findByText('halaman awal')).toBeInTheDocument()
  })

  it('sesi berakhir kembali ke halaman awal', async () => {
    asViewer('ayah', 'user')
    renderAt('/app')
    act(() => {
      window.dispatchEvent(new CustomEvent('pantau:session-expired', { detail: 'Sesi berakhir, silakan masuk lagi' }))
    })
    expect(await screen.findByText('halaman awal')).toBeInTheDocument()
  })
})
