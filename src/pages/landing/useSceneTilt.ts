import { useEffect, useSyncExternalStore, type RefObject } from 'react'

type Rect = { left: number; top: number; width: number; height: number }

export const MAX_TILT_X = 6
export const MAX_TILT_Y = 8
export const MAX_DRAG = 12
export const MAX_CAM = 70

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const DEG = 180 / Math.PI

/** Posisi kursor di atas adegan -> sudut miring (derajat), dibatasi di tepi. */
export function tiltFromPointer(x: number, y: number, r: Rect) {
  if (!r.width || !r.height) return { rx: 0, ry: 0 }
  const nx = clamp(((x - r.left) / r.width) * 2 - 1, -1, 1)
  const ny = clamp(((y - r.top) / r.height) * 2 - 1, -1, 1)
  return { rx: -ny * MAX_TILT_X || 0, ry: nx * MAX_TILT_Y || 0 }
}

/** Geseran jari (px) -> putaran; makin jauh makin berat, tidak pernah lewat MAX_DRAG. */
export function dragRotation(dx: number) {
  return MAX_DRAG * Math.tanh((dx * 0.12) / MAX_DRAG)
}

/** null = belum jelas arahnya. Geser tegak dibiarkan untuk menggulir halaman. */
export function isHorizontalDrag(dx: number, dy: number, slop = 8) {
  if (Math.hypot(dx, dy) < slop) return null
  return Math.abs(dx) > Math.abs(dy) * 1.2
}

/** Satu langkah pelunakan per frame; menempel ke target saat sudah cukup dekat supaya loop bisa berhenti. */
export function approach(v: number, target: number, rate = 0.12) {
  const next = v + (target - v) * rate
  return Math.abs(target - next) < 0.01 ? target : next
}

// Harus sama dengan Alley3D: bidang tanah 580x600 berpusat di tengah panggung, pose rotateX(58) rotateZ(-38),
// kamera di (344, 300) pada bidang itu.
const COS_X = Math.cos(58 / DEG)
const RZ = 38 / DEG
const CAM = { x: 344 - 290, y: 300 - 300 }

/** Kursor -> sudut putar kamera (rotateZ) supaya menghadap titik tanah di bawah kursor. Perspektif diabaikan. */
export function cameraAngle(x: number, y: number, r: Rect) {
  const u = Math.min(r.width / 980, r.height / 720)
  if (!u) return 0
  const sx = (x - (r.left + r.width / 2)) / u
  const sy = (y - (r.top + r.height / 2)) / u / COS_X
  const gx = sx * Math.cos(RZ) - sy * Math.sin(RZ)
  const gy = sx * Math.sin(RZ) + sy * Math.cos(RZ)
  // Lensa menghadap -x saat sudut 0.
  return clamp(Math.atan2(-(gy - CAM.y), -(gx - CAM.x)) * DEG, -MAX_CAM, MAX_CAM)
}

/** Sudut rotateZ dari transform terhitung (matrix/matrix3d), untuk melanjutkan dari posisi sapuan saat ini. */
function currentAngle(el: Element | undefined) {
  if (!el) return 0
  const m = getComputedStyle(el).transform.match(/matrix(?:3d)?\(([^)]+)\)/)
  if (!m) return 0
  const [a, b] = m[1].split(',').map(Number)
  return Math.atan2(b, a) * DEG || 0
}

const REDUCE = '(prefers-reduced-motion: reduce)'
function subscribeReduced(cb: () => void) {
  const mq = matchMedia(REDUCE)
  mq.addEventListener?.('change', cb)
  return () => mq.removeEventListener?.('change', cb)
}
const getReduced = () => matchMedia(REDUCE).matches

/**
 * Miring mengikuti kursor (mouse) dan geser jari (touch) untuk panggung Alley3D.
 * Semua gerak lewat custom property non-inherit di elemen yang memakainya, ditulis dalam satu loop rAF
 * yang hanya hidup selama ada interaksi atau pelunakan kembali.
 */
