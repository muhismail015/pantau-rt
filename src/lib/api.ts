import {
  SessionLostError,
  configureAuth,
  getToken,
  hasSessionHint,
  signOut,
  type FirebaseWebConfig,
} from './auth'

export type Camera = {
  id: string
  name: string
  lat: number | null
  lng: number | null
  /** Arah pandang di peta, derajat searah jarum jam dari utara. */
  heading?: number | null
  online: boolean | null
  snapshotAt: string | null
  /** URL gambar diam; untuk kamera privat sudah bertanda tangan dan berlaku sekitar 15 menit. */
  snapshot: string | null
  hls: string
  whep: string
  /** Kualitas utama: hanya untuk akun login lewat jaringan lokal. */
  hlsMain: string | null
  whepMain: string | null
  isPublic?: boolean
  lockedPrivate?: boolean
}

export type Entry = 'public' | 'local'
export type Role = 'admin' | 'user'

export type AppConfig = {
  entry: Entry
  map: { lat: number; lng: number; zoom: number }
  firebase: FirebaseWebConfig | null
  /** Site key Cloudflare Turnstile untuk form login; kosong = tanpa pemeriksaan. */
  turnstileSiteKey?: string | null
  viewer: { username: string; role: Role } | null
  /** Zona waktu server untuk batas hari rekaman, misalnya Asia/Jakarta. */
  timezone: string
}

export const SESSION_EXPIRED_EVENT = 'pantau:session-expired'
export const SESSION_EXPIRED_MESSAGE = 'Sesi berakhir, silakan masuk lagi'
const DISABLED_MESSAGE = 'Akun ini dinonaktifkan'

/** status 0 berarti server tidak terjangkau (jaringan gagal). */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function send(url: string, init: RequestInit | undefined, token: string | null): Promise<Response> {
  const headers = new Headers(init?.headers)
  headers.set('Accept', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  try {
    return await fetch(url, { ...init, headers })
  } catch {
    throw new ApiError(0, 'Server Pantau tidak terjangkau')
  }
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json()
    if (typeof body?.detail === 'string') return body.detail
  } catch {
    // body bukan JSON: pakai pesan umum
  }
  return `Permintaan gagal (HTTP ${res.status})`
}

async function tokenOrThrow(force = false): Promise<string | null> {
  try {
    return await getToken(force)
  } catch (e) {
    if (e instanceof SessionLostError) return endSession(SESSION_EXPIRED_MESSAGE)
    // Server login (Google) tidak terjangkau, misalnya internet rumah mati: tampilkan yang publik
    // tanpa mengeluarkan user; token dicoba lagi pada permintaan berikutnya.
    return null
  }
}

async function endSession(message: string): Promise<never> {
  await signOut()
  window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT, { detail: message }))
  throw new ApiError(401, message)
}

// Konfigurasi Firebase hanya datang dari /api/config. Saat halaman dimuat ulang, permintaan lain bisa
// berangkat lebih dulu; tanpa menunggu ini token belum bisa diambil dan server membalas daftar publik.
let authReady: Promise<void> | null = null

function ensureAuthConfigured(): Promise<void> {
  authReady ??= request<AppConfig>('/api/config', undefined, { auth: false }).then(
    (cfg) => configureAuth(cfg.firebase),
    (e) => {
      authReady = null
      throw e
    },
  )
  return authReady
}

export function resetApiForTests(): void {
  authReady = null
}

