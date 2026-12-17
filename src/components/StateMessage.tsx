type Props = {
  kind: 'loading' | 'empty' | 'error'
  title: string
  detail?: string
  action?: { label: string; onClick: () => void }
  tone?: 'dark' | 'light'
}

export function StateMessage({ kind, title, detail, action, tone = 'dark' }: Props) {
  const role = kind === 'error' ? 'alert' : kind === 'loading' ? 'status' : undefined
  const muted = tone === 'dark' ? 'text-teks-redup' : 'text-tanah/80'
  const heading = tone === 'dark' ? 'text-teks' : 'text-tanah'

  return (
    <div role={role} className="flex flex-col items-start gap-2 py-8">
      <p className={`flex items-center gap-3 text-base font-semibold ${kind === 'error' ? 'text-bahaya' : heading}`}>
        {kind === 'loading' && (
          <span aria-hidden="true" className="size-2.5 animate-pulse rounded-full bg-lampu" />
        )}
        {title}
      </p>
      {detail && <p className={`max-w-prose text-sm ${muted}`}>{detail}</p>}
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="mt-2 min-h-11 rounded-md border border-garis px-4 text-sm font-semibold text-teks hover:border-lampu hover:text-lampu active:translate-y-px"
        >
          {action.label}
        </button>
      )}
    </div>
  )
}
