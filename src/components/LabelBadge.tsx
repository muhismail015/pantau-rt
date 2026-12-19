import { labelText } from '../lib/recordings'
import { labelStyle, withAlpha } from '../lib/labels'

type Props = { label: string | null; className?: string }

/** Label deteksi (orang, mobil, motor, ...) sebagai badge berwarna dengan ikon. */
export function LabelBadge({ label, className = '' }: Props) {
  const { color, icon: IconC } = labelStyle(label)
  return (
    <span
      data-label={label ?? ''}
      style={{ color, backgroundColor: withAlpha(color, 0.14), borderColor: withAlpha(color, 0.38) }}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium leading-tight ${className}`}
    >
      <IconC size={13} weight="bold" aria-hidden="true" className="shrink-0" />
      {labelText(label)}
    </span>
  )
}
