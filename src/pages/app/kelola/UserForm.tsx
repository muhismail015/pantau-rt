import { useEffect, useRef, useState, type FormEvent } from 'react'
import { adminCreateUser, adminUpdateUser, type AdminCamera, type AdminUser, type Role, type UserUpdate } from '../../../lib/api'
import { btnPrimary, btnSecondary, hintClass, inputClass, labelClass } from './ui'

type Props = {
  /** Kosong = buat user baru. */
  user?: AdminUser
  /** null = daftar kamera gagal dimuat; izin kamera tidak diubah. */
  cameras: AdminCamera[] | null
  onDone: () => void
  onCancel: () => void
}

export function UserForm({ user, cameras, onDone, onCancel }: Props) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>(user?.role ?? 'user')
  const [allowed, setAllowed] = useState<string[]>(user?.allowedCameraIds ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => headingRef.current?.focus(), [])

  function toggle(id: string, on: boolean) {
    setAllowed((ids) => (on ? [...ids, id] : ids.filter((x) => x !== id)))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    // Hanya id kamera yang masih ada; id kamera yang sudah dihapus ikut dibersihkan saat disimpan.
    const known = cameras ? cameras.filter((c) => allowed.includes(c.id)).map((c) => c.id) : null
    try {
      if (user) {
        const body: UserUpdate = { role }
        if (role === 'user' && known) body.allowedCameraIds = known
        if (password) body.password = password
        await adminUpdateUser(user.uid, body)
      } else {
        await adminCreateUser({
          username: username.trim().toLowerCase(),
          password,
          role,
          allowedCameraIds: role === 'user' ? (known ?? []) : [],
        })
      }
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan')
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="user-form-judul" className="max-w-xl space-y-4">
      <h2 id="user-form-judul" ref={headingRef} tabIndex={-1} className="text-lg font-semibold focus:outline-none">
        {user ? `Ubah ${user.username}` : 'Buat user'}
      </h2>

      <form onSubmit={submit} className="space-y-4">
        {!user && (
          <div className="space-y-1">
            <label htmlFor="user-username" className={labelClass}>
              Username
            </label>
            <input
              id="user-username"
              required
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,31}"
              aria-describedby="user-username-hint"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={inputClass}
            />
            <p id="user-username-hint" className={hintClass}>
              Huruf kecil, angka, titik, garis bawah, atau strip; 3 sampai 32 karakter.
            </p>
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor="user-password" className={labelClass}>
            {user ? 'Password baru (kosongkan kalau tidak diganti)' : 'Password'}
          </label>
          <input
            id="user-password"
            type="password"
            required={!user}
            minLength={8}
            autoComplete="new-password"
            aria-describedby="user-password-hint"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
          <p id="user-password-hint" className={hintClass}>
            Minimal 8 karakter. Sampaikan ke orangnya secara langsung.
          </p>
        </div>

        <fieldset className="space-y-1">
          <legend className={labelClass}>Peran</legend>
          <div className="flex gap-4">
            {(['user', 'admin'] as const).map((r) => (
              <label key={r} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-teks">
                <input
                  type="radio"
                  name="peran"
                  value={r}
                  checked={role === r}
                  onChange={() => setRole(r)}
                  className="size-4 accent-lampu"
                />
                {r === 'admin' ? 'Admin' : 'User'}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-1">
          <legend className={labelClass}>Kamera yang boleh dilihat</legend>
          {role === 'admin' ? (
            <p className={hintClass}>Admin melihat semua kamera</p>
          ) : cameras === null ? (
            <p className="text-sm text-bahaya">Daftar kamera belum bisa dimuat. Izin kamera tidak diubah.</p>
          ) : cameras.length === 0 ? (
            <p className={hintClass}>Belum ada kamera.</p>
          ) : (
            <>
              <p className={hintClass}>Kamera publik selalu terlihat, tidak perlu dicentang.</p>
              <ul className="grid gap-x-4 sm:grid-cols-2">
                {cameras.map((c) => (
                  <li key={c.id}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-teks">
                      <input
                        type="checkbox"
                        checked={allowed.includes(c.id)}
                        onChange={(e) => toggle(c.id, e.target.checked)}
                        className="size-4 accent-lampu"
                      />
                      {c.name}
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
        </fieldset>

        {error && (
          <p role="alert" className="text-sm text-bahaya">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2 border-t border-garis pt-4">
          <button type="submit" disabled={busy} className={btnPrimary}>
            {busy ? 'Menyimpan...' : 'Simpan'}
          </button>
          <button type="button" onClick={onCancel} className={btnSecondary}>
            Batal
          </button>
        </div>
      </form>
    </section>
  )
}