async function request<T>(url: string, init?: RequestInit, opts: { auth?: boolean } = {}): Promise<T> {
  if (opts.auth !== false && hasSessionHint()) await ensureAuthConfigured()
  const token = opts.auth === false ? null : await tokenOrThrow()
  let res = await send(url, init, token)
  if (res.status === 401 && token) {
    // Token kedaluwarsa di tengah jalan: minta yang baru sekali, lalu ulangi.
    const fresh = await tokenOrThrow(true)
    if (fresh) res = await send(url, init, fresh)
    if (res.status === 401) return endSession(SESSION_EXPIRED_MESSAGE)
  }
  if (!res.ok) {
    const message = await errorMessage(res)
    if (res.status === 403 && token && message === DISABLED_MESSAGE) return endSession(message)
    throw new ApiError(res.status, message)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

/** Permintaan ke API Pantau dengan token sesi (dipakai modul lain, misalnya rekaman). */
export const apiRequest = <T>(url: string, init?: RequestInit): Promise<T> => request<T>(url, init)

export async function getConfig(): Promise<AppConfig> {
  // Konfigurasi Firebase datang dari sini, jadi ambil dulu tanpa token, baru ulang dengan token kalau ada sesi.
  const cfg = await request<AppConfig>('/api/config', undefined, { auth: false })
  configureAuth(cfg.firebase)
  authReady ??= Promise.resolve()
  if (!cfg.firebase || !hasSessionHint()) return cfg
  return request<AppConfig>('/api/config')
}

export function getCameras(): Promise<Camera[]> {
  return request('/api/cameras')
}

/** Jumlah semua kamera, termasuk yang privat. Hanya angka, tanpa nama. */
export type CameraStats = { total: number; public: number; online: number; offline: number; unknown: number }

export function getCameraStats(): Promise<CameraStats> {
  return request('/api/cameras/stats')
}

/** Heading tidak dikirim (undefined) = arah lama dipertahankan, misalnya saat titik diseret. */
export function setCameraLocation(id: string, pos: { lat: number; lng: number } | null, heading?: number | null): Promise<Camera> {
  const body = pos ? (heading === undefined ? pos : { ...pos, heading }) : { lat: null, lng: null }
  return request(`/api/cameras/${encodeURIComponent(id)}/location`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function snapshotUrl(c: Camera): string | null {
  if (!c.snapshotAt || !c.snapshot) return null
  return `${c.snapshot}${c.snapshot.includes('?') ? '&' : '?'}t=${encodeURIComponent(c.snapshotAt)}`
}

// --- Kelola (admin) ---

export type AdminCamera = {
  id: string
  name: string
  /** URL dengan password tersamar (***). */
  mainUrl: string
  subUrl: string | null
  isPublic: boolean
  lockedPrivate: boolean
  transcodeSub: boolean
  lat: number | null
  lng: number | null
  online: boolean | null
  /** Topik forum di grup Telegram rekaman; kosong = rekaman kamera ini tidak ditampilkan. */
  telegramTopic: number | null
}

export type NewCamera = { name: string; mainUrl: string; subUrl?: string; transcodeSub?: boolean; telegramTopic?: number | null }

export type CameraUpdate = {
  name?: string
  mainUrl?: string
  subUrl?: string | null
  transcodeSub?: boolean
  isPublic?: boolean
  lockedPrivate?: boolean
  confirmUnlock?: boolean
  telegramTopic?: number | null
}

export type TestResult = {
  reachable: boolean
  codec: string | null
  width: number | null
  height: number | null
  playable: boolean
  message: string
}

export type AdminUser = {
  uid: string
  username: string
  role: Role
  allowedCameraIds: string[]
  disabled: boolean
}

export type NewUser = { username: string; password: string; role: Role; allowedCameraIds: string[] }
export type UserUpdate = { password?: string; role?: Role; allowedCameraIds?: string[]; disabled?: boolean }

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}

const cam = (id: string) => `/api/admin/cameras/${encodeURIComponent(id)}`
const usr = (uid: string) => `/api/admin/users/${encodeURIComponent(uid)}`

export const adminListCameras = (): Promise<AdminCamera[]> => request('/api/admin/cameras')
export const adminCreateCamera = (body: NewCamera): Promise<AdminCamera> => request('/api/admin/cameras', json('POST', body))
export const adminUpdateCamera = (id: string, body: CameraUpdate): Promise<AdminCamera> => request(cam(id), json('PATCH', body))
export const adminDeleteCamera = (id: string): Promise<void> => request(cam(id), { method: 'DELETE' })
export const adminTestCamera = (body: { mainUrl?: string; id?: string }): Promise<TestResult> =>
  request('/api/admin/cameras/test', json('POST', body))

export const adminListUsers = (): Promise<AdminUser[]> => request('/api/admin/users')
export const adminCreateUser = (body: NewUser): Promise<AdminUser> => request('/api/admin/users', json('POST', body))
export const adminUpdateUser = (uid: string, body: UserUpdate): Promise<AdminUser> => request(usr(uid), json('PATCH', body))
export const adminDeleteUser = (uid: string): Promise<void> => request(usr(uid), { method: 'DELETE' })
