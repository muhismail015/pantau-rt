import { useEffect, useState } from 'react'
import { StateMessage } from '../../../components/StateMessage'
import { LoadingSkeleton } from '../../../components/LoadingSkeleton'
import { ApiError } from '../../../lib/api'
import { adminRecordings, type AdminRecordings } from '../../../lib/recordings'
import type { Loadable } from '../../../lib/useApi'
import { btnSecondary, hintClass } from './ui'

const LOGIN_COMMAND = 'docker compose -p pantau exec -it api python -m pantau.telegram login'

const count = (n: number) => n.toLocaleString('id-ID')

function statusText(d: AdminRecordings, timeZone: string): string {
  if (d.state === 'disconnected') return 'Belum disambungkan'
  if (d.state === 'error') return d.message ?? 'Pemindai berhenti karena error'
  if (d.state === 'scanning') {
    const oldest = d.oldest
      ? new Intl.DateTimeFormat('id-ID', { timeZone, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d.oldest))
      : null
    return `Memindai riwayat: ${count(d.count)} pesan tercatat${oldest ? `, sudah sampai ${oldest}` : ''}`
  }
  return `Terbaru: ${count(d.count)} pesan tercatat`
}

/** Status pemindai Telegram dan pemetaan topik grup ke kamera. */
export function RekamanTab({ timeZone = 'Asia/Jakarta' }: { timeZone?: string }) {
  const [nonce, setNonce] = useState(0)
  const [result, setResult] = useState<{ nonce: number; value: Loadable<AdminRecordings> } | null>(null)

  useEffect(() => {
    let alive = true
    adminRecordings().then(
      (data) => alive && setResult({ nonce, value: { state: 'ready', data } }),
      (e) =>
        alive &&
        setResult({ nonce, value: { state: 'error', error: e instanceof ApiError ? e : new ApiError(0, 'Server Pantau tidak terjangkau') } }),
    )
    return () => {
      alive = false
    }
  }, [nonce])

  const value: Loadable<AdminRecordings> = result?.nonce === nonce ? result.value : { state: 'loading' }
  const reload = () => setNonce((n) => n + 1)

  if (value.state === 'loading') return <LoadingSkeleton variant="rows" label="Memuat status rekaman" />
  if (value.state === 'error') {
    return (
      <StateMessage
        kind="error"
        title={value.error.message}
        detail="Status rekaman belum bisa diambil dari server."
        action={{ label: 'Coba lagi', onClick: reload }}
      />
    )
  }

  const d = value.data
  const unmapped = d.topics.filter((t) => t.cameraId === null)

  return (
    <div className="max-w-3xl space-y-5">
      <div className="space-y-1">
        <p className={`text-base font-semibold ${d.state === 'error' ? 'text-bahaya' : 'text-teks'}`}>{statusText(d, timeZone)}</p>
        {d.group && <p className={hintClass}>Grup: {d.group}</p>}
        {d.skippedNonBot > 0 && <p className={hintClass}>Media dari selain bot dilewati: {count(d.skippedNonBot)}</p>}
      </div>

      {d.state === 'disconnected' && (
        <div className="space-y-3">
          {d.message && <p className="text-sm text-bahaya">{d.message}</p>}
          <ol className="list-decimal space-y-3 pl-5 text-sm text-teks">
            <li>Isi TELEGRAM_API_ID dan TELEGRAM_API_HASH di server/.env, lalu buat ulang container api.</li>
            <li>
              Jalankan perintah ini di terminal server, lalu ikuti petunjuknya: nomor telepon, kode dari aplikasi Telegram, dan pilih grup
              rekaman.
              <code className="mt-2 block overflow-x-auto rounded-sm bg-malam px-3 py-2 font-osd text-sm whitespace-nowrap text-teks select-all">
                {LOGIN_COMMAND}
              </code>
            </li>
            <li>Dalam 30 detik halaman ini menampilkan pemindaian riwayat. Tekan Muat ulang untuk melihatnya.</li>
          </ol>
        </div>
      )}

      {d.topics.length > 0 && (
        <div className="space-y-2">
          {unmapped.length > 0 && (
            <p className="text-sm text-teks">{unmapped.length} topik belum dipetakan. Pilih topiknya di form kamera.</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Topik grup Telegram dan kamera yang memakainya</caption>
              <thead className="border-b border-garis text-teks-redup">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-semibold">Topik</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">Kamera</th>
                  <th scope="col" className="py-2 text-right font-semibold">Pesan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-garis">
                {d.topics.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 pr-4 text-teks">{t.title}</td>
                    <td className={`py-2 pr-4 ${t.cameraName ? 'text-teks' : 'text-teks-redup'}`}>{t.cameraName ?? 'Belum dipetakan'}</td>
                    <td className="py-2 text-right font-osd text-teks">{count(t.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <button type="button" onClick={reload} className={btnSecondary}>
        Muat ulang
      </button>
    </div>
  )
}
