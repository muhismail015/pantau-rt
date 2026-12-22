#!/usr/bin/env node
// Backend palsu untuk melihat tampilan di lokal tanpa Docker, kamera, Firebase, atau Telegram.
// Mendengarkan di 127.0.0.1:8088, alamat yang sama dengan stack lokal, jadi `bun run dev` langsung memakainya.
//   bun run mock            -> masuk sebagai admin (semua menu)
//   bun run mock user       -> anggota keluarga
//   bun run mock public     -> pengunjung tanpa akun
// Hanya untuk pengembangan: tidak ikut ke image Docker dan tidak menyentuh server prod.
import http from 'node:http'

const PORT = Number(process.env.MOCK_PORT) || 8088
const TZ_OFFSET_H = 7 // Asia/Jakarta
const role = process.argv[2] ?? 'admin'
if (!['admin', 'user', 'public'].includes(role)) {
  console.error('Peran tidak dikenal. Pakai: admin, user, atau public')
  process.exit(2)
}
const viewer = role === 'public' ? null : { username: role === 'admin' ? 'admin-uji' : 'keluarga-uji', role }

const IMG = '/og.png' // dari folder public/ Vite
const SNAP_AT = new Date().toISOString()

let cameras = [
  { id: 'musholla-depan', name: 'Musholla depan', lat: -6.44734, lng: 106.72241, heading: 135, isPublic: true, topic: 11 },
  { id: 'musholla-dalam', name: 'Musholla dalam', lat: -6.4475, lng: 106.72205, heading: 270, isPublic: true, topic: 12 },
  { id: 'rumah-depan', name: 'Rumah depan', lat: -6.44712, lng: 106.72275, heading: null, isPublic: false, topic: 13 },
]
let users = [
  { uid: 'u1', username: 'admin-uji', role: 'admin', allowedCameraIds: [], disabled: false },
  { uid: 'u2', username: 'keluarga-uji', role: 'user', allowedCameraIds: ['rumah-depan'], disabled: false },
]

const visible = () => cameras.filter((c) => viewer || c.isPublic)

const publicCamera = (c) => ({
  id: c.id, name: c.name, lat: c.lat, lng: c.lng, heading: c.heading, online: true,
  snapshotAt: SNAP_AT, snapshot: IMG,
  hls: `/stream/${c.id}/sub/index.m3u8`, whep: `/webrtc/${c.id}/sub/whep`, hlsMain: null, whepMain: null,
  isPublic: c.isPublic,
})

const adminCamera = (c) => ({
  id: c.id, name: c.name, mainUrl: 'rtsp://user:***@192.0.2.10:554/main', subUrl: null,
  isPublic: c.isPublic, lockedPrivate: !c.isPublic, transcodeSub: false,
  lat: c.lat, lng: c.lng, online: true, telegramTopic: c.topic,
})

const LABELS = ['person', 'person', 'car', 'motorcycle', 'person', 'bicycle', 'cat', 'dog', 'bird', null]

/** Kejadian palsu yang stabil per kamera+tanggal: jumlah dan jamnya sama tiap kali dimuat. */
function eventsFor(cameraId, date) {
  let seed = [...`${cameraId}${date}`].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7)
  const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32)
  const count = 20 + Math.floor(rand() * 60)
  const dayStart = Date.parse(`${date}T00:00:00Z`) - TZ_OFFSET_H * 3600_000
  const now = Date.now()
  const out = []
  for (let i = 0; i < count; i++) {
    const at = dayStart + Math.floor(rand() * 86_400_000)
    if (at > now) continue
    const label = LABELS[Math.floor(rand() * LABELS.length)]
    out.push({ at: new Date(at).toISOString(), label, photo: IMG, thumb: IMG, video: null, duration: null })
  }
  return out.sort((a, b) => b.at.localeCompare(a.at))
}

