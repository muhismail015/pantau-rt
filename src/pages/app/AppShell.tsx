import { FilmStrip, GearSix, House, MapPin, SignOut, VideoCamera, type Icon } from '@phosphor-icons/react'
import { useEffect } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import { Logo } from '../../components/Logo'
import { StateMessage } from '../../components/StateMessage'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { SESSION_EXPIRED_EVENT } from '../../lib/api'
import { signOut } from '../../lib/auth'
import { useCameras, useConfig } from '../../lib/useApi'
import type { AppData } from './context'

type NavItem = { to: string; label: string; icon: Icon; end?: boolean }

const NAV: NavItem[] = [
  { to: '/app', label: 'Ringkasan', icon: House, end: true },
  { to: '/app/peta', label: 'Peta', icon: MapPin },
  { to: '/app/live', label: 'Live', icon: VideoCamera },
  { to: '/app/playback', label: 'Playback', icon: FilmStrip },
]
const ADMIN_NAV: NavItem = { to: '/app/kelola', label: 'Kelola', icon: GearSix }
// Kelas ditulis utuh agar terbaca Tailwind.
const GRID_COLS: Record<number, string> = { 3: 'grid-cols-3', 4: 'grid-cols-4', 5: 'grid-cols-5' }

export default function AppShell() {
  const config = useConfig()
  const cameras = useCameras()
  const navigate = useNavigate()
  const viewer = config.state === 'ready' ? config.data.viewer : null
  // Pengunjung publik melihat peta di Ringkasan; /app/peta tetap bisa dibuka dari tautan lama.
  const nav = !viewer ? NAV.filter((n) => n.to !== '/app/peta') : viewer.role === 'admin' ? [...NAV, ADMIN_NAV] : NAV

  useEffect(() => {
    const onExpired = (e: Event) => {
      const notice = (e as CustomEvent<string>).detail
      navigate('/', { replace: true, state: { notice } })
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  }, [navigate])

  async function logout() {
    await signOut()
    navigate('/')
  }

  const exitClass = 'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-teks-redup hover:text-teks'

  return (
    <div className="min-h-dvh bg-malam text-teks md:grid md:grid-cols-[13rem_1fr]">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-garis bg-malam/95 px-4 backdrop-blur md:col-span-2 md:px-5">
        <Link to="/" aria-label="Pantau RT, halaman awal" className="shrink-0 rounded-sm">
          <Logo variant="dark" withWordmark className="h-7 w-auto" />
        </Link>
        <div className="flex min-w-0 items-center gap-2 text-sm">
          {viewer ? (
            <span className="min-w-0 max-w-[7.5rem] truncate font-medium text-teks sm:max-w-[12rem]">
              {viewer.role === 'admin' ? `${viewer.username} (admin)` : viewer.username}
            </span>
          ) : (
            <span className="whitespace-nowrap rounded-md border border-garis px-2.5 py-1 text-teks-redup">Mode publik</span>
          )}
          {viewer ? (
            <button type="button" onClick={logout} className={`${exitClass} cursor-pointer`}>
              <SignOut size={18} aria-hidden="true" />
              <span className="max-[359px]:sr-only">Keluar</span>
            </button>
          ) : (
            <Link to="/" className={exitClass}>
              <SignOut size={18} aria-hidden="true" />
              <span className="max-[359px]:sr-only">Keluar</span>
            </Link>
          )}
        </div>
      </header>

      <nav
        aria-label="Menu utama"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-garis bg-permukaan md:sticky md:top-14 md:h-[calc(100dvh-3.5rem)] md:border-t-0 md:border-r md:bg-malam md:py-4"
      >
        <ul
          className={`grid h-14 ${GRID_COLS[nav.length]} md:flex md:h-auto md:flex-col md:gap-1 md:px-3`}
        >
          {nav.map(({ to, label, icon: IconC, end }) => (
            <li key={to} className="contents md:block">
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) =>
                  `relative flex min-h-11 flex-col items-center justify-center gap-0.5 text-xs md:flex-row md:justify-start md:gap-3 md:rounded-md md:px-3 md:py-2.5 md:text-sm ${
                    isActive
                      ? 'font-bold text-teks before:absolute before:inset-x-6 before:top-0 before:h-0.5 before:bg-lampu md:bg-permukaan md:before:inset-x-auto md:before:inset-y-2 md:before:left-0 md:before:h-auto md:before:w-0.5'
                      : 'font-medium text-teks-redup hover:text-teks'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <IconC size={22} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" />
                    {label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <main className="min-w-0 px-4 pb-24 pt-5 md:px-8 md:pb-10 md:pt-7">
        {config.state === 'loading' && <LoadingSkeleton variant="page" label="Memuat Pantau RT" />}
        {config.state === 'error' && (
          <StateMessage
            kind="error"
            title="Server Pantau tidak terjangkau"
            detail="Periksa koneksi internet, lalu muat ulang. Kalau masih gagal, server mungkin sedang dimatikan."
            action={{ label: 'Muat ulang', onClick: config.reload }}
          />
        )}
        {config.state === 'ready' && <Outlet context={{ config: config.data, cameras } satisfies AppData} />}
      </main>
    </div>
  )
}
