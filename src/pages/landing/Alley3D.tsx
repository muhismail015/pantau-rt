import { useRef, type CSSProperties, type ReactNode } from 'react'
import './alley3d.css'
import { useSceneTilt } from './useSceneTilt'

/*
 * Miniatur gang dari div CSS 3D. Koordinat dalam "satuan adegan" di atas bidang tanah:
 * x ke timur, y ke selatan, z ke atas. Satu satuan = var(--u), diskalakan oleh CSS.
 */
const u = (n: number) => `calc(var(--u) * ${n})`

type Face = 'dinding' | 'dinding-teduh' | 'atap' | 'atap-teduh' | 'tiang' | 'kamera' | 'lampu-jalan' | 'kayu' | 'kayu-teduh'

type BoxProps = {
  x: number
  y: number
  w: number
  d: number
  h: number
  z?: number
  /** Tinggi bubungan atap pelana (searah sumbu x). 0 = atap datar. */
  roof?: number
  wall?: [Face, Face]
  top?: Face
  east?: ReactNode
  west?: ReactNode
  south?: ReactNode
}

function face(cls: Face, style: CSSProperties, children?: ReactNode) {
  return (
    <div className={`a3-face a3-${cls}`} style={style}>
      {children}
    </div>
  )
}

function Box({ x, y, w, d, h, z = 0, roof = 0, wall = ['dinding', 'dinding-teduh'], top = 'dinding-teduh', east, west, south }: BoxProps) {
  const H = h + roof
  const lift = z ? `translateZ(${u(z)}) ` : ''
  const gable = roof ? `polygon(0 0, ${(h / H) * 100}% 0, 100% 50%, ${(h / H) * 100}% 100%, 0 100%)` : undefined
  const half = d / 2
  const slope = Math.hypot(half, roof)
  const angle = (Math.atan2(roof, half) * 180) / Math.PI
  const eave = Math.min(8, w * 0.06)

  return (
    <>
      {face(wall[0], { left: u(x), top: u(y + d), width: u(w), height: u(h), transformOrigin: 'top', transform: `${lift}rotateX(90deg)` }, south)}
      {face(wall[1], { left: u(x + w), top: u(y), width: u(H), height: u(d), transformOrigin: 'left', transform: `${lift}rotateY(-90deg)`, clipPath: gable }, east)}
      {face(wall[1], { left: u(x), top: u(y), width: u(H), height: u(d), transformOrigin: 'left', transform: `${lift}rotateY(-90deg)`, clipPath: gable }, west)}
      {roof === 0 && face(top, { left: u(x), top: u(y), width: u(w), height: u(d), transform: `translateZ(${u(z + h)})` })}
      {roof > 0 && (
        <>
          {face('atap-teduh', {
            left: u(x - eave),
            top: u(y),
            width: u(w + eave * 2),
            height: u(slope),
            transformOrigin: 'top',
            transform: `translateZ(${u(z + h)}) rotateX(${angle}deg)`,
          })}
          {face('atap', {
            left: u(x - eave),
            top: u(y + d),
            width: u(w + eave * 2),
            height: u(slope),
            transformOrigin: 'top',
            transform: `translateZ(${u(z + h)}) rotateX(${180 - angle}deg)`,
          })}
        </>
      )}
    </>
  )
}

/** Pintu atau jendela di dinding timur/barat. `from` = jarak dari tanah, `at` = posisi sepanjang dinding. */
function SideOpening({ at, len, from, tall, kind }: { at: number; len: number; from: number; tall: number; kind: 'pintu' | 'jendela' }) {
  return <div className={`a3-${kind}`} style={{ left: u(from), width: u(tall), top: u(at), height: u(len) }} />
}

/** Bukaan di dinding selatan. */
function FrontOpening({ at, len, from, tall, kind }: { at: number; len: number; from: number; tall: number; kind: 'pintu' | 'jendela' }) {
  return <div className={`a3-${kind}`} style={{ left: u(at), width: u(len), top: u(from), height: u(tall) }} />
}

function Dome({ cx, cy, z, r }: { cx: number; cy: number; z: number; r: number }) {
  return (
    <>
      <div
        className="a3-face a3-kubah"
        style={{
          left: u(cx - r),
          top: u(cy),
          width: u(r * 2),
          height: u(r),
          transformOrigin: '50% 0',
          // Menghadap penonton: membalas rotateZ(-38deg) pada bidang tanah.
          transform: `translateZ(${u(z)}) rotateZ(38deg) rotateX(90deg)`,
        }}
      />
      <div
        className="a3-face a3-tiang"
        style={{ left: u(cx - 1.5), top: u(cy), width: u(3), height: u(16), transformOrigin: 'top', transform: `translateZ(${u(z + r - 2)}) rotateX(90deg)` }}
      />
    </>
  )
}

function PosRonda({ x, y }: { x: number; y: number }) {
  const w = 112
  const d = 86
  const post = 6
  const tall = 74
  const kayu: [Face, Face] = ['kayu', 'kayu-teduh']
  return (
    <>
      {/* bale tempat duduk */}
      <Box x={x + 6} y={y + 8} w={w - 12} d={d - 16} h={18} wall={kayu} top="kayu" />
      {[
        [x, y],
        [x + w - post, y],
        [x, y + d - post],
        [x + w - post, y + d - post],
      ].map(([px, py]) => (
        <Box key={`${px}-${py}`} x={px} y={py} w={post} d={post} h={tall} wall={kayu} top="kayu-teduh" />
      ))}
      <Box x={x} y={y} w={w} d={d} h={3} z={tall} roof={30} wall={kayu} />
      {/* kentongan tergantung di tiang depan yang menghadap gang */}
      <Box x={x - 8} y={y + d - 16} w={7} d={7} h={22} z={34} wall={kayu} top="kayu" />
    </>
  )
}

