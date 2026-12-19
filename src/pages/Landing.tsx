import { Pause, Play } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Logo } from '../components/Logo'
import { SuikaCredit } from '../components/SuikaCredit'
import { getConfig, type AppConfig } from '../lib/api'
import { signOut, warmAuth } from '../lib/auth'
import { AlleyScene } from './landing/AlleyScene'
import { LoginForm } from './landing/LoginForm'

export default function Landing() {
  const [paused, setPaused] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const notice = (location.state as { notice?: string } | null)?.notice
  // undefined = masih dimuat atau gagal; form tetap bisa dibuka dan akan melapor kalau server login tak terjangkau.
  const [config, setConfig] = useState<AppConfig | undefined>()
  const [loggedOut, setLoggedOut] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const loginButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let alive = true
    getConfig().then(
      (c) => alive && setConfig(c),
      () => {},
    )
    return () => {
      alive = false
    }
  }, [])

  const viewer = loggedOut ? null : config?.viewer
  const loginUnavailable = config !== undefined && config.firebase === null

  function openLogin() {
    warmAuth()
    setLoginOpen(true)
  }

  function closeLogin() {
    setLoginOpen(false)
    setTimeout(() => loginButtonRef.current?.focus(), 0)
  }

  async function logout() {
    await signOut()
    setLoggedOut(true)
  }

  return (
    <main className="grid min-h-dvh bg-kapur text-tanah md:grid-cols-[1.3fr_1fr]">
      <section className="relative h-[38vh] min-h-56 md:h-auto md:min-h-dvh">
        <AlleyScene paused={paused} />
        <button
          type="button"
          aria-pressed={paused}
          aria-label={paused ? 'Lanjutkan animasi' : 'Jeda animasi'}
          title={paused ? 'Lanjutkan animasi' : 'Jeda animasi'}
          onClick={() => setPaused((p) => !p)}
          className="absolute bottom-3 left-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-full bg-kapur/70 text-tanah/80 hover:bg-kapur hover:text-tanah motion-reduce:hidden"
        >
          {paused ? <Play size={14} weight="fill" aria-hidden="true" /> : <Pause size={14} weight="fill" aria-hidden="true" />}
        </button>
      </section>

      <section className="flex flex-col justify-center gap-5 px-5 py-6 md:gap-7 md:px-12 lg:px-16">
        <div className="space-y-1">
          <Logo variant="light" withWordmark className="h-9 w-auto md:h-12" />
          <p className="text-sm text-tanah-redup">Pantau Tertib Aman Untuk Rukun Tetangga</p>
        </div>

        <div className="space-y-2 md:space-y-3">
          <h1 className="max-w-[18ch] text-2xl font-extrabold leading-tight tracking-tight text-hijau md:text-4xl">
            Kamera lingkungan, bisa dilihat dari mana saja
          </h1>
          <p className="max-w-[42ch] text-base leading-relaxed text-tanah-redup">
            Tonton siaran langsung kamera yang dibuka untuk umum dan lihat letaknya di peta, tanpa perlu akun.
          </p>
        </div>

        {notice && (
          <p role="status" className="max-w-sm rounded-md bg-white/70 px-3 py-2 text-sm font-medium text-tanah">
            {notice}
          </p>
        )}

        <div className="flex max-w-sm flex-col gap-3">
          {viewer ? (
            <>
              <Link
                to="/app"
                className="inline-flex min-h-12 items-center justify-center rounded-md bg-terakota px-5 font-semibold text-white transition-colors hover:bg-terakota-tua"
              >
                Lanjut sebagai {viewer.username}
              </Link>
              <button
                type="button"
                onClick={logout}
                className="inline-flex min-h-12 items-center justify-center rounded-md border border-tanah/25 px-5 font-semibold text-tanah hover:border-tanah/50"
              >
                Keluar
              </button>
            </>
          ) : loginOpen ? (
            <LoginForm onSuccess={() => navigate('/app')} onCancel={closeLogin} turnstileSiteKey={config?.turnstileSiteKey} />
          ) : (
            <>
              <Link
                to="/app"
                className="inline-flex min-h-12 items-center justify-center rounded-md bg-terakota px-5 font-semibold text-white transition-colors hover:bg-terakota-tua"
              >
                Masuk sebagai publik
              </Link>
              <button
                ref={loginButtonRef}
                type="button"
                disabled={loginUnavailable}
                aria-describedby={loginUnavailable ? 'akun-belum' : undefined}
                onClick={openLogin}
                className="inline-flex min-h-12 items-center justify-center rounded-md border border-tanah/25 px-5 font-semibold text-tanah enabled:hover:border-tanah/50 disabled:text-tanah-redup"
              >
                Masuk dengan akun
              </button>
              {loginUnavailable && (
                <p id="akun-belum" className="-mt-1 text-center text-sm text-tanah-redup">
                  Belum tersedia
                </p>
              )}
            </>
          )}
        </div>

        <SuikaCredit variant="light" className="max-w-sm border-t border-tanah/15 pt-4 md:pt-6" />
      </section>
    </main>
  )
}
