import { labelStyle, withAlpha } from '../../../lib/labels'
import { labelFromKey, labelText } from '../../../lib/recordings'

type Option = { key: string; count: number }

type Props = {
  options: Option[]
  /** Kunci tag terpilih; kosong berarti semua. */
  selected: string[]
  onChange: (next: string[]) => void
}

const chip =
  'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-md border px-3 text-sm active:translate-y-px'
const on = 'border-lampu bg-lampu font-semibold text-malam'
const off = 'border-garis text-teks hover:border-lampu'

const name = (key: string) => {
  const text = labelText(labelFromKey(key))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function LabelFilter({ options, selected, onChange }: Props) {
  const all = selected.length === 0

  function toggle(key: string) {
    onChange(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key])
  }

  return (
    // Satu baris yang bisa digeser di HP, supaya chip tidak mendorong pemutar jauh ke bawah.
    <div role="group" aria-label="Filter tag" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      <button type="button" aria-pressed={all} onClick={() => onChange([])} className={`${chip} ${all ? on : off}`}>
        Semua
      </button>
      {options.map(({ key, count }) => {
        const pressed = selected.includes(key)
        const { color, icon: IconC } = labelStyle(labelFromKey(key))
        // Belum dipilih: tint tipis dan ikon berwarna. Dipilih: diisi penuh warna labelnya.
        const style = pressed
          ? { backgroundColor: color, borderColor: color }
          : { color, backgroundColor: withAlpha(color, 0.1), borderColor: withAlpha(color, 0.38) }
        return (
          <button
            key={key}
            type="button"
            aria-pressed={pressed}
            onClick={() => toggle(key)}
            style={style}
            className={`${chip} ${pressed ? 'font-semibold text-malam' : 'hover:brightness-125'}`}
          >
            <IconC size={16} weight="bold" aria-hidden="true" />
            {name(key)}{' '}
            <span className={`font-osd ${pressed ? 'text-malam/80' : 'opacity-75'}`}>{count}</span>
          </button>
        )
      })}
    </div>
  )
}
