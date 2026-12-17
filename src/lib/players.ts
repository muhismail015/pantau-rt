import type { Camera, Entry } from './api'

export type Stop = () => void
/**
 * `onFail` dipanggil kalau stream mati setelah berhasil dimulai (kamera putus, server restart).
 * `getToken` memberi token login terbaru; null untuk pengunjung publik.
 */
export type PlayOptions = { onFail?: () => void; getToken?: () => Promise<string | null> }
type Starter = (url: string, video: HTMLVideoElement, opts?: PlayOptions) => Promise<Stop>

const WHEP_TIMEOUT_MS = 8_000
const ICE_GATHER_MAX_MS = 1_500
const WEBRTC_DISCONNECT_GRACE_MS = 5_000
const HLS_TIMEOUT_MS = 20_000
// Token Firebase berlaku 1 jam dan diperbarui SDK menjelang habis; ambil ulang secara berkala
// supaya tontonan panjang tidak terputus karena token lama.
const TOKEN_REFRESH_MS = 4 * 60_000

function authHeaders(token: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** WHEP sudah dijawab server, tapi gambar tidak sampai: masalah jaringan WebRTC (UDP, WEBRTC_HOSTS), bukan kamera. */
export class WebRtcPathError extends Error {
  name = 'WebRtcPathError'
}

// Diingat selama halaman terbuka: setelah sekali gagal karena jaringan, kotak lain langsung memakai HLS.
let webrtcUnavailable = false

export function resetWebrtcMemory() {
  webrtcUnavailable = false
}

function withTimeout<T>(p: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      onTimeout()
      reject(new Error('waktu habis'))
    }, ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })
}

/** Tunggu kandidat ICE terkumpul (dibatasi waktu) supaya offer WHEP membawa alamat peramban. */
function iceGathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === undefined || pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t)
      resolve()
    }
    const t = setTimeout(done, ICE_GATHER_MAX_MS)
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === 'complete') done()
    }
  })
}

/**
 * WebRTC lewat WHEP (MediaMTX). Hanya dipakai di pintu lokal: tidak tembus Cloudflare Tunnel.
 * Dianggap berhasil hanya kalau gambar benar-benar mengalir; track saja tidak cukup, karena
 * ICE bisa gagal diam-diam (misalnya WEBRTC_HOSTS salah) dan video akan menunggu selamanya.
 */
export const startWhep: Starter = async (url, video, opts = {}) => {
  const token = (await opts.getToken?.()) ?? null
  const pc = new RTCPeerConnection()
  const abort = new AbortController()
  let resource: string | null = null
  let started = false
  let stopped = false
  let answered = false
  let graceTimer: ReturnType<typeof setTimeout> | undefined
  const stop: Stop = () => {
    stopped = true
    clearTimeout(graceTimer)
    abort.abort()
    pc.close()
    video.srcObject = null
    if (resource) fetch(resource, { method: 'DELETE', headers: authHeaders(token) }).catch(() => {})
  }
  const fail = () => {
    if (started && !stopped) opts.onFail?.()
  }

  const connect = async () => {
    pc.addTransceiver('video', { direction: 'recvonly' })
    const flowing = new Promise<void>((resolve, reject) => {
      video.addEventListener('loadeddata', () => resolve(), { once: true })
      pc.ontrack = (ev) => {
        video.srcObject = ev.streams[0] ?? new MediaStream([ev.track])
        void video.play()?.catch(() => {})
      }
      pc.onconnectionstatechange = () => {
        const state = pc.connectionState
        if (state === 'failed') {
          reject(new Error('WebRTC gagal tersambung'))
          fail()
        } else if (state === 'disconnected') {
          // "disconnected" bisa pulih sendiri; anggap mati kalau tidak pulih dalam beberapa detik.
          clearTimeout(graceTimer)
          graceTimer = setTimeout(() => {
            if (pc.connectionState !== 'connected') fail()
          }, WEBRTC_DISCONNECT_GRACE_MS)
        } else if (state === 'connected') {
          clearTimeout(graceTimer)
        }
      }
    })
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    await iceGathered(pc)
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp', ...authHeaders(token) },
      body: pc.localDescription?.sdp ?? offer.sdp,
      signal: abort.signal,
    })
    if (res.status !== 201) throw new Error(`WHEP HTTP ${res.status}`)
    const location = res.headers.get('Location')
    if (location) resource = new URL(location, new URL(url, window.location.href)).toString()
    await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() })
    answered = true
    await flowing
  }

  try {
    await withTimeout(connect(), WHEP_TIMEOUT_MS, () => abort.abort())
    started = true
    return stop
  } catch (e) {
    stop()
    throw answered ? new WebRtcPathError(e instanceof Error ? e.message : 'gambar tidak mengalir') : e
  }
}

