import { MapPinPlus, X } from '@phosphor-icons/react'
import type { LeafletEvent, Map as LeafletMap, Marker as LeafletMarker } from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { StateMessage } from '../../components/StateMessage'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { ApiError, setCameraLocation, type Camera } from '../../lib/api'
import type { Bounds, LatLng } from '../../lib/geo'
import { cameraIcon, draftIcon } from './cameraIcon'
import { useAppData } from './context'
import { emptyCameras } from './copy'
import { btnPrimary, btnSecondary } from './kelola/ui'
import { CariLokasi } from './peta/CariLokasi'
import { KameraPopup } from './peta/KameraPopup'
import { compassName, hasPos, pinState } from './peta/pin'

type Feedback = { kind: 'ok' | 'error'; text: string } | null

const round6 = (n: number) => Math.round(n * 1e6) / 1e6

function ClickToPlace({ onPick }: { onPick: (pos: LatLng) => void }) {
  useMapEvents({ click: (e) => onPick({ lat: e.latlng.lat, lng: e.latlng.lng }) })
  return null
}

type FlyTarget = { pos: LatLng; seq: number } | null

/** Menyimpan instance peta untuk dibaca luar MapContainer, dan terbang ke lokasi hasil cari. */
function MapBridge({ mapRef, target }: { mapRef: RefObject<LeafletMap | null>; target: FlyTarget }) {
  const map = useMap()
  useEffect(() => {
    mapRef.current = map
  }, [map, mapRef])
  useEffect(() => {
    if (target) map.flyTo([target.pos.lat, target.pos.lng], 18)
  }, [map, target])
  return null
}

