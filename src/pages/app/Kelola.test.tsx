import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { AppData } from './context'
import Kelola from './Kelola'

vi.mock('./kelola/KameraTab', () => ({ KameraTab: () => <p>isi kamera</p> }))
vi.mock('./kelola/UserTab', () => ({ UserTab: ({ me }: { me: string }) => <p>isi user {me}</p> }))
vi.mock('./kelola/RekamanTab', () => ({ RekamanTab: () => <p>isi rekaman</p> }))

function renderAs(role: 'admin' | 'user' | null, path = '/app/kelola') {
  const ctx: AppData = {
    config: {
      entry: 'public', map: { lat: 0, lng: 0, zoom: 5 }, firebase: null, timezone: 'Asia/Jakarta',
      viewer: role ? { username: role === 'admin' ? 'ibu' : 'ayah', role } : null,
    },
    cameras: { state: 'ready', data: [], reload: vi.fn(), replace: vi.fn() },
  }
  const router = createMemoryRouter(
    [{ path: '/app', element: <Outlet context={ctx} />, children: [{ path: 'kelola', element: <Kelola /> }] }],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
}

describe('Kelola', () => {
  it.each([null, 'user'] as const)('selain admin (%s) melihat pesan khusus admin', (role) => {
    renderAs(role)
    expect(screen.getByText('Halaman ini khusus admin')).toBeInTheDocument()
    expect(screen.queryByRole('tablist')).toBeNull()
  })

  it('admin: tab Kamera dan User, panah berpindah tab', async () => {
    renderAs('admin')
    const kamera = screen.getByRole('tab', { name: 'Kamera' })
    expect(kamera).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('isi kamera')).toBeInTheDocument()
    kamera.focus()
    await userEvent.keyboard('{ArrowRight}')
    const user = screen.getByRole('tab', { name: 'User' })
    expect(user).toHaveAttribute('aria-selected', 'true')
    expect(user).toHaveFocus()
    expect(screen.getByText('isi user ibu')).toBeInTheDocument()
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'tab-user')
  })

  it('tab Rekaman bisa dipilih dan panah berputar di 3 tab', async () => {
    renderAs('admin', '/app/kelola?tab=rekaman')
    const rekaman = screen.getByRole('tab', { name: 'Rekaman' })
    expect(rekaman).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('isi rekaman')).toBeInTheDocument()
    rekaman.focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Kamera' })).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'Rekaman' })).toHaveFocus()
  })
})
