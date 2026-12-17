import { useOutletContext } from 'react-router'
import type { AppConfig } from '../../lib/api'
import type { CamerasResource } from '../../lib/useApi'

/** Disediakan AppShell untuk semua halaman dashboard: satu polling kamera dipakai bersama. */
export type AppData = { config: AppConfig; cameras: CamerasResource }

export function useAppData(): AppData {
  return useOutletContext<AppData>()
}
