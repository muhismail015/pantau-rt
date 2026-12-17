import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LazyThumb } from './LazyThumb'

let observerCallback: IntersectionObserverCallback | undefined
let observerMargin: string | undefined
const disconnect = vi.fn()

class FakeObserver {
  constructor(cb: IntersectionObserverCallback, opts?: IntersectionObserverInit) {
    observerCallback = cb
    observerMargin = opts?.rootMargin
  }
  observe() {}
  unobserve() {}
  disconnect = disconnect
}

afterEach(() => {
  vi.unstubAllGlobals()
  observerCallback = undefined
})

describe('LazyThumb', () => {
  it('baru memuat gambar saat mendekati layar', () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    const { container } = render(<LazyThumb src="/t/1" width={320} height={180} className="w-full" />)
    const img = container.querySelector('img')!
    expect(img.getAttribute('src')).toBeNull()
    expect(img).toHaveAttribute('width', '320')
    expect(img).toHaveClass('w-full')
    expect(observerMargin).toBe('300px')
    act(() => observerCallback?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver))
    expect(img.getAttribute('src')).toBe('/t/1')
    expect(disconnect).toHaveBeenCalled()
  })

  it('tanpa IntersectionObserver langsung memuat', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const { container } = render(<LazyThumb src="/t/1" width={160} height={90} className="" />)
    expect(container.querySelector('img')!.getAttribute('src')).toBe('/t/1')
  })
})
