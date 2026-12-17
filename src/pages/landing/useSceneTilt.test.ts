import { describe, expect, it } from 'vitest'
import { approach, cameraAngle, dragRotation, isHorizontalDrag, MAX_DRAG, MAX_TILT_X, MAX_TILT_Y, tiltFromPointer } from './useSceneTilt'

const rect = { left: 100, top: 50, width: 980, height: 720 }

describe('tiltFromPointer', () => {
  it('tengah adegan = tanpa miring', () => {
    const t = tiltFromPointer(100 + 490, 50 + 360, rect)
    expect(t.rx).toBeCloseTo(0)
    expect(t.ry).toBeCloseTo(0)
  })

  it('pojok kanan bawah = miring penuh', () => {
    const t = tiltFromPointer(100 + 980, 50 + 720, rect)
    expect(t.ry).toBeCloseTo(MAX_TILT_Y)
    expect(t.rx).toBeCloseTo(-MAX_TILT_X)
  })

  it('di luar kotak tetap dibatasi', () => {
    const t = tiltFromPointer(-5000, 9000, rect)
    expect(t.ry).toBeCloseTo(-MAX_TILT_Y)
    expect(t.rx).toBeCloseTo(-MAX_TILT_X)
  })

  it('kotak berukuran nol tidak menghasilkan NaN', () => {
    expect(tiltFromPointer(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ rx: 0, ry: 0 })
  })
})

describe('dragRotation', () => {
  it('nol saat tidak digeser, searah dengan geseran', () => {
    expect(dragRotation(0)).toBe(0)
    expect(dragRotation(40)).toBeGreaterThan(0)
    expect(dragRotation(-40)).toBeLessThan(0)
  })

  it('tidak pernah melewati batas', () => {
    expect(dragRotation(100000)).toBeLessThanOrEqual(MAX_DRAG)
    expect(dragRotation(-100000)).toBeGreaterThanOrEqual(-MAX_DRAG)
    expect(dragRotation(100000)).toBeGreaterThan(MAX_DRAG * 0.99)
  })
})

describe('isHorizontalDrag', () => {
  it('menunggu sampai lewat ambang', () => {
    expect(isHorizontalDrag(3, 0)).toBeNull()
  })
  it('geser datar = ya, geser tegak = tidak (biarkan halaman bergulir)', () => {
    expect(isHorizontalDrag(20, 4)).toBe(true)
    expect(isHorizontalDrag(4, 20)).toBe(false)
    expect(isHorizontalDrag(12, 12)).toBe(false)
  })
})

describe('approach', () => {
  it('bergerak mendekati target dan berhenti saat cukup dekat', () => {
    let v = 10
    let steps = 0
    while (v !== 0 && steps < 500) {
      v = approach(v, 0)
      steps++
    }
    expect(v).toBe(0)
    expect(steps).toBeGreaterThan(5)
    expect(steps).toBeLessThan(200)
  })

  it('langkah pertama tidak melompat langsung ke target', () => {
    const v = approach(10, 0)
    expect(v).toBeLessThan(10)
    expect(v).toBeGreaterThan(0)
  })
})

describe('cameraAngle', () => {
  // Kamera pada (54, 0) satuan dari pusat bidang tanah, menghadap barat (-x) saat 0 derajat.
  const box = { left: 0, top: 0, width: 980, height: 720 }

  it('tetap dalam batas sapuan', () => {
    for (const [x, y] of [
      [0, 0],
      [980, 0],
      [0, 720],
      [980, 720],
      [490, 360],
    ]) {
      const a = cameraAngle(x, y, box)
      expect(Math.abs(a)).toBeLessThanOrEqual(70)
      expect(Number.isFinite(a)).toBe(true)
    }
  })

  it('kursor di kiri vs kanan atas memutar ke arah berlawanan', () => {
    const kiriBawah = cameraAngle(150, 600, box)
    const kananAtas = cameraAngle(400, 80, box)
    expect(Math.sign(kiriBawah)).not.toBe(Math.sign(kananAtas))
  })
})
