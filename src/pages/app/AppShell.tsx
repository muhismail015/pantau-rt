import { Coffee, FilmStrip, GearSix, GlobeHemisphereEast, House, MapPin, Moon, SidebarSimple, SignOut, Sun, VideoCamera, type Icon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import { Logo } from '../../components/Logo'
import { StateMessage } from '../../components/StateMessage'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { SuikaCredit } from '../../components/SuikaCredit'
import { SESSION_EXPIRED_EVENT } from '../../lib/api'
import { signOut } from '../../lib/auth'
import { useTema } from '../../lib/tema'
import { useCameras, useConfig } from '../../lib/useApi'
import { AccountMenu } from './AccountMenu'
import { ConfirmDialog } from './kelola/ConfirmDialog'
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
const COLLAPSED_KEY = 'pantau.sidebar.collapsed'

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'true'
  } catch {
    return false
  }
}

function AuthorCredit() {
  return (
    <p className="text-xs leading-relaxed text-teks-redup">
      Created, Maintained &amp; Developed by <span className="text-teks">Muh.Ismail</span> with{' '}
      <Coffee size={14} weight="fill" aria-hidden="true" className="inline-block -translate-y-px text-lampu" />
      <span className="sr-only">coffee</span>
    </p>
  )
}

export default function AppShell() {
  const config = useConfig()
  const cameras = useCameras()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [tema, toggleTema] = useTema()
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

  // 'akun' = keluar dari sesi login; 'publik' = meninggalkan mode publik ke halaman depan.
  const [confirmExit, setConfirmExit] = useState<'akun' | 'publik' | null>(null)

  async function exit() {
    if (confirmExit === 'akun') await signOut()
    navigate('/')
  }

  function toggleCollapsed() {
    const next = !collapsed
    setCollapsed(next)
    try {
      localStorage.setItem(COLLAPSED_KEY, String(next))
    } catch {
      // Penyimpanan diblokir: pilihan berlaku sampai halaman ditutup.
    }
  }

  // Label tetap di pohon aksesibilitas saat diciutkan; hanya memudar supaya ikon tidak bergeser.
  const fade = `whitespace-nowrap transition-opacity duration-200 motion-reduce:transition-none ${collapsed ? 'md:opacity-0' : ''}`
  const exitClass = 'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-teks-redup hover:text-teks'

  return (
    <div
      className={`min-h-dvh bg-malam text-teks md:grid md:transition-[grid-template-columns] md:duration-200 md:ease-out motion-reduce:transition-none ${
        collapsed ? 'md:grid-cols-[4.5rem_1fr]' : 'md:grid-cols-[13rem_1fr]'
      }`}
    >
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-garis bg-malam/95 px-4 backdrop-blur md:col-span-2 md:px-5">
        <div className="flex shrink-0 items-center gap-1 md:-ml-2.5">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Lebarkan menu' : 'Ciutkan menu'}
            aria-expanded={!collapsed}
            aria-controls="menu-utama"
            title={collapsed ? 'Lebarkan menu' : 'Ciutkan menu'}
            className="hidden size-11 cursor-pointer items-center justify-center rounded-md text-teks-redup hover:bg-permukaan hover:text-teks md:flex"
          >
            <SidebarSimple size={22} weight={collapsed ? 'regular' : 'fill'} aria-hidden="true" />
          </button>
          <Link to="/app" aria-label="Pantau RT, ke Ringkasan" className="rounded-sm">
            <Logo variant="tema" withWordmark className="h-7 w-auto" />
          </Link>
        </div>
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <button
            type="button"
            onClick={toggleTema}
            aria-label={tema === 'gelap' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
            title={tema === 'gelap' ? 'Tema terang' : 'Tema gelap'}
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-teks-redup hover:bg-permukaan hover:text-teks"
          >
            {tema === 'gelap' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
          </button>
          {viewer ? (
            <AccountMenu username={viewer.username} role={viewer.role} onLogout={() => setConfirmExit('akun')} />
          ) : (
            <>
              <button type="button" onClick={() => setConfirmExit('publik')} className={`${exitClass} cursor-pointer`}>
                <SignOut size={18} aria-hidden="true" />
                <span className="max-[359px]:sr-only">Keluar</span>
              </button>
            </>
          )}
        </div>
      </header>

      <nav
        id="menu-utama"
        aria-label="Menu utama"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-garis bg-permukaan md:sticky md:top-14 md:flex md:h-[calc(100dvh-3.5rem)] md:flex-col md:overflow-hidden md:border-t-0 md:border-r md:bg-malam md:pt-4"
      >
        <ul className={`grid h-14 ${GRID_COLS[nav.length]} md:flex md:h-auto md:flex-col md:gap-1 md:px-3`}>
          {nav.map(({ to, label, icon: IconC, end }) => (
            <li key={to} className="contents md:block">
              <NavLink
                to={to}
                end={end}
                title={collapsed ? label : undefined}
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
                    <IconC size={22} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" className="shrink-0" />
                    <span className={fade}>{label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>

        <SuikaCredit
          variant="tema"
          className={`mt-auto hidden w-52 shrink-0 border-t border-garis px-6 py-4 transition-[opacity,visibility] duration-200 motion-reduce:transition-none md:flex ${
            collapsed ? 'invisible opacity-0' : ''
          }`}
        />
      </nav>

      <main className="flex min-w-0 flex-col px-4 pb-24 pt-5 md:px-8 md:pb-6 md:pt-7">
        {config.state === 'loading' && <LoadingSkeleton variant="page" label="Memuat Pantau RT" />}
        {config.state === 'error' && (
          <StateMessage
            kind="error"
            title="Server Pantau tidak terjangkau"
            detail="Periksa koneksi internet, lalu muat ulang. Kalau masih gagal, server mungkin sedang dimatikan."
            action={{ label: 'Muat ulang', onClick: config.reload }}
          />
        )}
        {config.state === 'ready' && !viewer && (
          <p
            role="note"
            className="mb-4 flex w-fit max-w-full items-center gap-2 rounded-md border border-garis bg-permukaan px-3 py-1.5 text-sm text-teks-redup"
          >
            <GlobeHemisphereEast size={16} aria-hidden="true" className="shrink-0 text-lampu" />
            <span>
              <span className="font-semibold text-teks">Mode publik</span> · hanya kamera yang dibuka untuk umum
            </span>
          </p>
        )}
        {config.state === 'ready' && <Outlet context={{ config: config.data, cameras } satisfies AppData} />}
        {/* Pengisi: halaman pendek pun footernya tetap di dasar. Logo Suika di desktop ada di sidebar. */}
        <div aria-hidden="true" className="grow" />
        <footer className="mt-10 flex flex-col items-center gap-4 pt-10 text-center md:border-t md:border-garis md:pt-4">
          <AuthorCredit />
          <SuikaCredit variant="tema" className="items-center md:hidden" />
        </footer>
      </main>

      {confirmExit && (
        <ConfirmDialog
          title={confirmExit === 'akun' ? 'Keluar dari akun?' : 'Keluar dari mode publik?'}
          body={confirmExit === 'akun' ? 'Kamu perlu masuk lagi untuk melihat kamera rumah.' : 'Kamu akan kembali ke halaman depan.'}
          confirmLabel="Keluar"
          onConfirm={exit}
          onClose={() => setConfirmExit(null)}
        />
      )}
    </div>
  )
}
