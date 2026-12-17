import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fb = vi.hoisted(() => ({
  user: null as null | { uid: string; getIdToken: (force?: boolean) => Promise<string> },
  signIn: vi.fn(),
  signOut: vi.fn(async () => {}),
  getAuth: vi.fn(),
}))

vi.mock('firebase/app', () => ({ initializeApp: vi.fn(() => ({})) }))
vi.mock('firebase/auth', () => ({
  getAuth: fb.getAuth.mockImplementation(() => ({
    get currentUser() {
      return fb.user
    },
    authStateReady: async () => {},
  })),
  signInWithEmailAndPassword: fb.signIn,
  signOut: fb.signOut,
}))

import {
  LoginError,
  SessionLostError,
  configureAuth,
  getToken,
  hasSessionHint,
  resetAuthForTests,
  signIn,
  signOut,
} from './auth'

const CONFIG = { apiKey: 'k', authDomain: 'p.firebaseapp.com', projectId: 'p', appId: '1:2:web:3' }

function firebaseError(code: string) {
  return Object.assign(new Error(code), { code })
}

beforeEach(() => {
  resetAuthForTests()
  localStorage.clear()
  fb.user = null
  fb.signIn.mockReset()
  fb.getAuth.mockClear()
  configureAuth(CONFIG)
})

afterEach(() => localStorage.clear())

describe('signIn', () => {
  it('memakai email sintetis dari username yang dirapikan dan menandai sesi', async () => {
    fb.signIn.mockImplementation(async (_a, email: string) => {
      fb.user = { uid: 'u1', getIdToken: async () => 'tok' }
      return { user: { uid: 'u1', email } }
    })
    const user = await signIn(' Ayah ', 'rahasia123')
    expect(fb.signIn).toHaveBeenCalledWith(expect.anything(), 'ayah@pantau.local', 'rahasia123')
    expect(user).toEqual({ uid: 'u1', username: 'ayah' })
    expect(hasSessionHint()).toBe(true)
    expect(await getToken()).toBe('tok')
  })

  it.each([
    ['auth/invalid-credential', 'wrong-credentials'],
    ['auth/wrong-password', 'wrong-credentials'],
    ['auth/user-not-found', 'wrong-credentials'],
    ['auth/invalid-email', 'wrong-credentials'],
    ['auth/user-disabled', 'disabled'],
    ['auth/too-many-requests', 'too-many'],
    ['auth/network-request-failed', 'network'],
    ['auth/aneh', 'network'],
  ])('kode %s menjadi %s', async (code, expected) => {
    fb.signIn.mockRejectedValue(firebaseError(code))
    const err = await signIn('ayah', 'x').catch((e) => e)
    expect(err).toBeInstanceOf(LoginError)
    expect(err.code).toBe(expected)
    expect(hasSessionHint()).toBe(false)
  })

  it('tanpa konfigurasi Firebase gagal sebagai network', async () => {
    resetAuthForTests()
    const err = await signIn('ayah', 'rahasia123').catch((e) => e)
    expect(err.code).toBe('network')
  })
})

describe('getToken', () => {
  it('tanpa tanda sesi tidak memuat Firebase', async () => {
    expect(await getToken()).toBeNull()
    expect(fb.getAuth).not.toHaveBeenCalled()
  })

  it('tanda sesi ada tapi user sudah tidak ada: tanda dihapus dan sesi dianggap hilang', async () => {
    // Firebase mengeluarkan user yang dinonaktifkan atau dicabut saat halaman dimuat ulang.
    localStorage.setItem('pantau.session', '1')
    await expect(getToken()).rejects.toBeInstanceOf(SessionLostError)
    expect(hasSessionHint()).toBe(false)
  })

  it('meneruskan forceRefresh', async () => {
    const getIdToken = vi.fn(async (force?: boolean) => (force ? 'baru' : 'lama'))
    fb.user = { uid: 'u1', getIdToken }
    localStorage.setItem('pantau.session', '1')
    expect(await getToken(true)).toBe('baru')
  })
})

it('signOut menghapus tanda sesi', async () => {
  fb.user = { uid: 'u1', getIdToken: async () => 't' }
  localStorage.setItem('pantau.session', '1')
  await getToken()
  await signOut()
  expect(hasSessionHint()).toBe(false)
  expect(fb.signOut).toHaveBeenCalled()
})
