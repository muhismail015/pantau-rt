import { House, SignOut } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { Role } from '../../lib/api'

type Props = { username: string; role: Role; onLogout: () => void }

/** Lingkaran inisial di kanan atas; klik membuka kartu kecil berisi nama, peran, dan Keluar. */
export function AccountMenu({ username, role, onLogout }: Props) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const initial = username.trim().charAt(0).toUpperCase() || '?'

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const item = 'flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-md px-3 text-sm text-teks-redup hover:bg-malam hover:text-teks'

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Akun ${username}`}
        aria-expanded={open}
        aria-controls="menu-akun"
        onClick={() => setOpen((v) => !v)}
        className="flex size-11 cursor-pointer items-center justify-center rounded-full"
      >
        <span
          aria-hidden="true"
          className={`flex size-9 items-center justify-center rounded-full border text-sm font-bold ${
            open ? 'border-lampu bg-lampu text-di-lampu' : 'border-garis bg-permukaan text-lampu hover:border-lampu'
          }`}
        >
          {initial}
        </span>
      </button>
      {open && (
        <div
          id="menu-akun"
          className="absolute right-0 top-full z-30 mt-1 w-56 rounded-md border border-garis bg-permukaan p-1.5 shadow-lg shadow-black/40"
        >
          <div className="px-3 pb-2 pt-1.5">
            <p className="truncate text-sm font-semibold text-teks">{username}</p>
            <p className="text-xs text-teks-redup">{role === 'admin' ? 'Admin' : 'Anggota'}</p>
          </div>
          <div className="border-t border-garis pt-1.5">
            <Link to="/" onClick={() => setOpen(false)} className={item}>
              <House size={18} aria-hidden="true" />
              Halaman awal
            </Link>
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onLogout()
              }}
              className={`${item} hover:text-bahaya`}
            >
              <SignOut size={18} aria-hidden="true" />
              Keluar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
