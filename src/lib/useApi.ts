import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, getCameras, getConfig, type AppConfig, type Camera } from './api'

export type Loadable<T> =
  | { state: 'loading' }
  | { state: 'error'; error: ApiError }
  | { state: 'ready'; data: T }

function toApiError(e: unknown): ApiError {
  return e instanceof ApiError ? e : new ApiError(0, 'Server Pantau tidak terjangkau')
}

export function useConfig(): Loadable<AppConfig> & { reload(): void } {
  const [value, setValue] = useState<Loadable<AppConfig>>({ state: 'loading' })
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let alive = true
    getConfig().then(
      (data) => alive && setValue({ state: 'ready', data }),
      (e) => alive && setValue({ state: 'error', error: toApiError(e) }),
    )
    return () => {
      alive = false
    }
  }, [nonce])

  const reload = useCallback(() => {
    setValue({ state: 'loading' })
    setNonce((n) => n + 1)
  }, [])

  return { ...value, reload }
}

export type CamerasResource = Loadable<Camera[]> & { reload(): void; replace(c: Camera): void }

/** Daftar kamera publik, dimuat ulang tiap `intervalMs` selama tab terlihat. */
export function useCameras(intervalMs = 30_000): CamerasResource {
  const [value, setValue] = useState<Loadable<Camera[]>>({ state: 'loading' })
  const alive = useRef(true)

  const load = useCallback(async () => {
    try {
      const data = await getCameras()
      if (alive.current) setValue({ state: 'ready', data })
    } catch (e) {
      // Sudah pernah tampil: pertahankan data lama supaya layar tidak berkedip saat satu polling gagal.
      if (alive.current) setValue((prev) => (prev.state === 'ready' ? prev : { state: 'error', error: toApiError(e) }))
    }
  }, [])

  useEffect(() => {
    alive.current = true
    load()
    let timer: ReturnType<typeof setInterval> | undefined
    const start = () => {
      clearInterval(timer)
      timer = setInterval(load, intervalMs)
    }
    const onVisibility = () => {
      if (document.hidden) {
        clearInterval(timer)
      } else {
        load()
        start()
      }
    }
    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      alive.current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [intervalMs, load])

  const reload = useCallback(() => {
    setValue((prev) => (prev.state === 'error' ? { state: 'loading' } : prev))
    load()
  }, [load])

  const replace = useCallback((c: Camera) => {
    setValue((prev) => (prev.state === 'ready' ? { state: 'ready', data: prev.data.map((x) => (x.id === c.id ? c : x)) } : prev))
  }, [])

  return { ...value, reload, replace }
}
