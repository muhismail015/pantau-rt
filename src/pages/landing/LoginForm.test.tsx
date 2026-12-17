import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginError } from '../../lib/auth'
import { LoginForm } from './LoginForm'

const signIn = vi.fn()
vi.mock('../../lib/auth', async (orig) => ({
  ...(await orig<typeof import('../../lib/auth')>()),
  signIn: (...a: unknown[]) => signIn(...a),
}))

type Opts = { sitekey: string; callback: (t: string) => void; 'expired-callback': () => void; 'error-callback': () => void }
let opts: Opts | undefined
const widget = { render: vi.fn((_el: HTMLElement, o: Opts) => ((opts = o), 'w1')), reset: vi.fn(), remove: vi.fn() }
const loadTurnstile = vi.fn()
vi.mock('../../lib/turnstile', () => ({ loadTurnstile: () => loadTurnstile() }))

beforeEach(() => {
  opts = undefined
  signIn.mockReset()
  loadTurnstile.mockReset().mockResolvedValue(widget)
  widget.render.mockClear()
  widget.reset.mockClear()
  widget.remove.mockClear()
})

async function fill() {
  await userEvent.type(screen.getByLabelText('Username'), 'ayah')
  await userEvent.type(screen.getByLabelText('Password'), 'rahasia')
}

describe('LoginForm dengan Turnstile', () => {
  it('tanpa site key tidak memuat Turnstile', async () => {
    render(<LoginForm onSuccess={vi.fn()} onCancel={vi.fn()} turnstileSiteKey={null} />)
    await fill()
    expect(screen.getByRole('button', { name: 'Masuk' })).toBeEnabled()
    expect(loadTurnstile).not.toHaveBeenCalled()
  })

  it('tombol Masuk menunggu pemeriksaan Turnstile selesai', async () => {
    const onSuccess = vi.fn()
    signIn.mockResolvedValue({ uid: 'u', username: 'ayah' })
    render(<LoginForm onSuccess={onSuccess} onCancel={vi.fn()} turnstileSiteKey="0xKUNCI" />)
    await fill()
    expect(await screen.findByRole('button', { name: 'Masuk' })).toBeDisabled()
    expect(opts?.sitekey).toBe('0xKUNCI')
    act(() => opts!.callback('token-1'))
    await userEvent.click(screen.getByRole('button', { name: 'Masuk' }))
    expect(signIn).toHaveBeenCalledWith('ayah', 'rahasia')
    expect(onSuccess).toHaveBeenCalled()
  })

  it('setelah login gagal, Turnstile diulang karena token hanya sekali pakai', async () => {
    signIn.mockRejectedValue(new LoginError('wrong-credentials'))
    render(<LoginForm onSuccess={vi.fn()} onCancel={vi.fn()} turnstileSiteKey="0xKUNCI" />)
    await fill()
    await screen.findByRole('button', { name: 'Masuk' })
    act(() => opts!.callback('token-1'))
    await userEvent.click(screen.getByRole('button', { name: 'Masuk' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Username atau password salah')
    expect(widget.reset).toHaveBeenCalledWith('w1')
    expect(screen.getByRole('button', { name: 'Masuk' })).toBeDisabled()
  })

  it('token kedaluwarsa mengunci tombol lagi', async () => {
    render(<LoginForm onSuccess={vi.fn()} onCancel={vi.fn()} turnstileSiteKey="0xKUNCI" />)
    await fill()
    await screen.findByRole('button', { name: 'Masuk' })
    act(() => opts!.callback('token-1'))
    expect(screen.getByRole('button', { name: 'Masuk' })).toBeEnabled()
    act(() => opts!['expired-callback']())
    expect(screen.getByRole('button', { name: 'Masuk' })).toBeDisabled()
  })

  it('skrip gagal dimuat: tampilkan pesan dan bisa dicoba lagi', async () => {
    loadTurnstile.mockRejectedValueOnce(new Error('blocked'))
    render(<LoginForm onSuccess={vi.fn()} onCancel={vi.fn()} turnstileSiteKey="0xKUNCI" />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Pemeriksaan keamanan gagal dimuat')
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(loadTurnstile).toHaveBeenCalledTimes(2)
    expect(widget.render).toHaveBeenCalled()
  })

  it('widget dilepas saat form ditutup', async () => {
    const view = render(<LoginForm onSuccess={vi.fn()} onCancel={vi.fn()} turnstileSiteKey="0xKUNCI" />)
    await screen.findByRole('button', { name: 'Masuk' })
    await vi.waitFor(() => expect(widget.render).toHaveBeenCalled())
    view.unmount()
    expect(widget.remove).toHaveBeenCalledWith('w1')
  })
})
