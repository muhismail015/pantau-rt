import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useScrollLock } from '../../../lib/useScrollLock'
import { btnDanger, btnPrimary, btnSecondary } from './ui'

type Props = {
  title: string
  body: ReactNode
  confirmLabel: string
  tone?: 'danger' | 'normal'
  onConfirm: () => Promise<void> | void
  onClose: () => void
}

/** Dialog konfirmasi native. Fokus awal di Batal supaya Enter tidak langsung menghapus. */
export function ConfirmDialog({ title, body, confirmLabel, tone = 'normal', onConfirm, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useScrollLock()

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) {
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
    }
    cancelRef.current?.focus()
  }, [])

  function close() {
    const d = ref.current
    if (d?.open && typeof d.close === 'function') d.close()
    onClose()
  }

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan')
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-judul"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      className="m-auto w-[min(calc(100%-2rem),28rem)] rounded-md border border-garis bg-permukaan p-5 text-teks backdrop:bg-black/70"
    >
      <h2 id="confirm-judul" className="text-base font-semibold">
        {title}
      </h2>
      <div className="mt-2 text-sm text-teks-redup">{body}</div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-bahaya">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button ref={cancelRef} type="button" onClick={close} className={btnSecondary}>
          Batal
        </button>
        <button type="button" onClick={confirm} disabled={busy} className={tone === 'danger' ? btnDanger : btnPrimary}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
