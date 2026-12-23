const LOGO = {
  light: { src: '/brand/suika-studio-light.webp', height: 46, label: 'text-tanah-redup', ring: 'focus-visible:outline-tanah' },
  dark: { src: '/brand/suika-studio-dark.webp', height: 47, label: 'text-teks-redup', ring: 'focus-visible:outline-lampu' },
} as const

// Tautan sengaja tanpa nofollow/noreferrer: ini tautan balik ke situs Suika Studio.
// tema: kedua logo dimuat, CSS (index.css) menampilkan yang cocok dengan tema dashboard.
export function SuikaCredit({ variant, className = '' }: { variant: keyof typeof LOGO | 'tema'; className?: string }) {
  const logo = LOGO[variant === 'tema' ? 'dark' : variant]
  const imgs =
    variant === 'tema'
      ? [
          { ...LOGO.light, cls: 'hanya-terang' },
          { ...LOGO.dark, cls: 'hanya-gelap' },
        ]
      : [{ ...logo, cls: '' }]
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <p className={`text-xs ${variant === 'tema' ? 'text-teks-redup' : logo.label}`}>Supported by</p>
      <a
        href="https://www.suikastd.dev"
        aria-label="Suika Studio"
        target="_blank"
        rel="noopener"
        className={`inline-block w-fit rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 ${variant === 'tema' ? 'focus-visible:outline-lampu' : logo.ring}`}
      >
        {imgs.map((i) => (
          <img key={i.src} src={i.src} alt="Suika Studio" width={120} height={i.height} loading="lazy" decoding="async" className={i.cls} />
        ))}
      </a>
    </div>
  )
}
