import { ImageBroken } from '@phosphor-icons/react'
import { lazy, Suspense } from 'react'
import { Link } from 'react-router'
import { OsdLabel } from '../../components/OsdLabel'
import { StateMessage } from '../../components/StateMessage'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { snapshotUrl, type Camera } from '../../lib/api'
import { useAppData } from './context'
import { cameraNoun, emptyCameras } from './copy'
import { hasPos, statusText } from './peta/pin'
import { RekamanRingkas } from './ringkasan/RekamanRingkas'
import { StatKamera } from './ringkasan/StatKamera'

const PetaKamera = lazy(() => import('./peta/PetaKamera'))

function CameraCard({ camera, priority = false }: { camera: Camera; priority?: boolean }) {
  const snap = snapshotUrl(camera)
  return (
    <li className="overflow-hidden rounded-md border border-garis bg-permukaan">
      <div className="relative aspect-video bg-black">
        {snap ? (
          <img
            src={snap}
            alt={`Gambar terakhir ${camera.name}`}
            width={640}
            height={360}
            // Kartu pertama biasanya elemen terbesar di layar HP: muat segera, sisanya menunggu digulir.
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : 'auto'}
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-teks-redup">
            <ImageBroken size={28} aria-hidden="true" />
            <span className="text-sm">Belum ada gambar</span>
          </div>
        )}
        <div className="absolute right-2 top-2 max-w-[calc(100%-1rem)]">
          <OsdLabel name={camera.name} time={camera.snapshotAt ? new Date(camera.snapshotAt) : undefined} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <p className="flex items-center gap-2 text-sm">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${camera.online === true ? 'bg-lampu' : camera.online === false ? 'bg-bahaya' : 'bg-teks-redup'}`}
          />
          <span className={camera.online === true ? 'text-teks' : 'text-teks-redup'}>{statusText(camera)}</span>
        </p>
        <Link
          to={`/app/live?kamera=${encodeURIComponent(camera.id)}`}
          aria-label={`Tonton live ${camera.name}`}
          className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold text-lampu hover:underline"
        >
          Tonton live
        </Link>
      </div>
    </li>
  )
}

function CameraList({ cameras, labelledBy }: { cameras: Camera[]; labelledBy?: string }) {
  return (
    <ul aria-labelledby={labelledBy} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {cameras.map((c, i) => (
        <CameraCard key={c.id} camera={c} priority={i === 0} />
      ))}
    </ul>
  )
}

export default function Ringkasan() {
  const { config, cameras } = useAppData()
  const isPublic = config.viewer === null
  const unplaced = cameras.state === 'ready' ? cameras.data.filter((c) => !hasPos(c)).length : 0

  return (
    <section className="space-y-5">
      <h1 className="text-xl font-bold tracking-tight md:text-2xl">Ringkasan</h1>

      {cameras.state === 'loading' && <LoadingSkeleton variant="cards" label="Memuat daftar kamera" />}

      {cameras.state === 'error' && (
        <StateMessage
          kind="error"
          title={cameras.error.message}
          detail="Daftar kamera belum bisa diambil dari server."
          action={{ label: 'Coba lagi', onClick: cameras.reload }}
        />
      )}

      {cameras.state === 'ready' && cameras.data.length === 0 && (
        <StateMessage
          kind="empty"
          {...emptyCameras(config.viewer)}
        />
      )}

      {cameras.state === 'ready' && cameras.data.length > 0 && (
        <>
          <StatKamera
            fallback={
              <p className="text-base text-teks-redup">
                {cameras.data.filter((c) => c.online === true).length} dari {cameras.data.length} {cameraNoun(config.viewer)} menyala
              </p>
            }
          />
          {isPublic ? (
            <>
              <section aria-labelledby="peta-kamera" className="space-y-2">
                <h2 id="peta-kamera" className="text-base font-semibold">
                  Peta kamera
                </h2>
                <div className="isolate h-[45dvh] min-h-64 overflow-hidden rounded-md border border-garis md:h-[52dvh]">
                  <Suspense fallback={<LoadingSkeleton variant="map" label="Memuat peta" />}>
                    <PetaKamera cameras={cameras.data} fallback={config.map} entry={config.entry} />
                  </Suspense>
                </div>
                {unplaced > 0 && <p className="text-sm text-teks-redup">{unplaced} kamera belum ditandai di peta.</p>}
              </section>
              <section aria-labelledby="daftar-kamera" className="space-y-3">
                <h2 id="daftar-kamera" className="text-base font-semibold">
                  Daftar kamera
                </h2>
                <CameraList cameras={cameras.data} labelledBy="daftar-kamera" />
              </section>
              <RekamanRingkas timeZone={config.timezone} />
            </>
          ) : (
            <>
              <RekamanRingkas timeZone={config.timezone} />
              <CameraList cameras={cameras.data} />
            </>
          )}
        </>
      )}
    </section>
  )
}
