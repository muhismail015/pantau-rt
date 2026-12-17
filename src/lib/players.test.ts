import { beforeEach, describe, expect, it, vi } from 'vitest'

const hlsMock = vi.hoisted(() => ({ supported: true, instances: [] as Array<{ config: Record<string, unknown>; src?: string }> }))
vi.mock('hls.js', () => {
  class FakeHls {
    static Events = { ERROR: 'hlsError' }
    static isSupported = () => hlsMock.supported
    config: Record<string, unknown>
    src?: string
    constructor(config: Record<string, unknown>) {
      this.config = config
      hlsMock.instances.push(this)
    }
    on() {}
    loadSource(src: string) {
      this.src = src
    }
    attachMedia() {}
    destroy() {}
  }
  return { default: FakeHls }
})
import { resetWebrtcMemory, startPlayer, WebRtcPathError } from './players'
import type { Camera } from './api'

const cam: Camera = {
  id: 'm', name: 'M', lat: null, lng: null, online: true, snapshotAt: null,
  hls: '/stream/m/sub/index.m3u8', whep: '/webrtc/m/sub/whep',
  snapshot: null, hlsMain: null, whepMain: null,
}
const video = document.createElement('video')

describe('startPlayer', () => {
  beforeEach(() => resetWebrtcMemory())

  it('WebRTC yang gagal karena jaringan tidak dicoba lagi untuk kotak berikutnya', async () => {
    const whep = vi.fn().mockRejectedValue(new WebRtcPathError('gambar tidak mengalir'))
    const hls = vi.fn().mockResolvedValue(vi.fn())
    await startPlayer('local', cam, video, {}, { whep, hls })
    await startPlayer('local', cam, video, {}, { whep, hls })
    expect(whep).toHaveBeenCalledTimes(1)
    expect(hls).toHaveBeenCalledTimes(2)
  })

  it('kamera mati (WHEP 404) tidak membuat WebRTC dilewati', async () => {
    const whep = vi.fn().mockRejectedValue(new Error('WHEP HTTP 404'))
    const hls = vi.fn().mockResolvedValue(vi.fn())
    await startPlayer('local', cam, video, {}, { whep, hls })
    await startPlayer('local', cam, video, {}, { whep, hls })
    expect(whep).toHaveBeenCalledTimes(2)
  })

  it('lokal mencoba WHEP dulu', async () => {
    const stop = vi.fn()
    const whep = vi.fn().mockResolvedValue(stop)
    const hls = vi.fn()
    expect(await startPlayer('local', cam, video, {}, { whep, hls })).toBe(stop)
    expect(whep).toHaveBeenCalledWith('/webrtc/m/sub/whep', video, {})
    expect(hls).not.toHaveBeenCalled()
  })

  it('lokal jatuh ke HLS kalau WHEP gagal', async () => {
    const stop = vi.fn()
    const whep = vi.fn().mockRejectedValue(new Error('ICE gagal'))
    const hls = vi.fn().mockResolvedValue(stop)
    expect(await startPlayer('local', cam, video, {}, { whep, hls })).toBe(stop)
    expect(hls).toHaveBeenCalledWith('/stream/m/sub/index.m3u8', video, {})
  })

  it('publik tidak pernah memakai WHEP', async () => {
    const whep = vi.fn()
    const hls = vi.fn().mockResolvedValue(vi.fn())
    await startPlayer('public', cam, video, {}, { whep, hls })
    expect(whep).not.toHaveBeenCalled()
    expect(hls).toHaveBeenCalledOnce()
  })
})

