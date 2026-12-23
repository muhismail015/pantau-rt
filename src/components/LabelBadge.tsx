import { labelText } from '../lib/recordings'
import { labelStyle, labelVars } from '../lib/labels'

type Props = { label: string | null; className?: string }

/** Label deteksi (orang, mobil, motor, ...) sebagai badge berwarna dengan ikon. */
export function LabelBadge({ label, className = '' }: Props) {
  const { icon: IconC } = labelStyle(label)
  return (
    <span
      data-label={label ?? ''}
      style={labelVars(label)}
      className={`lbl inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium leading-tight ${className}`}
    >
      <IconC size={13} weight="bold" aria-hidden="true" className="shrink-0" />
      {labelText(label)}
    </span>
  )
}
