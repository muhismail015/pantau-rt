import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Alley3D } from './Alley3D'

let frames: FrameRequestCallback[] = []

function flushFrames(max = 400) {
  for (let i = 0; i < max && frames.length; i++) {
    const batch = frames
    frames = []
    act(() => batch.forEach((cb) => cb(performance.now())))
  }
}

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

function setup(paused = false) {
  const { container } = render(<Alley3D paused={paused} />)
  const stage = container.querySelector<HTMLElement>('.a3-stage')!
  const scene = container.querySelector<HTMLElement>('.a3-scene')!
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 980, height: 720, right: 980, bottom: 720, x: 0, y: 0, toJSON: () => ({}) })
  return { stage, scene, sweeps: [...container.querySelectorAll<HTMLElement>('.a3-sapu')] }
}

function hover(stage: HTMLElement, x: number, y: number) {
  fireEvent.pointerEnter(stage, { pointerType: 'mouse', clientX: x, clientY: y })
  fireEvent.pointerMove(stage, { pointerType: 'mouse', clientX: x, clientY: y })
}

beforeEach(() => {
  frames = []
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  mockReducedMotion(false)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Alley3D interaktif', () => {
  it('tetap dekoratif untuk pembaca layar', () => {
    const { stage } = setup()
    expect(stage).toHaveAttribute('aria-hidden', 'true')
  })

  it('gerak kursor memiringkan adegan dan kamera mengikuti', () => {
    const { stage, scene, sweeps } = setup()
    hover(stage, 900, 650)
    flushFrames()
    expect(parseFloat(scene.style.getPropertyValue('--a3-ry'))).toBeGreaterThan(0)
    expect(parseFloat(scene.style.getPropertyValue('--a3-rx'))).toBeLessThan(0)
    expect(stage).toHaveClass('is-tracking')
    expect(sweeps[0].style.getPropertyValue('--a3-cam')).not.toBe('')
  })

  it('kursor keluar: adegan kembali ke pose awal dan sapuan kamera berjalan lagi', () => {
    const { stage, scene } = setup()
    hover(stage, 900, 650)
    flushFrames()
    fireEvent.pointerLeave(stage, { pointerType: 'mouse' })
    flushFrames()
    expect(parseFloat(scene.style.getPropertyValue('--a3-ry'))).toBe(0)
    expect(stage).not.toHaveClass('is-tracking')
    expect(frames).toHaveLength(0)
  })

  it('geser jari datar memutar sedikit lalu memantul balik', () => {
    const { stage, scene } = setup()
    fireEvent.pointerDown(stage, { pointerType: 'touch', pointerId: 1, clientX: 400, clientY: 300 })
    fireEvent.pointerMove(stage, { pointerType: 'touch', pointerId: 1, clientX: 520, clientY: 305 })
    flushFrames()
    expect(parseFloat(scene.style.getPropertyValue('--a3-ry'))).toBeGreaterThan(0)
    fireEvent.pointerUp(stage, { pointerType: 'touch', pointerId: 1 })
    flushFrames()
    expect(parseFloat(scene.style.getPropertyValue('--a3-ry'))).toBe(0)
  })

  it('geser jari tegak diabaikan supaya halaman tetap bisa digulir', () => {
    const { stage, scene } = setup()
    fireEvent.pointerDown(stage, { pointerType: 'touch', pointerId: 1, clientX: 400, clientY: 300 })
    fireEvent.pointerMove(stage, { pointerType: 'touch', pointerId: 1, clientX: 404, clientY: 380 })
    fireEvent.pointerMove(stage, { pointerType: 'touch', pointerId: 1, clientX: 520, clientY: 390 })
    flushFrames()
    expect(scene.style.getPropertyValue('--a3-ry')).toBe('')
  })

  it('saat dijeda tidak ada gerak', () => {
    const { stage, scene } = setup(true)
    hover(stage, 900, 650)
    flushFrames()
    expect(frames).toHaveLength(0)
    expect(scene.style.getPropertyValue('--a3-ry')).toBe('')
    expect(stage).not.toHaveClass('is-tracking')
  })

  it('dengan prefers-reduced-motion tidak ada gerak', () => {
    mockReducedMotion(true)
    const { stage, scene } = setup()
    hover(stage, 900, 650)
    flushFrames()
    expect(scene.style.getPropertyValue('--a3-ry')).toBe('')
    expect(stage).not.toHaveClass('is-tracking')
  })

  it('dijeda di tengah interaksi: kembali ke pose diam seketika', () => {
    const { container, rerender } = render(<Alley3D paused={false} />)
    const stage = container.querySelector<HTMLElement>('.a3-stage')!
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 980, height: 720, right: 980, bottom: 720, x: 0, y: 0, toJSON: () => ({}) })
    hover(stage, 900, 650)
    flushFrames()
    rerender(<Alley3D paused />)
    const scene = container.querySelector<HTMLElement>('.a3-scene')!
    expect(scene.style.getPropertyValue('--a3-ry')).toBe('')
    expect(stage).not.toHaveClass('is-tracking')
  })
})
