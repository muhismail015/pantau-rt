import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppConfig } from '../lib/api'
import { LoginError } from '../lib/auth'
import Landing from './Landing'

const getConfig = vi.fn<() => Promise<AppConfig>>()
const signIn = vi.fn()
const signOut = vi.fn(async () => {})
vi.mock('../lib/api', () => ({ getConfig: () => getConfig() }))
const loadTurnstile = vi.fn()
vi.mock('../lib/turnstile', () => ({ loadTurnstile: () => loadTurnstile() }))
vi.mock('../lib/auth', async (orig) => ({
  ...(await orig<typeof import('../lib/auth')>()),
  signIn: (...a: unknown[]) => signIn(...a),
  signOut: () => signOut(),
  warmAuth: () => {},
}))

const FIREBASE = { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'a' }
const base: AppConfig = { entry: 'public', map: { lat: 0, lng: 0, zoom: 5 }, firebase: FIREBASE, viewer: null, timezone: 'Asia/Jakarta' }

function renderLanding(state?: unknown) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <Landing /> },
      { path: '/app', element: <p>dashboard</p> },
    ],
    { initialEntries: [{ pathname: '/', state }] },
  )
  render(<RouterProvider router={router} />)
}

beforeEach(() => {
  getConfig.mockReset().mockResolvedValue(base)
  signIn.mockReset()
  signOut.mockClear()
})

describe('Landing', () => {
  it('menampilkan nama Pantau RT beserta kepanjangannya', () => {
    renderLanding()
    expect(screen.getByRole('img', { name: 'Pantau RT' })).toBeInTheDocument()
    expect(screen.getByText('Pantau Tertib Aman Untuk Rukun Tetangga')).toBeInTheDocument()
  })

  it('punya satu judul utama', () => {
    renderLanding()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('Masuk sebagai publik membuka dashboard', async () => {
    renderLanding()
    await userEvent.click(screen.getByRole('link', { name: 'Masuk sebagai publik' }))
    expect(await screen.findByText('dashboard')).toBeInTheDocument()
  })

  it('tanpa Firebase di server, Masuk dengan akun nonaktif', async () => {
    getConfig.mockResolvedValue({ ...base, firebase: null })
    renderLanding()
    expect(await screen.findByText('Belum tersedia')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Masuk dengan akun' })).toBeDisabled()
  })

  it('site key Turnstile dari server dipakai form login', async () => {
    const render = vi.fn(() => 'w1')
    loadTurnstile.mockResolvedValue({ render, reset: vi.fn(), remove: vi.fn() })
    getConfig.mockResolvedValue({ ...base, turnstileSiteKey: '0xKUNCI' })
    renderLanding()
    await userEvent.click(await screen.findByRole('button', { name: 'Masuk dengan akun' }))
    await vi.waitFor(() => expect(render).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ sitekey: '0xKUNCI' })))
    expect(screen.getByRole('button', { name: 'Masuk' })).toBeDisabled()
  })

  it('form login terbuka di tempat dan masuk ke dashboard', async () => {
    signIn.mockResolvedValue({ uid: 'u', username: 'ayah' })
    renderLanding()
    await userEvent.click(await screen.findByRole('button', { name: 'Masuk dengan akun' }))
    const username = screen.getByLabelText('Username')
    expect(username).toHaveFocus()
    await userEvent.type(username, 'ayah')
    await userEvent.type(screen.getByLabelText('Password'), 'rahasia123')
    await userEvent.click(screen.getByRole('button', { name: 'Masuk' }))
    expect(signIn).toHaveBeenCalledWith('ayah', 'rahasia123')
    expect(await screen.findByText('dashboard')).toBeInTheDocument()
  })

  it.each([
    ['wrong-credentials', 'Username atau password salah'],
    ['disabled', 'Akun ini dinonaktifkan'],
    ['too-many', 'Terlalu banyak percobaan, coba lagi beberapa menit lagi'],
    ['network', 'Tidak bisa menghubungi server login'],
  ] as const)('error %s tampil sebagai alert', async (code, message) => {
    signIn.mockRejectedValue(new LoginError(code))
    renderLanding()
    await userEvent.click(await screen.findByRole('button', { name: 'Masuk dengan akun' }))
    await userEvent.type(screen.getByLabelText('Username'), 'ayah')
    await userEvent.type(screen.getByLabelText('Password'), 'salahsalah')
    await userEvent.click(screen.getByRole('button', { name: 'Masuk' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
  })

  it('Batal menutup form dan mengembalikan fokus', async () => {
    renderLanding()
    await userEvent.click(await screen.findByRole('button', { name: 'Masuk dengan akun' }))
    await userEvent.click(screen.getByRole('button', { name: 'Batal' }))
    expect(screen.queryByLabelText('Username')).toBeNull()
    expect(screen.getByRole('button', { name: 'Masuk dengan akun' })).toHaveFocus()
  })

  it('sudah login: tawarkan lanjut dan keluar', async () => {
    getConfig.mockResolvedValue({ ...base, viewer: { username: 'ayah', role: 'user' } })
    renderLanding()
    expect(await screen.findByRole('link', { name: 'Lanjut sebagai ayah' })).toHaveAttribute('href', '/app')
    await userEvent.click(screen.getByRole('button', { name: 'Keluar' }))
    expect(signOut).toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Masuk dengan akun' })).toBeEnabled()
  })

  it('menampilkan pemberitahuan sesi berakhir', async () => {
    renderLanding({ notice: 'Sesi berakhir, silakan masuk lagi' })
    expect(await screen.findByRole('status')).toHaveTextContent('Sesi berakhir, silakan masuk lagi')
  })

  it('tombol jeda menghentikan dan melanjutkan animasi', async () => {
    renderLanding()
    const btn = screen.getByRole('button', { name: 'Jeda animasi' })
    expect(btn).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(btn)
    expect(screen.getByRole('button', { name: 'Lanjutkan animasi' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('menampilkan dukungan Suika Studio dengan tautan ke suikastd.dev', async () => {
    renderLanding()
    expect(await screen.findByRole('link', { name: 'Suika Studio' })).toHaveAttribute('href', 'https://www.suikastd.dev')
  })
})
