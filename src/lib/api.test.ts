import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  SessionLostError: class SessionLostError extends Error {},
  getToken: vi.fn<(force?: boolean) => Promise<string | null>>(async () => null),
  signOut: vi.fn(async () => {}),
  configureAuth: vi.fn(),
  hasSessionHint: vi.fn(() => false),
}))
vi.mock('./auth', () => auth)

import {
  ApiError,
  getCameras,
  getConfig,
  resetApiForTests,
  setCameraLocation,
  snapshotUrl,
  type Camera,
} from './api'

const cam: Camera = {
  id: 'musholla-depan',
  name: 'Musholla depan',
  lat: null,
  lng: null,
  online: true,
  snapshotAt: null,
  snapshot: '/api/cameras/musholla-depan/snapshot.jpg',
  hls: '/stream/musholla-depan/sub/index.m3u8',
  whep: '/webrtc/musholla-depan/sub/whep',
  hlsMain: null,
  whepMain: null,
}

function mockFetch(impl: (url: string, init?: RequestInit) => Promise<Response>) {
  const fn = vi.fn(impl)
  vi.stubGlobal('fetch', fn)
  return fn
}

beforeEach(() => {
  auth.getToken.mockReset().mockResolvedValue(null)
  auth.signOut.mockClear()
  auth.configureAuth.mockClear()
  auth.hasSessionHint.mockReset().mockReturnValue(false)
  resetApiForTests()
})
afterEach(() => vi.unstubAllGlobals())

describe('api', () => {
  it('getCameras mengembalikan array', async () => {
    mockFetch(async () => new Response(JSON.stringify([cam]), { status: 200 }))
    expect(await getCameras()).toEqual([cam])
  })

  it('status 500 melempar ApiError dengan status', async () => {
    mockFetch(async () => new Response('x', { status: 500 }))
    await expect(getCameras()).rejects.toMatchObject({ status: 500 })
  })

  it('jaringan gagal melempar ApiError status 0', async () => {
    mockFetch(async () => {
      throw new TypeError('Failed to fetch')
    })
    const err = await getCameras().catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(0)
  })

  it('setCameraLocation null mengirim PATCH berisi null', async () => {
    const fn = mockFetch(async () => new Response(JSON.stringify(cam), { status: 200 }))
    await setCameraLocation('a', null)
    const [url, init] = fn.mock.calls[0]
    expect(url).toBe('/api/cameras/a/location')
    expect(init?.method).toBe('PATCH')
    expect(JSON.parse(String(init?.body))).toEqual({ lat: null, lng: null })
  })

  it('setCameraLocation dengan arah ikut mengirim heading', async () => {
    const fn = mockFetch(async () => new Response(JSON.stringify(cam), { status: 200 }))
    await setCameraLocation('a', { lat: 1, lng: 2 }, 90)
    expect(JSON.parse(String(fn.mock.calls[0][1]?.body))).toEqual({ lat: 1, lng: 2, heading: 90 })
    await setCameraLocation('a', { lat: 1, lng: 2 })
    expect(JSON.parse(String(fn.mock.calls[1][1]?.body))).toEqual({ lat: 1, lng: 2 })
  })

  it('403 memakai pesan detail dari server', async () => {
    mockFetch(async () => new Response(JSON.stringify({ detail: 'Atur titik khusus admin' }), { status: 403 }))
    await expect(setCameraLocation('a', { lat: 1, lng: 2 })).rejects.toMatchObject({
      status: 403,
      message: 'Atur titik khusus admin',
    })
  })

  it('snapshotUrl null tanpa snapshot, dan memakai waktu sebagai cache buster', () => {
    expect(snapshotUrl(cam)).toBeNull()
    const at = '2026-12-17T01:00:00+00:00'
    expect(snapshotUrl({ ...cam, snapshotAt: at })).toBe(
      '/api/cameras/musholla-depan/snapshot.jpg?t=2026-12-17T01%3A00%3A00%2B00%3A00',
    )
    expect(snapshotUrl({ ...cam, snapshotAt: at, snapshot: '/api/cameras/r/snapshot.jpg?exp=1&sig=a' })).toBe(
      '/api/cameras/r/snapshot.jpg?exp=1&sig=a&t=2026-12-17T01%3A00%3A00%2B00%3A00',
    )
    expect(snapshotUrl({ ...cam, snapshotAt: at, snapshot: null })).toBeNull()
  })
})

function headerOf(init: RequestInit | undefined, name: string): string | null {
  return new Headers(init?.headers).get(name)
}