/** HLS: hls.js di sebagian besar browser, pemutar bawaan di Safari. */
export const startHls: Starter = async (url, video, opts = {}) => {
  const [{ default: Hls }, firstToken] = await Promise.all([import('hls.js'), opts.getToken?.() ?? Promise.resolve(null)])
  let token = firstToken
  let started = false
  let stopped = false
  const fail = () => {
    if (started && !stopped) opts.onFail?.()
  }
  const onVideoError = () => fail()

  const loaded = new Promise<void>((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true })
    video.addEventListener('error', () => reject(new Error('video error')), { once: true })
  })

  if (Hls.isSupported()) {
    const hls = new Hls({
      lowLatencyMode: true,
      backBufferLength: 10,
      xhrSetup: (xhr) => {
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      },
    })
    const refresh = opts.getToken
      ? setInterval(() => {
          opts.getToken?.().then((t) => {
            if (t) token = t
          }, () => {})
        }, TOKEN_REFRESH_MS)
      : undefined
    const stop: Stop = () => {
      stopped = true
      clearInterval(refresh)
      video.removeEventListener('error', onVideoError)
      hls.destroy()
      video.removeAttribute('src')
      video.load()
    }
    const fatal = new Promise<never>((_, reject) => {
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return
        reject(new Error(`HLS ${data.details}`))
        fail()
      })
    })
    fatal.catch(() => {})
    hls.loadSource(url)
    hls.attachMedia(video)
    try {
      await withTimeout(Promise.race([loaded, fatal]), HLS_TIMEOUT_MS, () => {})
      started = true
      video.addEventListener('error', onVideoError)
      // play() bisa menggantung; jangan ditunggu.
      void video.play()?.catch(() => {})
      return stop
    } catch (e) {
      stop()
      throw e
    }
  }

  // Pemutar bawaan Safari tidak bisa diberi header: token lewat query.
  video.src = token ? `${url}?token=${encodeURIComponent(token)}` : url
  const stop: Stop = () => {
    stopped = true
    video.removeEventListener('error', onVideoError)
    video.removeAttribute('src')
    video.load()
  }
  try {
    await withTimeout(loaded, HLS_TIMEOUT_MS, () => {})
    started = true
    video.addEventListener('error', onVideoError)
    void video.play()?.catch(() => {})
    return stop
  } catch (e) {
    stop()
    throw e
  }
}

export async function startPlayer(
  entry: Entry,
  cam: Camera,
  video: HTMLVideoElement,
  opts: PlayOptions = {},
  impl: { whep: Starter; hls: Starter } = { whep: startWhep, hls: startHls },
): Promise<Stop> {
  if (entry === 'local' && !webrtcUnavailable) {
    try {
      return await impl.whep(cam.whep, video, opts)
    } catch (e) {
      // WebRTC gagal: pakai HLS. Kalau penyebabnya jaringan, jangan coba lagi di kotak lain.
      if (e instanceof WebRtcPathError) webrtcUnavailable = true
    }
  }
  return impl.hls(cam.hls, video, opts)
}