function todayLocal() {
  return new Date(Date.now() + TZ_OFFSET_H * 3600_000).toISOString().slice(0, 10)
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

async function readJson(req) {
  let raw = ''
  for await (const chunk of req) raw += chunk
  try {
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const p = url.pathname
  const m = req.method

  if (p === '/api/config') {
    return send(res, 200, {
      entry: 'public', map: { lat: -6.4473, lng: 106.7224, zoom: 17 },
      firebase: null, turnstileSiteKey: null, viewer, timezone: 'Asia/Jakarta',
    })
  }
  if (p === '/api/cameras' && m === 'GET') return send(res, 200, visible().map(publicCamera))
  if (p === '/api/cameras/stats') {
    // Satu kamera dibuat offline supaya kartu Offline/error tidak selalu nol.
    const pub = cameras.filter((c) => c.isPublic).length
    return send(res, 200, { total: cameras.length, public: pub, online: cameras.length - 1, offline: 1, unknown: 0 })
  }

  const loc = p.match(/^\/api\/cameras\/([^/]+)\/location$/)
  if (loc && viewer?.role === 'admin') {
    const body = await readJson(req)
    const c = cameras.find((x) => x.id === loc[1])
    if (!c) return send(res, 404, { detail: 'Kamera tidak ditemukan' })
    Object.assign(c, { lat: body.lat ?? null, lng: body.lng ?? null })
    if (body.lat == null) c.heading = null
    else if ('heading' in body) c.heading = body.heading
    return send(res, 200, publicCamera(c))
  }

  if (p === '/api/recordings/summary') {
    const date = todayLocal()
    const latest = visible().flatMap((c) => eventsFor(c.id, date).slice(0, 3).map((e) => ({
      cameraId: c.id, cameraName: c.name, at: e.at, label: e.label, thumb: e.thumb, date,
    }))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6)
    const days = Array.from({ length: 7 }, (_, i) =>
      new Date(Date.parse(`${date}T00:00:00Z`) - (6 - i) * 86_400_000).toISOString().slice(0, 10))
    const perCamera = visible().map((c) => {
      const daily = days.map((d) => eventsFor(c.id, d).length)
      return { id: c.id, name: c.name, today: daily[6], week: daily.reduce((a, b) => a + b, 0), daily }
    })
    const today = perCamera.reduce((a, c) => a + c.today, 0)
    const week = perCamera.reduce((a, c) => a + c.week, 0)
    return send(res, 200, { connected: true, today, week, latest, days, cameras: perCamera })
  }
  if (p === '/api/recordings/days') {
    const month = url.searchParams.get('month') ?? todayLocal().slice(0, 7)
    const today = todayLocal()
    const days = Array.from({ length: 31 }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
      .filter((d) => !Number.isNaN(Date.parse(d)) && d <= today && d.slice(0, 7) === month)
    return send(res, 200, { camera: url.searchParams.get('camera'), month, days })
  }
  if (p === '/api/recordings') {
    const camera = url.searchParams.get('camera') ?? ''
    const date = url.searchParams.get('date') ?? todayLocal()
    return send(res, 200, {
      camera, date, mapped: true, scan: { state: 'ready', backfillDone: true }, events: eventsFor(camera, date),
    })
  }

  if (p.startsWith('/api/admin/')) {
    if (viewer?.role !== 'admin') return send(res, 403, { detail: 'Hanya admin' })
    if (p === '/api/admin/recordings') {
      return send(res, 200, {
        state: 'ready', message: null, group: 'Grup CCTV (uji)', count: 1234, oldest: '2026-09-01T00:00:00Z',
        backfillDone: true, skippedNonBot: 0,
        topics: cameras.map((c) => ({ id: c.topic, title: c.name, cameraId: c.id, cameraName: c.name, count: 400 })),
      })
    }
    if (p === '/api/admin/cameras' && m === 'GET') return send(res, 200, cameras.map(adminCamera))
    if (p === '/api/admin/cameras' && m === 'POST') {
      const body = await readJson(req)
      const id = String(body.name ?? 'kamera').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kamera'
      const c = { id, name: body.name ?? id, lat: null, lng: null, heading: null, isPublic: false, topic: body.telegramTopic ?? null }
      cameras = [...cameras, c]
      return send(res, 200, adminCamera(c))
    }
    if (p === '/api/admin/cameras/test') {
      return send(res, 200, { reachable: true, codec: 'h264', width: 1920, height: 1080, playable: true, message: 'Kamera terjangkau (uji)' })
    }
    const camId = p.match(/^\/api\/admin\/cameras\/([^/]+)$/)?.[1]
    if (camId) {
      const c = cameras.find((x) => x.id === decodeURIComponent(camId))
      if (!c) return send(res, 404, { detail: 'Kamera tidak ditemukan' })
      if (m === 'DELETE') {
        cameras = cameras.filter((x) => x !== c)
        return send(res, 204)
      }
      const body = await readJson(req)
      if (body.name) c.name = body.name
      if ('isPublic' in body) c.isPublic = body.isPublic
      if ('telegramTopic' in body) c.topic = body.telegramTopic
      return send(res, 200, adminCamera(c))
    }
    if (p === '/api/admin/users' && m === 'GET') return send(res, 200, users)
    if (p === '/api/admin/users' && m === 'POST') {
      const body = await readJson(req)
      const u = { uid: `u${Date.now()}`, username: body.username, role: body.role ?? 'user', allowedCameraIds: body.allowedCameraIds ?? [], disabled: false }
      users = [...users, u]
      return send(res, 200, u)
    }
    const uid = p.match(/^\/api\/admin\/users\/([^/]+)$/)?.[1]
    if (uid) {
      const u = users.find((x) => x.uid === decodeURIComponent(uid))
      if (!u) return send(res, 404, { detail: 'User tidak ditemukan' })
      if (m === 'DELETE') {
        users = users.filter((x) => x !== u)
        return send(res, 204)
      }
      const { password: _ignored, ...body } = await readJson(req)
      Object.assign(u, body)
      return send(res, 200, u)
    }
  }

  // Video live tidak tersedia di mode uji: pemutar akan menampilkan pesan gagal tersambung.
  if (p.startsWith('/stream/') || p.startsWith('/webrtc/')) return send(res, 503, { detail: 'Live tidak tersedia di mode uji' })
  return send(res, 404, { detail: 'Tidak ada di mode uji' })
})

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} sudah dipakai, kemungkinan stack Docker lokal sedang jalan. Matikan dulu atau pakai stack itu saja.`)
    process.exit(1)
  }
  throw e
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Backend uji jalan di http://127.0.0.1:${PORT} sebagai ${viewer ? `${viewer.username} (${viewer.role})` : 'publik'}.`)
  console.log('Jalankan `bun run dev` di terminal lain, lalu buka http://localhost:5173. Ctrl+C untuk berhenti.')
})
