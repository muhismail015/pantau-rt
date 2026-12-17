import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LoginError, signIn, type LoginErrorCode } from '../../lib/auth'

const MESSAGES: Record<LoginErrorCode, string> = {
  'wrong-credentials': 'Username atau password salah',
  disabled: 'Akun ini dinonaktifkan',
  'too-many': 'Terlalu banyak percobaan, coba lagi beberapa menit lagi',
  network: 'Tidak bisa menghubungi server login',
}

const inputClass =
  'min-h-12 w-full rounded-md border border-tanah/30 bg-white px-3 text-base text-tanah focus:border-terakota focus:outline-2 focus:outline-offset-1 focus:outline-terakota'

type Props = { onSuccess: () => void; onCancel: () => void }

export function LoginForm({ onSuccess, onCancel }: Props) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const usernameRef = useRef<HTMLInputElement>(null)

  useEffect(() => usernameRef.current?.focus(), [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await signIn(username, password)
      onSuccess()
    } catch (err) {
      setError(MESSAGES[err instanceof LoginError ? err.code : 'network'])
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-label="Masuk dengan akun">
      <div className="flex flex-col gap-1">
        <label htmlFor="login-username" className="text-sm font-semibold text-tanah">
          Username
        </label>
        <input
          ref={usernameRef}
          id="login-username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className={inputClass}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="login-password" className="text-sm font-semibold text-tanah">
          Password
        </label>
        <input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-terakota-tua">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-12 flex-1 items-center justify-center rounded-md bg-terakota px-5 font-semibold text-white transition-colors hover:bg-terakota-tua disabled:opacity-70"
        >
          {busy ? 'Memeriksa...' : 'Masuk'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-12 items-center justify-center rounded-md border border-tanah/25 px-5 font-semibold text-tanah hover:border-tanah/50"
        >
          Batal
        </button>
      </div>
    </form>
  )
}