export function useSceneTilt(stageRef: RefObject<HTMLElement | null>, paused: boolean) {
  const reduced = useSyncExternalStore(subscribeReduced, getReduced, () => false)
  const enabled = !paused && !reduced

  useEffect(() => {
    const stage = stageRef.current
    const scene = stage?.querySelector<HTMLElement>('.a3-scene')
    if (!stage || !scene || !enabled) return
    const sweeps = [...stage.querySelectorAll<HTMLElement>('.a3-sapu')]

    const cur = { rx: 0, ry: 0, cam: 0 }
    const target = { rx: 0, ry: 0, cam: 0 }
    let rect: Rect = stage.getBoundingClientRect()
    let rectStale = false
    let hovering = false
    let frame = 0
    let touch: { id: number; x: number; y: number; horizontal: boolean | null } | null = null

    const refreshRect = () => {
      rect = stage.getBoundingClientRect()
      rectStale = false
    }
    const markStale = () => {
      rectStale = true
    }

    const tick = () => {
      frame = 0
      cur.rx = approach(cur.rx, target.rx)
      cur.ry = approach(cur.ry, target.ry)
      cur.cam = approach(cur.cam, target.cam)
      scene.style.setProperty('--a3-rx', `${cur.rx}deg`)
      scene.style.setProperty('--a3-ry', `${cur.ry}deg`)
      if (stage.classList.contains('is-tracking')) {
        for (const s of sweeps) s.style.setProperty('--a3-cam', `${cur.cam}deg`)
      }
      const settled = cur.rx === target.rx && cur.ry === target.ry && cur.cam === target.cam
      if (!settled) {
        frame = requestAnimationFrame(tick)
      } else if (!hovering) {
        // Kamera sudah di 0 derajat, titik tengah sapuan (lihat animation-delay di CSS): lanjut tanpa lompatan.
        stage.classList.remove('is-tracking')
      }
    }
    const kick = () => {
      if (!frame) frame = requestAnimationFrame(tick)
    }

    const onEnter = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      refreshRect()
      if (!stage.classList.contains('is-tracking')) {
        cur.cam = currentAngle(sweeps[0])
        stage.classList.add('is-tracking')
      }
      hovering = true
    }
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      hovering = false
      target.rx = target.ry = target.cam = 0
      kick()
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        if (!hovering) onEnter(e)
        else if (rectStale) refreshRect()
        const t = tiltFromPointer(e.clientX, e.clientY, rect)
        target.rx = t.rx
        target.ry = t.ry
        target.cam = cameraAngle(e.clientX, e.clientY, rect)
        kick()
        return
      }
      if (!touch || e.pointerId !== touch.id) return
      const dx = e.clientX - touch.x
      if (touch.horizontal === null) touch.horizontal = isHorizontalDrag(dx, e.clientY - touch.y)
      if (!touch.horizontal) return
      target.ry = dragRotation(dx)
      kick()
    }
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || touch) return
      touch = { id: e.pointerId, x: e.clientX, y: e.clientY, horizontal: null }
    }
    const onUp = (e: PointerEvent) => {
      if (!touch || e.pointerId !== touch.id) return
      touch = null
      target.ry = 0
      kick()
    }

    const opts = { passive: true }
    stage.addEventListener('pointerenter', onEnter, opts)
    stage.addEventListener('pointerleave', onLeave, opts)
    stage.addEventListener('pointermove', onMove, opts)
    stage.addEventListener('pointerdown', onDown, opts)
    stage.addEventListener('pointerup', onUp, opts)
    stage.addEventListener('pointercancel', onUp, opts)
    window.addEventListener('resize', markStale, opts)
    window.addEventListener('scroll', markStale, opts)

    return () => {
      if (frame) cancelAnimationFrame(frame)
      stage.removeEventListener('pointerenter', onEnter)
      stage.removeEventListener('pointerleave', onLeave)
      stage.removeEventListener('pointermove', onMove)
      stage.removeEventListener('pointerdown', onDown)
      stage.removeEventListener('pointerup', onUp)
      stage.removeEventListener('pointercancel', onUp)
      window.removeEventListener('resize', markStale)
      window.removeEventListener('scroll', markStale)
      stage.classList.remove('is-tracking')
      scene.style.removeProperty('--a3-rx')
      scene.style.removeProperty('--a3-ry')
      for (const s of sweeps) s.style.removeProperty('--a3-cam')
    }
  }, [stageRef, enabled])
}
