import { describe, expect, it } from 'vitest'
import indexRaw from '../../index.html?raw'
import headersRaw from '../../server/web/security-headers.conf?raw'
import nginxRaw from '../../server/web/nginx.conf?raw'
import spaRaw from '../../server/web/spa.conf?raw'

// Server membangun dari checkout Linux (LF); samakan supaya hash tidak bergantung pada akhir baris Windows.
const lf = (s: string) => s.replace(/\r\n/g, '\n')
const headers = lf(headersRaw)
const nginx = lf(nginxRaw)
const spa = lf(spaRaw)

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
}

describe('header keamanan nginx', () => {
  it('CSP memuat hash setiap skrip inline di index.html', async () => {
    const scripts = [...lf(indexRaw).matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    expect(scripts.length).toBeGreaterThan(0)
    for (const s of scripts) {
      const hash = await sha256(s)
      expect(headers, 'skrip inline di index.html berubah: perbarui hash di security-headers.conf').toContain(`'sha256-${hash}'`)
    }
  })

  it('CSP mengizinkan layanan yang dipakai aplikasi dan menolak dipasang di iframe', () => {
    for (const needed of [
      "frame-ancestors 'none'",
      'https://challenges.cloudflare.com',
      'https://identitytoolkit.googleapis.com',
      'https://securetoken.googleapis.com',
      'https://tile.openstreetmap.org',
      'https://nominatim.openstreetmap.org',
      'worker-src blob:',
    ]) {
      expect(headers).toContain(needed)
    }
    expect(headers).toContain('X-Content-Type-Options "nosniff"')
  })

  it('setiap lokasi yang punya add_header sendiri juga memasang header keamanan', () => {
    // add_header di sebuah location membuang header warisan dari server, jadi harus disertakan ulang.
    for (const conf of [nginx, spa]) {
      for (const block of conf.split(/\n(?=\s*location )/)) {
        if (/add_header/.test(block)) expect(block).toContain('include /etc/nginx/snippets/security-headers.conf;')
      }
    }
    expect(nginx.match(/include \/etc\/nginx\/snippets\/security-headers\.conf;/g)?.length).toBeGreaterThanOrEqual(2)
  })

  it('log akses tidak mencatat query string (token Safari ada di ?token=)', () => {
    expect(nginx).toMatch(/log_format pantau [^;]*\$uri/)
    expect(nginx).not.toMatch(/log_format pantau [^;]*\$(request|args|request_uri|query_string|http_referer)\b/)
    expect(nginx.match(/access_log \/var\/log\/nginx\/access\.log pantau;/g)?.length).toBe(2)
  })

  it('error log lokasi /stream/ tidak mencatat baris request (berisi ?token=) saat upstream gagal', () => {
    const streamBlocks = nginx.split(/\n(?=\s*location )/).filter((b) => /location \/stream\/ \{/.test(b))
    expect(streamBlocks).toHaveLength(2)
    for (const b of streamBlocks) expect(b).toContain('error_log /var/log/nginx/error.log crit;')
  })

  it('pintu publik menolak kualitas utama, dengan atau tanpa garis miring di akhir', () => {
    const m = nginx.match(/location ~ (\S+) \{\s*return 403;/)
    expect(m).not.toBeNull()
    const re = new RegExp(m![1])
    for (const blocked of ['/stream/rumah-depan/main', '/stream/rumah-depan/main/', '/stream/rumah-depan/main/index.m3u8']) {
      expect(re.test(blocked), blocked).toBe(true)
    }
    for (const allowed of ['/stream/rumah-depan/sub/index.m3u8', '/stream/maint-depan/sub/', '/stream/rumah-depan/mainan']) {
      expect(re.test(allowed), allowed).toBe(false)
    }
  })
})