export default function Peta() {
  const { config, cameras } = useAppData()
  const canEdit = config.viewer?.role === 'admin'
  const [editing, setEditing] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [draft, setDraft] = useState<LatLng | null>(null)
  // Arah yang sedang digeser untuk kamera terpilih; tampil langsung di peta sebelum disimpan.
  const [headingDraft, setHeadingDraft] = useState(0)
  const [flyTarget, setFlyTarget] = useState<FlyTarget>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const mapBoxRef = useRef<HTMLDivElement>(null)
  const draftCardRef = useRef<HTMLDivElement>(null)

  // Setelah memilih dari pencarian, daftar hasil (dan fokusnya) hilang; pindahkan fokus ke kartu titik.
  useEffect(() => {
    if (flyTarget) draftCardRef.current?.focus({ preventScroll: true })
  }, [flyTarget])

  if (cameras.state === 'loading') return <LoadingSkeleton variant="map" label="Memuat daftar kamera" />
  if (cameras.state === 'error') {
    return (
      <StateMessage
        kind="error"
        title={cameras.error.message}
        detail="Daftar kamera belum bisa diambil dari server."
        action={{ label: 'Coba lagi', onClick: cameras.reload }}
      />
    )
  }

  const list = cameras.data
  const placed = list.filter(hasPos)
  const unplaced = list.filter((c) => !hasPos(c))
  const selected = list.find((c) => c.id === selectedId)
  const { replace } = cameras

  async function save(c: Camera, pos: LatLng | null, heading?: number | null): Promise<boolean> {
    setSaving(true)
    setFeedback(null)
    try {
      const rounded = pos && { lat: round6(pos.lat), lng: round6(pos.lng) }
      const updated = await (heading === undefined ? setCameraLocation(c.id, rounded) : setCameraLocation(c.id, rounded, heading))
      replace(updated)
      const text =
        heading !== undefined
          ? heading === null
            ? `Arah ${c.name} dihapus.`
            : `Arah ${c.name} disimpan.`
          : pos
            ? `Titik ${c.name} disimpan.`
            : `Titik ${c.name} dihapus.`
      setFeedback({ kind: 'ok', text })
      return true
    } catch (e) {
      const reason = e instanceof ApiError ? e.message : 'Titik belum tersimpan.'
      setFeedback({ kind: 'error', text: `Gagal menyimpan titik ${c.name}: ${reason}` })
      return false
    } finally {
      setSaving(false)
    }
  }

  function toggleEditing() {
    setEditing((v) => !v)
    setSelectedId(null)
    setFeedback(null)
    setDraft(null)
  }

  function pickFromSearch(pos: LatLng) {
    setDraft(pos)
    setFlyTarget((t) => ({ pos, seq: (t?.seq ?? 0) + 1 }))
    // Di HP panel ada di atas peta; tanpa ini peta yang bergerak tidak terlihat. Di layar lebar tidak bergulir.
    mapBoxRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
  }

  function mapBounds(): Bounds | undefined {
    const b = mapRef.current?.getBounds()
    return b && { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }
  }

  function selectCamera(c: Camera) {
    setSelectedId(c.id)
    setHeadingDraft(c.heading ?? 0)
  }

  async function saveDraft() {
    if (selected && draft && (await save(selected, draft))) setDraft(null)
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold tracking-tight md:text-2xl">Peta</h1>
        {canEdit && list.length > 0 && (
          <button
            type="button"
            aria-pressed={editing}
            onClick={toggleEditing}
            className={`inline-flex min-h-11 items-center gap-2 rounded-md border px-4 text-sm font-semibold ${
              editing ? 'border-lampu text-lampu' : 'border-garis text-teks hover:border-lampu'
            }`}
          >
            {editing ? <X size={18} aria-hidden="true" /> : <MapPinPlus size={18} aria-hidden="true" />}
            {editing ? 'Selesai atur titik' : 'Atur titik'}
          </button>
        )}
      </div>

      {list.length === 0 && (
        <StateMessage
          kind="empty"
          {...emptyCameras(config.viewer, 'map')}
        />
      )}


      {list.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-[1fr_17rem]">
          <div ref={mapBoxRef} className="relative isolate h-[60vh] min-h-72 scroll-mb-24 overflow-hidden rounded-md border border-garis md:h-[calc(100dvh-12rem)]">
            {feedback && (
              <p
                role={feedback.kind === 'error' ? 'alert' : 'status'}
                className={`absolute inset-x-3 top-3 z-[1000] rounded-md border bg-malam/95 px-3 py-2 text-sm shadow md:left-16 ${
                  feedback.kind === 'error' ? 'border-bahaya/60 text-bahaya' : 'border-garis text-teks'
                }`}
              >
                {feedback.text}
              </p>
            )}
            <MapContainer
              {...(placed.length > 0
                ? { bounds: placed.map((c) => [c.lat, c.lng] as [number, number]), boundsOptions: { padding: [48, 48], maxZoom: 18 } }
                : { center: [config.map.lat, config.map.lng] as [number, number], zoom: config.map.zoom })}
              className={`h-full w-full ${editing ? 'cursor-crosshair' : ''}`}
              scrollWheelZoom
            >
              <TileLayer
                url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                maxZoom={19}
              />
              <MapBridge mapRef={mapRef} target={flyTarget} />
              {editing && !saving && <ClickToPlace onPick={setDraft} />}
              {editing && draft && (
                <Marker
                  position={[draft.lat, draft.lng]}
                  icon={draftIcon()}
                  title="Titik sementara"
                  alt="Titik sementara"
                  draggable
                  zIndexOffset={1000}
                  eventHandlers={{
                    dragend: (e: LeafletEvent) => {
                      const p = (e.target as LeafletMarker).getLatLng()
                      setDraft({ lat: p.lat, lng: p.lng })
                    },
                  }}
                />
              )}
              {placed.map((c) => (
                <Marker
                  key={c.id}
                  position={[c.lat, c.lng]}
                  icon={
                    editing && c.id === selectedId
                      ? cameraIcon(pinState(c), true, headingDraft)
                      : cameraIcon(pinState(c), false, c.heading ?? null)
                  }
                  title={c.name}
                  alt={c.name}
                  draggable={editing}
                  eventHandlers={{
                    dragend: (e: LeafletEvent) => {
                      const p = (e.target as LeafletMarker).getLatLng()
                      void save(c, { lat: p.lat, lng: p.lng })
                    },
                  }}
                >
                  <KameraPopup
                    camera={c}
                    entry={config.entry}
                    extra={
                      editing && (
                        <button type="button" onClick={() => void save(c, null)} className="inline-flex min-h-11 items-center text-sm text-bahaya">
                          Hapus titik
                        </button>
                      )
                    }
                  />
                </Marker>
              ))}
            </MapContainer>
          </div>

          <aside className={`space-y-4 ${editing ? "order-first lg:order-none" : ""}`}>
            {editing && (
              <fieldset className="space-y-2 rounded-md border border-garis p-3">
                <legend className="px-1 text-sm font-semibold">Pilih kamera</legend>
                <p className="text-xs text-teks-redup">
                  Lalu cari lokasinya atau klik peta. Titik yang sudah tersimpan bisa diseret; hapus lewat popup titiknya.
                </p>
                {list.map((c) => (
                  <label key={c.id} className="flex min-h-11 items-center gap-3 rounded-md px-2 hover:bg-permukaan">
                    <input
                      type="radio"
                      name="kamera-titik"
                      checked={selectedId === c.id}
                      onChange={() => selectCamera(c)}
                      className="size-4 accent-lampu"
                    />
                    <span className="text-sm">
                      {c.name}
                      {!hasPos(c) && <span className="text-teks-redup"> (belum ada titik)</span>}
                    </span>
                  </label>
                ))}
                {saving && <p className="text-xs text-teks-redup">Menyimpan titik...</p>}
              </fieldset>
            )}

            {editing && selected && hasPos(selected) && (
              <div className="space-y-2 rounded-md border border-garis p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="arah-kamera" className="text-sm font-semibold">
                    Arah kamera
                  </label>
                  <output htmlFor="arah-kamera" className="font-mono text-xs text-teks-redup">
                    {headingDraft}° · {compassName(headingDraft)}
                  </output>
                </div>
                <input
                  id="arah-kamera"
                  type="range"
                  min={0}
                  max={355}
                  step={5}
                  value={headingDraft}
                  onChange={(e) => setHeadingDraft(Number(e.target.value))}
                  className="h-11 w-full accent-lampu"
                />
                <p className="text-xs text-teks-redup">Geser sampai kerucut di peta menutupi area yang terekam kamera.</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void save(selected, { lat: selected.lat, lng: selected.lng }, headingDraft)}
                    disabled={saving}
                    className={btnPrimary}
                  >
                    Simpan arah
                  </button>
                  {selected.heading != null && (
                    <button
                      type="button"
                      onClick={() => void save(selected, { lat: selected.lat, lng: selected.lng }, null)}
                      disabled={saving}
                      className={btnSecondary}
                    >
                      Hapus arah
                    </button>
                  )}
                </div>
              </div>
            )}

            {editing && <CariLokasi getBounds={mapBounds} onPick={pickFromSearch} />}

            {editing && draft && (
              <div
                ref={draftCardRef}
                role="region"
                aria-labelledby="titik-sementara"
                tabIndex={-1}
                className="space-y-2 rounded-md border border-lampu/60 p-3 focus:outline-2 focus:outline-lampu"
              >
                <p id="titik-sementara" className="text-sm text-teks">
                  Titik sementara{selected ? ` untuk ${selected.name}` : ''}:{' '}
                  <span className="font-mono text-xs">
                    {draft.lat.toFixed(6)}, {draft.lng.toFixed(6)}
                  </span>
                </p>
                <p className="text-xs text-teks-redup">Seret jarumnya di peta kalau belum pas.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void saveDraft()} disabled={!selected || saving} className={btnPrimary}>
                    {selected ? `Simpan titik untuk ${selected.name}` : 'Pilih kamera dulu'}
                  </button>
                  <button type="button" onClick={() => setDraft(null)} disabled={saving} className={btnSecondary}>
                    Batal
                  </button>
                </div>
              </div>
            )}

            {unplaced.length > 0 && !editing && (
              <div className="space-y-2">
                <h2 id="belum-ada-titik" className="text-sm font-semibold">
                  Belum ada titik
                </h2>
                <ul aria-labelledby="belum-ada-titik" className="space-y-1 text-sm text-teks-redup">
                  {unplaced.map((c) => (
                    <li key={c.id}>{c.name}</li>
                  ))}
                </ul>
                {!canEdit && (
                  <p className="text-xs text-teks-redup">Letak kamera ini belum ditandai oleh pengelola.</p>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </section>
  )
}
