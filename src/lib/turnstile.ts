export type TurnstileOptions = {
  sitekey: string
  callback: (token: string) => void
  'expired-callback': () => void
  'error-callback': () => void
  theme?: 'light' | 'dark' | 'auto'
  language?: string
  size?: 'normal' | 'flexible' | 'compact'
}

export type TurnstileApi = {
  render: (el: HTMLElement, options: TurnstileOptions) => string
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

let loading: Promise<TurnstileApi> | null = null

/** Skrip Cloudflare Turnstile baru diunduh saat form login dibuka, sekali per halaman. */
export function loadTurnstile(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SRC
    script.async = true
    script.addEventListener('load', () => {
      const api = (window as { turnstile?: TurnstileApi }).turnstile
      if (api) resolve(api)
      else fail()
    })
    script.addEventListener('error', fail)
    document.head.appendChild(script)

    function fail() {
      script.remove()
      loading = null
      reject(new Error('Turnstile gagal dimuat'))
    }
  })
  return loading
}
