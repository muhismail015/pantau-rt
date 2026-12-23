import { act, render, screen, within } from '@testing-library/react'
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
    const links = Array.from(nav.querySelectorAll('ul a')).map((a) => a.getAttribute('href'))
    expect(links).toEqual(['/app', '/app/live', '/app/playback'])
    expect(nav.querySelector('ul')).toHaveClass('grid-cols-3')
  })

  it('publik: tautan lama /app/peta tetap terbuka', () => {
    renderAt('/app/peta')
    expect(screen.getByText('isi peta')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Peta' })).toBeNull()
  })

  it('mode publik tampil sebagai pemberitahuan di isi halaman, bukan di header', () => {
    renderAt('/app')
    expect(screen.getByRole('banner')).not.toHaveTextContent('Mode publik')
    const note = screen.getByRole('note')
    expect(note).toHaveTextContent('Mode publik')
    expect(screen.getByRole('main')).toContainElement(note)
  })

  it('akun login tanpa pemberitahuan mode publik', () => {
    useConfig.mockReturnValue({ state: 'ready', data: { entry: 'public', map: { lat: 0, lng: 0, zoom: 5 }, firebase: null, timezone: 'Asia/Jakarta', viewer: { username: 'ayah', role: 'user' } }, reload })
    renderAt('/app')
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('mode publik: Keluar minta konfirmasi dulu, Batal tetap di aplikasi', async () => {
    renderAt('/app')
    expect(screen.getByText('Mode publik')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Keluar' }))
    const dialog = screen.getByRole('dialog', { name: 'Keluar dari mode publik?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Batal' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText('halaman awal')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Keluar' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Keluar' }))
    expect(await screen.findByText('halaman awal')).toBeInTheDocument()
  })

  it('tema bawaan gelap; tombol mengganti ke terang dan pilihannya diingat', async () => {
    renderAt('/app')
    const html = document.documentElement
    expect(html.dataset.tema).toBe('gelap')
    await userEvent.click(screen.getByRole('button', { name: 'Ganti ke tema terang' }))
    expect(html.dataset.tema).toBe('terang')
    expect(localStorage.getItem('pantau.tema')).toBe('terang')
    expect(screen.getByRole('button', { name: 'Ganti ke tema gelap' })).toBeInTheDocument()
  })

  it('tema tersimpan dipakai lagi, dan dilepas saat keluar dari aplikasi', async () => {
    localStorage.setItem('pantau.tema', 'terang')
    renderAt('/app')
    expect(document.documentElement.dataset.tema).toBe('terang')
    await userEvent.click(screen.getByRole('button', { name: 'Keluar' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Keluar' }))
    expect(await screen.findByText('halaman awal')).toBeInTheDocument()
    expect(document.documentElement.dataset.tema).toBeUndefined()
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
    const links = Array.from(nav.querySelectorAll('ul a')).map((a) => a.getAttribute('href'))
    expect(links).toEqual(['/app', '/app/peta', '/app/live', '/app/playback', '/app/kelola'])
    expect(nav.querySelector('ul')).toHaveClass('grid-cols-5')
    expect(screen.getByRole('button', { name: 'Akun ibu' })).toHaveTextContent('I')
  })

  it('akun login: menu Peta ada dan tautan aktif ditandai aria-current', () => {
    asViewer('ayah', 'user')
    renderAt('/app/peta')
    const nav = screen.getByRole('navigation', { name: 'Menu utama' })
    const links = Array.from(nav.querySelectorAll('ul a')).map((a) => a.getAttribute('href'))
    expect(links).toEqual(['/app', '/app/peta', '/app/live', '/app/playback'])
    expect(nav.querySelector('ul')).toHaveClass('grid-cols-4')
    expect(screen.getByRole('link', { name: 'Peta' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Ringkasan' })).not.toHaveAttribute('aria-current')
    expect(screen.getByText('isi peta')).toBeInTheDocument()
  })

  it('user biasa tanpa Kelola, Keluar mengakhiri sesi', async () => {
    asViewer('ayah', 'user')
    renderAt('/app')
    expect(screen.queryByRole('link', { name: 'Kelola' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Keluar' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Akun ayah' }))
    expect(screen.getByText('ayah')).toBeInTheDocument()
    expect(screen.getByText('Anggota')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Keluar' }))
    const dialog = screen.getByRole('dialog', { name: 'Keluar dari akun?' })
    expect(signOut).not.toHaveBeenCalled()
    expect(screen.queryByText('Anggota')).toBeNull() // menu akun ditutup saat konfirmasi muncul
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keluar' }))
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

  it('logo menuju Ringkasan, bukan halaman login', () => {
    asViewer('ayah', 'user')
    renderAt('/app/live')
    expect(screen.getByRole('link', { name: 'Pantau RT, ke Ringkasan' })).toHaveAttribute('href', '/app')
  })

  it('menu akun tertutup lagi dengan Escape', async () => {
    asViewer('ibu', 'admin')
    renderAt('/app')
    const btn = screen.getByRole('button', { name: 'Akun ibu' })
    await userEvent.click(btn)
    expect(btn).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Admin')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(btn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Keluar' })).toBeNull()
  })

  it('sidebar bisa diciutkan dan pilihannya diingat', async () => {
    localStorage.removeItem('pantau.sidebar.collapsed')
    renderAt('/app')
    const toggle = screen.getByRole('button', { name: 'Ciutkan menu' })
    expect(toggle).not.toHaveTextContent('Ciutkan menu')
    // Di header, sebelum logo, supaya posisinya tetap saat sidebar dibuka/ditutup.
    expect(toggle.closest('header')).not.toBeNull()
    await userEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Lebarkan menu' })).toHaveAttribute('aria-expanded', 'false')
    expect(localStorage.getItem('pantau.sidebar.collapsed')).toBe('true')
    // Label tetap ada untuk pembaca layar walau disembunyikan.
    expect(screen.getByRole('link', { name: 'Ringkasan' })).toBeInTheDocument()
  })

  it('halaman awal lewat menu akun, bukan tautan lepas di sidebar; ada nama pembuat', async () => {
    asViewer('ayah', 'user')
    renderAt('/app')
    const nav = screen.getByRole('navigation', { name: 'Menu utama' })
    expect(within(nav).queryByRole('link', { name: 'Halaman awal' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Akun ayah' }))
    expect(screen.getByRole('link', { name: 'Halaman awal' })).toHaveAttribute('href', '/')
    const credits = screen.getAllByText(
      (_, el) => el?.tagName === 'P' && /^Created, Maintained & Developed by Muh\.Ismail with/.test(el.textContent ?? ''),
    )
    expect(credits.length).toBeGreaterThan(0)
    expect(credits[0]).toHaveTextContent(/with coffee$/)
    for (const link of screen.getAllByRole('link', { name: 'Suika Studio' })) {
      expect(link).toHaveAttribute('href', 'https://www.suikastd.dev')
    }
  })

  it('nama pembuat ada di footer bawah halaman, sidebar hanya berisi logo Suika Studio', async () => {
    asViewer('ayah', 'user')
    renderAt('/app')
    const nav = await screen.findByRole('navigation', { name: 'Menu utama' })
    expect(within(nav).queryByText(/Muh\.Ismail/)).toBeNull()
    expect(within(nav).getByRole('link', { name: 'Suika Studio' })).toBeInTheDocument()
    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getByText(/Created, Maintained & Developed by/)).toBeInTheDocument()
  })
})