const POLE = { x: 344, y: 300, h: 150 }
const CAM_Z = 126
const BEAM_REACH = 210

export function Alley3D({ paused }: { paused: boolean }) {
  const stageRef = useRef<HTMLDivElement>(null)
  useSceneTilt(stageRef, paused)
  return (
    <div ref={stageRef} className={`a3-stage${paused ? ' is-paused' : ''}`} aria-hidden="true">
      <div className="a3-scene">
        <div className="a3-ground">
          {/* jalan gang dan selokan */}
          <div className="a3-jalan" style={{ left: u(226), top: u(-40), width: u(100), height: u(680) }} />
          <div className="a3-selokan" style={{ left: u(220), top: u(-40), width: u(4), height: u(680) }} />
          <div className="a3-selokan" style={{ left: u(328), top: u(-40), width: u(4), height: u(680) }} />

          {/* deretan rumah sisi barat, pintu menghadap gang */}
          {[30, 190, 350, 510].map((y, i) => (
            <Box
              key={y}
              x={46}
              y={y}
              w={150}
              d={118}
              h={i === 1 ? 82 : 68}
              roof={44}
              east={
                <>
                  <SideOpening kind="pintu" at={46} len={24} from={0} tall={36} />
                  <SideOpening kind="jendela" at={14} len={20} from={30} tall={18} />
                  <SideOpening kind="jendela" at={84} len={20} from={30} tall={18} />
                </>
              }
              south={<FrontOpening kind="jendela" at={58} len={34} from={30} tall={20} />}
            />
          ))}

          {/* musholla di sisi timur, kubah hijau */}
          <Box
            x={360}
            y={60}
            w={170}
            d={190}
            h={84}
            top="dinding-teduh"
            west={
              <>
                <SideOpening kind="pintu" at={70} len={50} from={0} tall={48} />
                <SideOpening kind="jendela" at={22} len={30} from={34} tall={30} />
                <SideOpening kind="jendela" at={138} len={30} from={34} tall={30} />
              </>
            }
            south={
              <>
                <FrontOpening kind="jendela" at={26} len={30} from={34} tall={30} />
                <FrontOpening kind="jendela" at={114} len={30} from={34} tall={30} />
              </>
            }
          />
          <Box x={421} y={131} w={48} d={48} h={14} z={84} top="dinding" />
          <Dome cx={445} cy={155} z={98} r={38} />

          {/* pos ronda: bale kayu terbuka, empat tiang, atap genteng, kentongan */}
          <PosRonda x={384} y={372} />

          {/* rumah sisi timur paling selatan */}
          {[520].map((y) => (
            <Box
              key={y}
              x={372}
              y={y}
              w={150}
              d={118}
              h={68}
              roof={44}
              west={
                <>
                  <SideOpening kind="pintu" at={46} len={24} from={0} tall={36} />
                  <SideOpening kind="jendela" at={84} len={20} from={30} tall={18} />
                </>
              }
              south={<FrontOpening kind="jendela" at={58} len={34} from={30} tall={20} />}
            />
          ))}

          {/* tiang lampu jalan; kamera dipasang di bawah lampu */}
          <div className="a3-genangan-lampu" style={{ left: u(250), top: u(262), width: u(90), height: u(80) }} />
          <Box x={POLE.x - 4} y={POLE.y - 4} w={8} d={8} h={POLE.h} wall={['tiang', 'tiang']} top="tiang" />
          <Box x={POLE.x - 52} y={POLE.y - 2} w={52} d={4} h={4} z={POLE.h - 6} wall={['tiang', 'tiang']} top="tiang" />
          <Box x={POLE.x - 62} y={POLE.y - 7} w={18} d={14} h={6} z={POLE.h - 10} wall={['tiang', 'lampu-jalan']} top="tiang" />

          {/* sorotan di tanah, ikut menyapu bersama kamera */}
          <div className="a3-pivot" style={{ left: u(POLE.x), top: u(POLE.y) }}>
            <div className="a3-sapu">
              <div className="a3-sorot-tanah" style={{ left: u(-BEAM_REACH - 60), top: u(-44), width: u(120), height: u(88) }} />
            </div>
          </div>

          <div className="a3-pivot" style={{ left: u(POLE.x), top: u(POLE.y), transform: `translateZ(${u(CAM_Z)})` }}>
            <div className="a3-sapu">
              <Box x={-36} y={-8} w={32} d={16} h={14} z={-7} wall={['kamera', 'kamera']} top="kamera" west={<div className="a3-lensa" />} />
              <div
                className="a3-face a3-berkas"
                style={{
                  left: u(-Math.hypot(CAM_Z, BEAM_REACH) - 36),
                  top: u(-62),
                  width: u(Math.hypot(CAM_Z, BEAM_REACH)),
                  height: u(124),
                  transformOrigin: '100% 50%',
                  transform: `rotateY(${-(Math.atan2(CAM_Z, BEAM_REACH) * 180) / Math.PI}deg)`,
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
