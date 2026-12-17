import { Plus } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { StateMessage } from '../../../components/StateMessage'
import { LoadingSkeleton } from '../../../components/LoadingSkeleton'
import { adminDeleteUser, adminListCameras, adminListUsers, adminUpdateUser, type AdminCamera, type AdminUser } from '../../../lib/api'
import { ConfirmDialog } from './ConfirmDialog'
import { UserForm } from './UserForm'
import { btnDanger, btnPrimary, btnSecondary } from './ui'

type List = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: AdminUser[] }
type Mode = { kind: 'list' } | { kind: 'add' } | { kind: 'edit'; user: AdminUser }

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : 'Gagal memuat'
}

/** `me` = username akun yang sedang membuka, untuk menyembunyikan aksi ke diri sendiri. */
export function UserTab({ me }: { me: string }) {
  const [list, setList] = useState<List>({ state: 'loading' })
  const [cameras, setCameras] = useState<AdminCamera[] | null>(null)
  const [mode, setMode] = useState<Mode>({ kind: 'list' })
  const [deleting, setDeleting] = useState<AdminUser | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  const load = useCallback(async () => {
    try {
      setList({ state: 'ready', data: await adminListUsers() })
    } catch (e) {
      setList({ state: 'error', message: errorText(e) })
    }
    adminListCameras().then(setCameras, () => setCameras(null))
  }, [])

  useEffect(() => {
    // Muat daftar saat tab dibuka; setState terjadi setelah permintaan selesai.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  function open(next: Mode) {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setMode(next)
  }

  function backToList(reload: boolean) {
    setMode({ kind: 'list' })
    if (reload) load()
    const el = returnFocus.current
    setTimeout(() => (el?.isConnected ? el : document.getElementById('user-buat'))?.focus(), 0)
  }

  async function setDisabled(user: AdminUser, disabled: boolean) {
    setPending(user.uid)
    setRowError(null)
    try {
      const updated = await adminUpdateUser(user.uid, { disabled })
      setList((l) => (l.state === 'ready' ? { state: 'ready', data: l.data.map((u) => (u.uid === updated.uid ? updated : u)) } : l))
    } catch (e) {
      setRowError(`${user.username}: ${errorText(e)}`)
    } finally {
      setPending(null)
    }
  }

  function cameraCount(u: AdminUser): string {
    if (u.role === 'admin') return 'Semua kamera'
    const n = cameras ? u.allowedCameraIds.filter((id) => cameras.some((c) => c.id === id)).length : u.allowedCameraIds.length
    return n === 0 ? 'Hanya kamera publik' : `${n} kamera`
  }

  if (mode.kind !== 'list') {
    return (
      <UserForm
        user={mode.kind === 'edit' ? mode.user : undefined}
        cameras={cameras}
        onDone={() => backToList(true)}
        onCancel={() => backToList(false)}
      />
    )
  }

  const users = list.state === 'ready' ? [...list.data].sort((a, b) => a.username.localeCompare(b.username)) : []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-teks-redup">{list.state === 'ready' ? `${list.data.length} user` : 'User'}</p>
        <button id="user-buat" type="button" onClick={() => open({ kind: 'add' })} className={btnPrimary}>
          <Plus size={18} aria-hidden="true" />
          Buat user
        </button>
      </div>

      {list.state === 'loading' && <LoadingSkeleton variant="rows" label="Memuat user" />}
      {list.state === 'error' && (
        <StateMessage
          kind="error"
          title={list.message}
          action={{
            label: 'Coba lagi',
            onClick: () => {
              setList({ state: 'loading' })
              load()
            },
          }}
        />
      )}

      {rowError && (
        <p role="alert" className="text-sm text-bahaya">
          {rowError}
        </p>
      )}

      {users.length > 0 && (
        <ul className="divide-y divide-garis rounded-md border border-garis">
          {users.map((u) => {
            const self = u.username === me
            const nameId = `user-${u.uid}-nama`
            return (
              <li key={u.uid} aria-labelledby={nameId} className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-2">
                    <span id={nameId} className="truncate font-semibold">
                      {u.username}
                    </span>
                    {self && <span className="text-sm text-teks-redup">(Anda)</span>}
                  </p>
                  <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-teks-redup">
                    <span>{u.role === 'admin' ? 'Admin' : 'User'}</span>
                    <span className={u.disabled ? 'text-bahaya' : undefined}>{u.disabled ? 'Nonaktif' : 'Aktif'}</span>
                    <span>{cameraCount(u)}</span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" aria-label={`Ubah ${u.username}`} onClick={() => open({ kind: 'edit', user: u })} className={btnSecondary}>
                    Ubah
                  </button>
                  {!self && (
                    <>
                      <button
                        type="button"
                        aria-label={`${u.disabled ? 'Aktifkan' : 'Nonaktifkan'} ${u.username}`}
                        disabled={pending === u.uid}
                        onClick={() => setDisabled(u, !u.disabled)}
                        className={btnSecondary}
                      >
                        {u.disabled ? 'Aktifkan' : 'Nonaktifkan'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Hapus user ${u.username}`}
                        onClick={() => setDeleting(u)}
                        className={btnDanger}
                      >
                        Hapus user
                      </button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Hapus user ${deleting.username}?`}
          body={<p>Akun ini tidak bisa masuk lagi. Untuk menghentikan sementara, pakai Nonaktifkan.</p>}
          confirmLabel="Hapus user"
          tone="danger"
          onConfirm={async () => {
            await adminDeleteUser(deleting.uid)
            load()
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  )
}