describe('startWhep', () => {
  class FakePC {
    ontrack: ((ev: { streams: unknown[]; track: unknown }) => void) | null = null
    onconnectionstatechange: (() => void) | null = null
    connectionState = 'new'
    closed = false
    addTransceiver() {}
    async createOffer() {
      return { type: 'offer', sdp: 'v=0' }
    }
    async setLocalDescription() {}
    async setRemoteDescription() {
      // track datang, tapi media tidak pernah mengalir (ICE gagal diam-diam)
      queueMicrotask(() => this.ontrack?.({ streams: [{}], track: {} }))
    }
    close() {
      this.closed = true
    }
  }

  it('gagal dalam batas waktu kalau track datang tapi video tidak pernah mengalir', async () => {
    vi.useFakeTimers()
    const made: FakePC[] = []
    vi.stubGlobal('RTCPeerConnection', class extends FakePC {
      constructor() {
        super()
        made.push(this)
      }
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('v=0', { status: 201 })))
    const v = document.createElement('video')
    v.play = vi.fn(() => new Promise<void>(() => {}))
    const { startWhep } = await import('./players')
    const p = startWhep('/webrtc/m/sub/whep', v)
    const settled = expect(p).rejects.toBeInstanceOf(WebRtcPathError)
    await vi.advanceTimersByTimeAsync(11_000)
    await settled
    expect(made[0].closed).toBe(true)
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('gagal dalam batas waktu kalau server WHEP tidak menjawab', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('RTCPeerConnection', FakePC)
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    const { startWhep } = await import('./players')
    const p = startWhep('/webrtc/m/sub/whep', document.createElement('video'))
    const settled = expect(p).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(11_000)
    await settled
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('mengirim offer setelah kandidat ICE terkumpul', async () => {
    const posted: string[] = []
    const made: FakeIcePC[] = []
    class FakeIcePC extends FakePC {
      iceGatheringState = 'gathering'
      onicegatheringstatechange: (() => void) | null = null
      localDescription = { type: 'offer', sdp: 'v=0' }
      constructor() {
        super()
        made.push(this)
      }
      async setLocalDescription() {
        setTimeout(() => {
          this.localDescription = { type: 'offer', sdp: 'v=0 a=candidate:1' }
          this.iceGatheringState = 'complete'
          this.onicegatheringstatechange?.()
        }, 50)
      }
    }
    vi.useFakeTimers()
    vi.stubGlobal('RTCPeerConnection', FakeIcePC)
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      posted.push(String(init.body))
      return new Response('v=0', { status: 201 })
    }))
    const v = document.createElement('video')
    v.play = vi.fn(() => Promise.resolve())
    const { startWhep } = await import('./players')
    const p = startWhep('/webrtc/m/sub/whep', v)
    const settled = p.catch(() => {})
    await vi.advanceTimersByTimeAsync(100)
    v.dispatchEvent(new Event('loadeddata'))
    await vi.advanceTimersByTimeAsync(10)
    await settled
    expect(posted[0]).toContain('a=candidate:1')
    expect(made).toHaveLength(1)
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('memanggil onFail kalau koneksi putus setelah berjalan', async () => {
    const made: FakePC[] = []
    vi.stubGlobal('RTCPeerConnection', class extends FakePC {
      constructor() {
        super()
        made.push(this)
      }
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('v=0', { status: 201 })))
    const v = document.createElement('video')
    v.play = vi.fn(() => Promise.resolve())
    const onFail = vi.fn()
    const { startWhep } = await import('./players')
    const p = startWhep('/webrtc/m/sub/whep', v, { onFail })
    await new Promise((r) => setTimeout(r, 0))
    v.dispatchEvent(new Event('loadeddata'))
    await p
    made[0].connectionState = 'failed'
    made[0].onconnectionstatechange?.()
    expect(onFail).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})


describe('startHls dengan token', () => {
  beforeEach(() => {
    hlsMock.instances.length = 0
    hlsMock.supported = true
  })

  function headersFrom(setup: (xhr: XMLHttpRequest, url: string) => void) {
    const set: Record<string, string> = {}
    setup({ setRequestHeader: (k: string, v: string) => (set[k] = v) } as unknown as XMLHttpRequest, '/x')
    return set
  }

  it('xhrSetup memakai token terbaru setelah diperbarui', async () => {
    vi.useFakeTimers()
    let token = 'a'
    const getToken = vi.fn(async () => token)
    const v = document.createElement('video')
    v.play = vi.fn(() => Promise.resolve())
    const { startHls } = await import('./players')
    const p = startHls('/stream/r/main/index.m3u8', v, { getToken })
    await vi.advanceTimersByTimeAsync(0)
    v.dispatchEvent(new Event('loadeddata'))
    const stop = await p
    const setup = hlsMock.instances[0].config.xhrSetup as (xhr: XMLHttpRequest, url: string) => void
    expect(headersFrom(setup)).toEqual({ Authorization: 'Bearer a' })
    token = 'b'
    await vi.advanceTimersByTimeAsync(4 * 60_000 + 10)
    expect(headersFrom(setup)).toEqual({ Authorization: 'Bearer b' })
    stop()
    const calls = getToken.mock.calls.length
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(getToken.mock.calls.length).toBe(calls)
    vi.useRealTimers()
  })

  it('tanpa token tidak memasang header', async () => {
    const v = document.createElement('video')
    v.play = vi.fn(() => Promise.resolve())
    const { startHls } = await import('./players')
    const p = startHls('/stream/m/sub/index.m3u8', v, { getToken: async () => null })
    await new Promise((r) => setTimeout(r, 0))
    v.dispatchEvent(new Event('loadeddata'))
    await p
    const setup = hlsMock.instances[0].config.xhrSetup as (xhr: XMLHttpRequest, url: string) => void
    expect(headersFrom(setup)).toEqual({})
  })

  it('pemutar bawaan memakai ?token=', async () => {
    hlsMock.supported = false
    const v = document.createElement('video')
    v.play = vi.fn(() => Promise.resolve())
    const { startHls } = await import('./players')
    const p = startHls('/stream/r/sub/index.m3u8', v, { getToken: async () => 'tok en' })
    await new Promise((r) => setTimeout(r, 0))
    expect(v.getAttribute('src')).toBe('/stream/r/sub/index.m3u8?token=tok%20en')
    v.dispatchEvent(new Event('loadeddata'))
    await p
  })
})

it('WHEP mengirim Bearer pada POST', async () => {
  const seen: Array<string | null> = []
  vi.stubGlobal('RTCPeerConnection', class {
    connectionState = 'new'
    ontrack = null
    onconnectionstatechange = null
    addTransceiver() {}
    async createOffer() {
      return { type: 'offer', sdp: 'v=0' }
    }
    async setLocalDescription() {}
    async setRemoteDescription() {}
    close() {}
  })
  vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
    seen.push(new Headers(init.headers).get('Authorization'))
    return new Response('v=0', { status: 201 })
  }))
  const v = document.createElement('video')
  const { startWhep } = await import('./players')
  const p = startWhep('/webrtc/r/main/whep', v, { getToken: async () => 'tok' })
  await new Promise((r) => setTimeout(r, 0))
  v.dispatchEvent(new Event('loadeddata'))
  await p
  expect(seen[0]).toBe('Bearer tok')
  vi.unstubAllGlobals()
})
