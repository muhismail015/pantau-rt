import type { ReactNode } from 'react'
import { StateMessage } from '../../components/StateMessage'
import { useAppData } from './context'

/** Penjaga tampilan saja; server tetap menolak permintaan admin dari akun lain. */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { config } = useAppData()
  if (config.viewer?.role !== 'admin') {
    return <StateMessage kind="empty" title="Halaman ini khusus admin" detail="Masuk dengan akun admin untuk mengelola kamera dan user." />
  }
  return children
}
