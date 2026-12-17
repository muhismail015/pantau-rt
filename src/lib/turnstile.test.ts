import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  document.head.querySelectorAll('script').forEach((s) => s.remove())
  delete (window as { turnstile?: unknown }).turnstile
  vi.resetModules()
})

const scripts = () => [...document.head.querySelectorAll<HTMLScriptElement>('script[src*="challenges.cloudflare.com"]')]

describe('loadTurnstile', () => {
  it('memasang skrip sekali dalam mode explicit lalu memberi API-nya', async () => {
    const { loadTurnstile } = await import('./turnstile')
    const a = loadTurnstile()
    const b = loadTurnstile()
    expect(scripts()).toHaveLength(1)
    expect(scripts()[0].src).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit')
    const api = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() }
    ;(window as { turnstile?: unknown }).turnstile = api
    scripts()[0].dispatchEvent(new Event('load'))
    await expect(a).resolves.toBe(api)
    await expect(b).resolves.toBe(api)
  })

  it('gagal dimuat bisa dicoba lagi', async () => {
    const { loadTurnstile } = await import('./turnstile')
    const first = loadTurnstile()
    scripts()[0].dispatchEvent(new Event('error'))
    await expect(first).rejects.toThrow()
    expect(scripts()).toHaveLength(0)
    void loadTurnstile()
    expect(scripts()).toHaveLength(1)
  })
})
