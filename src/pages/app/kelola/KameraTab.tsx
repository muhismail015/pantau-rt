import { LockSimple, Plus } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { StateMessage } from '../../../components/StateMessage'
import { LoadingSkeleton } from '../../../components/LoadingSkeleton'
import { adminListCameras, adminUpdateCamera, ApiError, type AdminCamera } from '../../../lib/api'
import { ConfirmDialog } from './ConfirmDialog'
import { KameraForm } from './KameraForm'
import { btnPrimary, btnSecondary } from './ui'

type List = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: AdminCamera[] }
type Mode = { kind: 'list' } | { kind: 'add' } | { kind: 'edit'; camera: AdminCamera }

function statusText(online: boolean | null): string {
  if (online === true) return 'Menyala'
  if (online === false) return 'Mati'
  return 'Status belum dicek'
}

function errorText(e: unknown): string {
  return e instanceof ApiError || e instanceof Error ? e.message : 'Gagal memuat'
}

export function KameraTab() {
  const [list, setList] = useState<List>({ state: 'loading' })
  const [mode, setMode] = useState<Mode>({ kind: 'list' })
  const [unlocking, setUnlocking] = useState<AdminCamera | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  const load = useCallback(async () => {
    try {
      setList({ state: 'ready', data: await adminListCameras() })
    } catch (e) {
      setList({ state: 'error', message: errorText(e) })
    }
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
    setTimeout(() => (el?.isConnected ? el : document.getElementById('kamera-tambah'))?.focus(), 0)
  }

  async function patch(camera: AdminCamera, body: Parameters<typeof adminUpdateCamera>[1]) {
    setPending(camera.id)
    setRowError(null)
    try {
      const updated = await adminUpdateCamera(camera.id, body)
      setList((l) => (l.state === 'ready' ? { state: 'ready', data: l.data.map((c) => (c.id === updated.id ? updated : c)) } : l))
    } catch (e) {
      setRowError(`${camera.name}: ${errorText(e)}`)
    } finally {
      setPending(null)
    }
  }

  if (mode.kind !== 'list') {
    return (
      <KameraForm
        camera={mode.kind === 'edit' ? mode.camera : undefined}
        onDone={() => backToList(true)}
        onCancel={() => backToList(false)}
      />
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-teks-redup">
          {list.state === 'ready' ? `${list.data.length} kamera` : 'Kamera'}
        </p>
        <button id="kamera-tambah" type="button" onClick={() => open({ kind: 'add' })} className={btnPrimary}>
          <Plus size={18} aria-hidden="true" />
          Tambah kamera
        </button>
      </div>

      {list.state === 'loading' && <LoadingSkeleton variant="rows" label="Memuat kamera" />}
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
      {list.state === 'ready' && list.data.length === 0 && (
        <StateMessage kind="empty" title="Belum ada kamera." detail="Kamera yang ditambahkan selalu mulai sebagai privat." />
      )}

      {rowError && (
        <p role="alert" className="text-sm text-bahaya">
          {rowError}
        </p>
      )}

      {list.state === 'ready' && list.data.length > 0 && (
        <ul className="divide-y divide-garis rounded-md border border-garis">
          {list.data.map((c) => {
            const nameId = `kamera-${c.id}-nama`
            return (
              <li key={c.id} aria-labelledby={nameId} className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
                <div className="min-w-0 flex-1">
                  <p id={nameId} className="truncate font-semibold">
                    {c.name}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-teks-redup">
                    <span className={c.online === false ? 'text-bahaya' : undefined}>{statusText(c.online)}</span>
                    {c.lockedPrivate && (
                      <span className="inline-flex items-center gap-1">
                        <LockSimple size={14} aria-hidden="true" />
                        Terkunci privat
                      </span>
                    )}
                    {c.transcodeSub && <span>Sub dibuat server</span>}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex min-h-11 items-center gap-2 pr-1 text-sm">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={c.isPublic}
                      aria-label="Publik"
                      disabled={c.lockedPrivate || pending === c.id}
                      onClick={() => patch(c, { isPublic: !c.isPublic })}
                      className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-garis bg-malam transition-colors aria-checked:border-lampu aria-checked:bg-lampu disabled:cursor-default disabled:opacity-50"
                    >
                      <span
                        aria-hidden="true"
                        className={`size-4 rounded-full bg-teks transition-transform ${c.isPublic ? 'translate-x-6 bg-malam' : 'translate-x-1'}`}
                      />
                    </button>
                    <span aria-hidden="true">Publik</span>
                  </label>
                  {c.lockedPrivate ? (
                    <button type="button" onClick={() => setUnlocking(c)} className={btnSecondary}>
                      Lepas kunci privat
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={pending === c.id}
                      onClick={() => patch(c, { lockedPrivate: true })}
                      className={btnSecondary}
                    >
                      Kunci privat
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Ubah ${c.name}`}
                    onClick={() => open({ kind: 'edit', camera: c })}
                    className={btnSecondary}
                  >
                    Ubah
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {unlocking && (
        <ConfirmDialog
          title={`Lepas kunci privat ${unlocking.name}?`}
          body={
            <p>
              Setelah kuncinya dilepas, kamera ini bisa dijadikan publik dan ditonton siapa saja lewat internet. Kamera rumah
              sebaiknya tetap terkunci.
            </p>
          }
          confirmLabel="Lepas kunci privat"
          onConfirm={() => patch(unlocking, { lockedPrivate: false, confirmUnlock: true })}
          onClose={() => setUnlocking(null)}
        />
      )}
    </div>
  )
}