describe('token login', () => {
  it('tanpa sesi tidak mengirim Authorization', async () => {
    const fn = mockFetch(async () => new Response('[]', { status: 200 }))
    await getCameras()
    expect(headerOf(fn.mock.calls[0][1], 'Authorization')).toBeNull()
  })

  it('mengirim Bearer saat login', async () => {
    auth.getToken.mockResolvedValue('tok')
    const fn = mockFetch(async () => new Response('[]', { status: 200 }))
    await getCameras()
    expect(headerOf(fn.mock.calls[0][1], 'Authorization')).toBe('Bearer tok')
  })

  it('401 memperbarui token sekali lalu mengulang', async () => {
    auth.getToken.mockImplementation(async (force?: boolean) => (force ? 'baru' : 'lama'))
    const fn = mockFetch(async (_u, init) =>
      headerOf(init, 'Authorization') === 'Bearer baru' ? new Response('[]', { status: 200 }) : new Response('{}', { status: 401 }),
    )
    expect(await getCameras()).toEqual([])
    expect(fn).toHaveBeenCalledTimes(2)
    expect(auth.getToken).toHaveBeenCalledWith(true)
    expect(auth.signOut).not.toHaveBeenCalled()
  })

  it('401 dua kali: keluar dan kirim event sesi berakhir', async () => {
    auth.getToken.mockResolvedValue('tok')
    mockFetch(async () => new Response('{}', { status: 401 }))
    const seen: string[] = []
    const onExpired = (e: Event) => seen.push((e as CustomEvent<string>).detail)
    window.addEventListener('pantau:session-expired', onExpired)
    const err = await getCameras().catch((e) => e)
    window.removeEventListener('pantau:session-expired', onExpired)
    expect(err).toMatchObject({ status: 401, message: 'Sesi berakhir, silakan masuk lagi' })
    expect(auth.signOut).toHaveBeenCalled()
    expect(seen).toEqual(['Sesi berakhir, silakan masuk lagi'])
  })

  it('sesi hilang di Firebase (akun dinonaktifkan saat muat ulang) mengakhiri sesi dengan pesan', async () => {
    auth.getToken.mockRejectedValue(new auth.SessionLostError())
    const fn = mockFetch(async () => new Response('[]', { status: 200 }))
    const seen: string[] = []
    const onExpired = (e: Event) => seen.push((e as CustomEvent<string>).detail)
    window.addEventListener('pantau:session-expired', onExpired)
    const err = await getCameras().catch((e) => e)
    window.removeEventListener('pantau:session-expired', onExpired)
    expect(err).toMatchObject({ status: 401 })
    expect(fn).not.toHaveBeenCalled()
    expect(seen).toEqual(['Sesi berakhir, silakan masuk lagi'])
  })

  it('server login tidak terjangkau (internet rumah mati): lanjut tanpa token, sesi tetap', async () => {
    // Di LAN kamera publik harus tetap bisa ditonton walau Google tidak terjangkau.
    auth.getToken.mockRejectedValue(new Error('auth/network-request-failed'))
    const fn = mockFetch(async () => new Response('[]', { status: 200 }))
    expect(await getCameras()).toEqual([])
    expect(headerOf(fn.mock.calls[0][1], 'Authorization')).toBeNull()
    expect(auth.signOut).not.toHaveBeenCalled()
  })

  it('403 akun dinonaktifkan juga mengakhiri sesi', async () => {
    auth.getToken.mockResolvedValue('tok')
    mockFetch(async () => new Response(JSON.stringify({ detail: 'Akun ini dinonaktifkan' }), { status: 403 }))
    const seen: string[] = []
    const onExpired = (e: Event) => seen.push((e as CustomEvent<string>).detail)
    window.addEventListener('pantau:session-expired', onExpired)
    await getCameras().catch(() => {})
    window.removeEventListener('pantau:session-expired', onExpired)
    expect(auth.signOut).toHaveBeenCalled()
    expect(seen).toEqual(['Akun ini dinonaktifkan'])
  })

  it('getConfig memasang Firebase lalu mengambil ulang dengan token kalau ada sesi', async () => {
    const firebase = { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'a' }
    auth.hasSessionHint.mockReturnValue(true)
    auth.getToken.mockResolvedValue('tok')
    const fn = mockFetch(async (_u, init) => {
      const viewer = headerOf(init, 'Authorization') ? { username: 'ayah', role: 'user' } : null
      return new Response(JSON.stringify({ entry: 'public', map: { lat: 0, lng: 0, zoom: 5 }, firebase, viewer }), { status: 200 })
    })
    const cfg = await getConfig()
    expect(auth.configureAuth).toHaveBeenCalledWith(firebase)
    expect(cfg.viewer).toEqual({ username: 'ayah', role: 'user' })
    expect(headerOf(fn.mock.calls[0][1], 'Authorization')).toBeNull()
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('getConfig tanpa sesi cukup sekali', async () => {
    const fn = mockFetch(async () => new Response(JSON.stringify({ entry: 'public', map: { lat: 0, lng: 0, zoom: 5 }, firebase: null, viewer: null }), { status: 200 }))
    await getConfig()
    expect(fn).toHaveBeenCalledTimes(1)
  })
})

describe('muat ulang halaman dengan sesi', () => {
  const firebase = { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'a' }

  function sessionAfterConfig() {
    auth.hasSessionHint.mockReturnValue(true)
    let configured = false
    auth.configureAuth.mockImplementation(() => {
      configured = true
    })
    auth.getToken.mockImplementation(async () => (configured ? 'tok' : null))
  }

  function serverFetch() {
    return mockFetch(async (url) =>
      url === '/api/config'
        ? new Response(JSON.stringify({ entry: 'local', map: null, firebase, viewer: null }), { status: 200 })
        : new Response('[]', { status: 200 }),
    )
  }

  it('getCameras menunggu konfigurasi login lalu mengirim token', async () => {
    sessionAfterConfig()
    const fn = serverFetch()
    await getCameras()
    const call = fn.mock.calls.find(([u]) => u === '/api/cameras')
    expect(headerOf(call?.[1], 'Authorization')).toBe('Bearer tok')
  })

  it('getConfig dan getCameras bersamaan: kamera tetap memakai token', async () => {
    sessionAfterConfig()
    const fn = serverFetch()
    await Promise.all([getConfig(), getCameras()])
    const call = fn.mock.calls.find(([u]) => u === '/api/cameras')
    expect(headerOf(call?.[1], 'Authorization')).toBe('Bearer tok')
  })

  it('tanpa tanda sesi tidak mengambil konfigurasi lebih dulu', async () => {
    const fn = serverFetch()
    await getCameras()
    expect(fn.mock.calls.map(([u]) => u)).toEqual(['/api/cameras'])
  })
})
