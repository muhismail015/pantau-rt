import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AlleyScene } from './AlleyScene'

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: reduce && query.includes('reduce'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AlleyScene', () => {
  it('menampilkan foto adegan dulu tanpa memasang adegan 3D', () => {
    mockReducedMotion(false)
    const { container } = render(<AlleyScene paused={false} />)
    const foto = container.querySelector('img')!
    expect(foto.getAttribute('alt')).toBe('')
    expect(foto.getAttribute('srcset')).toMatch(/870w.*1740w/)
    expect(container.querySelector('.a3-stage')).toBeNull()
  })

  it('memasang adegan 3D setelah interaksi pertama', async () => {
    mockReducedMotion(false)
    const { container } = render(<AlleyScene paused={false} />)
    fireEvent.pointerMove(window, { clientX: 10, clientY: 10 })
    await screen.findByTestId('adegan-hidup', {}, { timeout: 5000 })
    expect(container.querySelector('.a3-stage')).not.toBeNull()
  })

  it('tetap foto bila pengguna meminta gerak dikurangi', async () => {
    mockReducedMotion(true)
    const { container } = render(<AlleyScene paused={false} />)
    fireEvent.pointerMove(window, { clientX: 10, clientY: 10 })
    fireEvent.touchStart(window)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(container.querySelector('.a3-stage')).toBeNull()
    expect(container.querySelector('img')).not.toBeNull()
  })
})
