type Props = {
  /** light: di latar terang. dark: di latar gelap. tema: ikut tema dashboard lewat variabel CSS (index.css). */
  variant: 'light' | 'dark' | 'tema'
  withWordmark?: boolean
  className?: string
}

/** Sama dengan public/logo.svg dan public/favicon.svg (disetujui pemilik 2026-12-17). */
export function Logo({ variant, withWordmark = false, className }: Props) {
  const pick = (light: string, dark: string, cssVar: string) =>
    variant === 'tema' ? `var(${cssVar})` : variant === 'light' ? light : dark
  const body = pick('#2F4A3A', '#F4EFE6', '--logo-badan')
  const pupil = pick('#2F4A3A', '#121820', '--logo-pupil')
  const word = pick('#2F4A3A', '#E8E4DA', '--logo-teks')
  const rt = pick('#B4532A', '#F2A93B', '--logo-rt')
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={withWordmark ? '0 0 248 64' : '0 0 64 64'}
      role="img"
      aria-label="Pantau RT"
      className={className}
    >
      <path d="M5 30 L32 9 L59 30 L52 30 L32 15.5 L12 30 Z" fill="#B4532A" />
      <rect x="13" y="27" width="38" height="24" rx="6" fill={body} />
      <circle cx="32" cy="39" r="8.5" fill="#F2A93B" />
      <circle cx="32" cy="39" r="3.6" fill={pupil} />
      <circle cx="34.6" cy="36.4" r="1.3" fill="#F4EFE6" />
      {withWordmark && (
        <text
          x="72"
          y="47"
          fontFamily="'Plus Jakarta Sans Variable', system-ui, sans-serif"
          fontSize="36"
          fontWeight="800"
          letterSpacing="-0.5"
          fill={word}
        >
          Pantau <tspan fill={rt}>RT</tspan>
        </text>
      )}
    </svg>
  )
}
