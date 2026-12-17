// Login Firebase. SDK-nya baru dimuat saat dibutuhkan (klik "Masuk dengan akun" atau ada sesi
// tersimpan), jadi pengunjung publik tidak ikut mengunduhnya.
import type { Auth } from 'firebase/auth'

export type FirebaseWebConfig = { apiKey: string; authDomain: string; projectId: string; appId: string }
export type SessionUser = { uid: string; username: string }
export type LoginErrorCode = 'wrong-credentials' | 'disabled' | 'too-many' | 'network'

/** Ada tanda sesi tapi Firebase sudah tidak punya user (dinonaktifkan, password diganti, atau dikeluarkan). */
export class SessionLostError extends Error {
  constructor() {
    super('session-lost')
    this.name = 'SessionLostError'
  }
}

export class LoginError extends Error {
  code: LoginErrorCode

  constructor(code: LoginErrorCode) {
    super(code)
    this.name = 'LoginError'
    this.code = code
  }
}

const SESSION_KEY = 'pantau.session'
const EMAIL_DOMAIN = 'pantau.local'

type Loaded = { auth: Auth; mod: typeof import('firebase/auth') }

let config: FirebaseWebConfig | null = null
let loading: Promise<Loaded> | null = null

export function configureAuth(next: FirebaseWebConfig | null): void {
  config = next
}

export function resetAuthForTests(): void {
  config = null
  loading = null
}

export function hasSessionHint(): boolean {
  try {
    return localStorage.getItem(SESSION_KEY) === '1'
  } catch {
    return false
  }
}

function setSessionHint(on: boolean) {
  try {
    if (on) localStorage.setItem(SESSION_KEY, '1')
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    // localStorage tidak tersedia (mode privat): sesi tetap jalan sampai tab ditutup
  }
}

function load(): Promise<Loaded> {
  if (!config) return Promise.reject(new LoginError('network'))
  const cfg = config
  loading ??= (async () => {
    const [{ initializeApp }, mod] = await Promise.all([import('firebase/app'), import('firebase/auth')])
    const auth = mod.getAuth(initializeApp(cfg, 'pantau'))
    await auth.authStateReady()
    return { auth, mod }
  })().catch((e) => {
    loading = null
    throw e
  })
  return loading
}

function codeOf(e: unknown): LoginErrorCode {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : ''
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'wrong-credentials'
    case 'auth/user-disabled':
      return 'disabled'
    case 'auth/too-many-requests':
      return 'too-many'
    default:
      return 'network'
  }
}

export async function signIn(username: string, password: string): Promise<SessionUser> {
  const clean = username.trim().toLowerCase()
  let loaded: Loaded
  try {
    loaded = await load()
  } catch {
    throw new LoginError('network')
  }
  try {
    const cred = await loaded.mod.signInWithEmailAndPassword(loaded.auth, `${clean}@${EMAIL_DOMAIN}`, password)
    setSessionHint(true)
    return { uid: cred.user.uid, username: clean }
  } catch (e) {
    throw new LoginError(codeOf(e))
  }
}

export async function signOut(): Promise<void> {
  setSessionHint(false)
  if (!loading) return
  try {
    const { auth, mod } = await loading
    await mod.signOut(auth)
  } catch {
    // tanda sesi sudah dihapus; sisa sesi Firebase tidak dipakai lagi
  }
}

/** Token terbaru, atau null kalau tidak login. Melempar kalau SDK login gagal dimuat. */
export async function getToken(forceRefresh = false): Promise<string | null> {
  if (!hasSessionHint() || !config) return null
  const { auth } = await load()
  const user = auth.currentUser
  if (!user) {
    setSessionHint(false)
    throw new SessionLostError()
  }
  return user.getIdToken(forceRefresh)
}

/** Mulai unduh SDK login lebih awal (saat form dibuka) supaya tombol Masuk tidak menunggu lama. */
export function warmAuth(): void {
  if (config) load().catch(() => {})
}
