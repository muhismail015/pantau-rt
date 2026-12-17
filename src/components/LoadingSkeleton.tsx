type Variant = 'cards' | 'rows' | 'map' | 'playback' | 'page'

type Props = {
  variant: Variant
  /** Dibacakan pembaca layar; tidak tampil. */
  label: string
}

function Bone({ className = '' }: { className?: string }) {
  return <span data-skeleton aria-hidden="true" className={`block animate-pulse rounded-md bg-permukaan motion-reduce:animate-none ${className}`} />
}

function Cards() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-3 rounded-md border border-garis p-3">
          <Bone className="aspect-video w-full" />
          <Bone className="h-4 w-2/3" />
          <Bone className="h-3 w-1/3" />
        </div>
      ))}
    </div>
  )
}

function Rows() {
  return (
    <div className="divide-y divide-garis border-y border-garis">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-3 py-3">
          <Bone className="h-10 w-10 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <Bone className="h-4 w-1/2" />
            <Bone className="h-3 w-1/3" />
          </div>
          <Bone className="h-9 w-20 shrink-0" />
        </div>
      ))}
    </div>
  )
}

function Playback() {
  return (
    <div className="space-y-4">
      <Bone className="aspect-video w-full" />
      <div className="flex items-center gap-2">
        <Bone className="size-11" />
        <Bone className="size-11" />
        <Bone className="size-11" />
        <Bone className="ml-2 h-4 w-28" />
      </div>
      <Bone className="h-20 w-full" />
      <div className="divide-y divide-garis border-y border-garis">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 py-2.5">
            <Bone className="aspect-video w-24 shrink-0 sm:w-32" />
            <div className="min-w-0 flex-1 space-y-2">
              <Bone className="h-4 w-20" />
              <Bone className="h-3 w-14" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Page() {
  return (
    <div className="space-y-5">
      <Bone className="h-7 w-40" />
      <Cards />
    </div>
  )
}

const VARIANTS: Record<Variant, () => React.JSX.Element> = {
  cards: Cards,
  rows: Rows,
  map: () => <Bone className="h-[60dvh] min-h-72 w-full" />,
  playback: Playback,
  page: Page,
}

/** Kerangka berbentuk isi yang sedang dimuat, menggantikan teks "Memuat …". */
export function LoadingSkeleton({ variant, label }: Props) {
  const Shape = VARIANTS[variant]
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <Shape />
    </div>
  )
}
