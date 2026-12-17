import { useRef, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router'
import { AdminOnly } from './AdminOnly'
import { useAppData } from './context'
import { KameraTab } from './kelola/KameraTab'
import { RekamanTab } from './kelola/RekamanTab'
import { UserTab } from './kelola/UserTab'

const TABS = [
  { id: 'kamera', label: 'Kamera' },
  { id: 'user', label: 'User' },
  { id: 'rekaman', label: 'Rekaman' },
] as const
type TabId = (typeof TABS)[number]['id']

function KelolaTabs() {
  const { config } = useAppData()
  const [params, setParams] = useSearchParams()
  const active: TabId = TABS.find((t) => t.id === params.get('tab'))?.id ?? 'kamera'
  const refs = useRef<Record<TabId, HTMLButtonElement | null>>({ kamera: null, user: null, rekaman: null })

  function select(id: TabId, focus = false) {
    setParams(id === 'kamera' ? {} : { tab: id }, { replace: true })
    if (focus) refs.current[id]?.focus()
  }

  function onKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const i = TABS.findIndex((t) => t.id === active)
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length
    select(TABS[next].id, true)
  }

  return (
    <>
      <div role="tablist" aria-label="Bagian Kelola" onKeyDown={onKey} className="flex gap-1 border-b border-garis">
        {TABS.map((t) => {
          const selected = t.id === active
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el
              }}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(t.id)}
              className={`-mb-px min-h-11 cursor-pointer border-b-2 px-4 text-sm ${
                selected ? 'border-lampu font-bold text-teks' : 'border-transparent font-medium text-teks-redup hover:text-teks'
              }`}
            >
              {t.label}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" id={`panel-${active}`} aria-labelledby={`tab-${active}`} className="pt-5">
        {active === 'kamera' && <KameraTab />}
        {active === 'user' && <UserTab me={config.viewer?.username ?? ''} />}
        {active === 'rekaman' && <RekamanTab timeZone={config.timezone} />}
      </div>
    </>
  )
}

export default function Kelola() {
  return (
    <section className="space-y-5">
      <h1 className="text-xl font-bold tracking-tight md:text-2xl">Kelola</h1>
      <AdminOnly>
        <KelolaTabs />
      </AdminOnly>
    </section>
  )
}
