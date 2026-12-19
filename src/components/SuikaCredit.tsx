const LOGO = {
  light: { src: '/brand/suika-studio-light.webp', height: 46, label: 'text-tanah-redup', ring: 'focus-visible:outline-tanah' },
  dark: { src: '/brand/suika-studio-dark.webp', height: 47, label: 'text-teks-redup', ring: 'focus-visible:outline-lampu' },
} as const

// Tautan sengaja tanpa nofollow/noreferrer: ini tautan balik ke situs Suika Studio.
export function SuikaCredit({ variant, className = '' }: { variant: keyof typeof LOGO; className?: string }) {
  const logo = LOGO[variant]
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <p className={`text-xs ${logo.label}`}>Supported by</p>
      <a
        href="https://www.suikastd.dev"
        target="_blank"
        rel="noopener"
        className={`inline-block w-fit rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 ${logo.ring}`}
      >
        <img src={logo.src} alt="Suika Studio" width={120} height={logo.height} loading="lazy" decoding="async" />
      </a>
    </div>
  )
}
