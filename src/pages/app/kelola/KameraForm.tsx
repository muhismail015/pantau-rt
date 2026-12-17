import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  adminCreateCamera,
  adminDeleteCamera,
  adminTestCamera,
  adminUpdateCamera,
  type AdminCamera,
  type CameraUpdate,
  type TestResult,
} from '../../../lib/api'
import { adminRecordings, type AdminRecordingTopic } from '../../../lib/recordings'
import { ConfirmDialog } from './ConfirmDialog'
import { btnDanger, btnPrimary, btnSecondary, hintClass, inputClass, labelClass } from './ui'

type Props = {
  /** Kosong = tambah kamera baru. */
  camera?: AdminCamera
  onDone: () => void
  onCancel: () => void
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : 'Gagal menyimpan'
}

export function KameraForm({ camera, onDone, onCancel }: Props) {
  const editing = camera !== undefined
  const [name, setName] = useState(camera?.name ?? '')
  const [mainUrl, setMainUrl] = useState('')
  const [subUrl, setSubUrl] = useState('')
  const [clearSub, setClearSub] = useState(false)
  const [transcode, setTranscode] = useState(camera?.transcodeSub ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<TestResult | { error: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const initialTopic = camera?.telegramTopic != null ? String(camera.telegramTopic) : ''
  const [topic, setTopic] = useState(initialTopic)
  const [topics, setTopics] = useState<AdminRecordingTopic[] | 'loading' | 'error'>('loading')
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => headingRef.current?.focus(), [])

  useEffect(() => {
    let alive = true
    adminRecordings().then(
      (r) => alive && setTopics(r.topics),
      () => alive && setTopics('error'),
    )
    return () => {
      alive = false
    }
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (camera) {
        const body: CameraUpdate = { name: name.trim(), transcodeSub: transcode }
        if (mainUrl.trim()) body.mainUrl = mainUrl.trim()
        if (clearSub) body.subUrl = null
        else if (subUrl.trim()) body.subUrl = subUrl.trim()
        if (topic !== initialTopic) body.telegramTopic = topic ? Number(topic) : null
        await adminUpdateCamera(camera.id, body)
      } else {
        await adminCreateCamera({
          name: name.trim(),
          mainUrl: mainUrl.trim(),
          subUrl: subUrl.trim() || undefined,
          transcodeSub: transcode,
          telegramTopic: topic ? Number(topic) : undefined,
        })
      }
      onDone()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  async function runTest() {
    setTesting(true)
    setTest(null)
    try {
      setTest(await adminTestCamera(mainUrl.trim() ? { mainUrl: mainUrl.trim() } : { id: camera?.id }))
    } catch (err) {
      setTest({ error: message(err) })
    } finally {
      setTesting(false)
    }
  }

  const canTest = Boolean(mainUrl.trim()) || editing

  return (
    <section aria-labelledby="kamera-form-judul" className="max-w-xl space-y-4">
      <h2 id="kamera-form-judul" ref={headingRef} tabIndex={-1} className="text-lg font-semibold focus:outline-none">
        {camera ? `Ubah ${camera.name}` : 'Tambah kamera'}
      </h2>
      {!editing && <p className={hintClass}>Kamera baru selalu mulai sebagai privat.</p>}

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="kamera-nama" className={labelClass}>
            Nama
          </label>
          <input id="kamera-nama" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </div>

        <div className="space-y-1">
          <label htmlFor="kamera-main" className={labelClass}>
            URL utama
          </label>
          <input
            id="kamera-main"
            required={!editing}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={camera?.mainUrl ?? 'rtsp://user:password@192.168.1.10:554/...'}
            value={mainUrl}
            onChange={(e) => setMainUrl(e.target.value)}
            className={inputClass}
          />
          {editing && <p className={hintClass}>Kosongkan kalau tidak diganti. Password tidak pernah ditampilkan.</p>}
        </div>

        <div className="space-y-1">
          <label htmlFor="kamera-sub" className={labelClass}>
            URL sub (opsional)
          </label>
          <input
            id="kamera-sub"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            disabled={clearSub}
            placeholder={camera?.subUrl ?? 'Kosong: sub memakai URL utama'}
            value={subUrl}
            onChange={(e) => setSubUrl(e.target.value)}
            className={`${inputClass} disabled:opacity-50`}
          />
          {camera?.subUrl && (
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-teks">
              <input type="checkbox" checked={clearSub} onChange={(e) => setClearSub(e.target.checked)} className="size-4 accent-lampu" />
              Hapus URL sub
            </label>
          )}
        </div>

        <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm text-teks">
          <input type="checkbox" checked={transcode} onChange={(e) => setTranscode(e.target.checked)} className="mt-1 size-4 accent-lampu" />
          <span>
            Buat sub-stream 640x360 di server
            <span className={`block ${hintClass}`}>Untuk kamera yang sub-streamnya besar. Memakai CPU server saat ditonton.</span>
          </span>
        </label>

        <TopicField camera={camera} topics={topics} value={topic} onChange={setTopic} />

        <div className="space-y-2">
          <button type="button" onClick={runTest} disabled={!canTest || testing} className={btnSecondary}>
            {testing ? 'Menguji...' : 'Tes koneksi'}
          </button>
          {test && (
            <div role="status" className="text-sm">
              {'error' in test ? (
                <p className="text-bahaya">{test.error}</p>
              ) : (
                <>
                  <p className={test.reachable && test.playable ? 'text-teks' : 'text-bahaya'}>{test.message}</p>
                  {test.reachable && test.codec && (
                    <p className={hintClass}>
                      {test.codec}
                      {test.width && test.height ? `, ${test.width}x${test.height}` : ''}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className="text-sm text-bahaya">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2 border-t border-garis pt-4">
          <button type="submit" disabled={busy} className={btnPrimary}>
            {busy ? 'Menyimpan...' : 'Simpan'}
          </button>
          <button type="button" onClick={onCancel} className={btnSecondary}>
            Batal
          </button>
          {camera && (
            <button type="button" onClick={() => setConfirmDelete(true)} className={`${btnDanger} sm:ml-auto`}>
              Hapus kamera
            </button>
          )}
        </div>
      </form>

      {camera && confirmDelete && (
        <ConfirmDialog
          title={`Hapus ${camera.name}?`}
          body={<p>Kamera ini juga hilang dari izin semua user.</p>}
          confirmLabel="Hapus kamera"
          tone="danger"
          onConfirm={async () => {
            await adminDeleteCamera(camera.id)
            onDone()
          }}
          onClose={() => setConfirmDelete(false)}
        />
      )}
    </section>
  )
}

type TopicFieldProps = {
  camera?: AdminCamera
  topics: AdminRecordingTopic[] | 'loading' | 'error'
  value: string
  onChange: (v: string) => void
}

function TopicField({ camera, topics, value, onChange }: TopicFieldProps) {
  const list = Array.isArray(topics) ? topics : []
  const unavailable = topics === 'error' || (Array.isArray(topics) && topics.length === 0)
  // Topik tersimpan yang tidak ada di daftar (Telegram terputus) tetap tampil sebagai pilihan.
  const orphan = value && !list.some((t) => String(t.id) === value)
  return (
    <div className="space-y-1">
      <label htmlFor="kamera-topik" className={labelClass}>
        Topik Telegram
      </label>
      <select
        id="kamera-topik"
        value={value}
        disabled={topics === 'loading' || unavailable}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} cursor-pointer disabled:cursor-not-allowed disabled:opacity-60`}
      >
        <option value="">Tidak dihubungkan</option>
        {orphan && <option value={value}>Topik {value}</option>}
        {list.map((t) => {
          const usedByOther = t.cameraId !== null && t.cameraId !== camera?.id
          return (
            <option key={t.id} value={String(t.id)} disabled={usedByOther}>
              {usedByOther ? `${t.title} (dipakai ${t.cameraName})` : t.title}
            </option>
          )
        })}
      </select>
      <p className={hintClass}>
        {unavailable ? 'Sambungkan Telegram dulu untuk memilih topik.' : 'Rekaman dari topik ini tampil di Playback untuk kamera ini.'}
      </p>
    </div>
  )
}
