# agent.md: Panduan kerja di repo Pantau

Untuk agen AI dan pengembang yang mengerjakan repo ini. Isi produknya ada di `design.md`. File ini menjelaskan cara bekerja.

## Urutan baca sebelum mengerjakan apa pun

1. `design.md`: apa yang dibangun, untuk siapa, aturan akses, arah visual, dan fase.
2. `CLAUDE.md`: aturan antislop untuk kerja UI, copy, dan komentar kode.
3. Untuk kerja UI: `design.md` §8 sebagai arah, lalu `.claude/skills/antislop/SKILL.md` sebagai filter. Mode antislop proyek ini: **during**.

## Struktur repo (target)

```
/                 frontend (Vite + React 19 + TS + Tailwind 4, bun)
  src/
  public/         logo.svg, favicon.svg, ikon PNG
server/
  docker-compose.yml   web, api, mediamtx, cloudflared (deploy di Dokploy)
  api/                 FastAPI (Python 3.12)
  mediamtx/            mediamtx.yml
  web/                 Dockerfile + nginx.conf untuk frontend
  .env.example         nama variabel saja, tanpa nilai rahasia
design.md
agent.md
```

## Aturan yang tidak boleh dilanggar

- **Rahasia tidak pernah masuk git atau browser.** URL RTSP, token Cloudflare Tunnel, kredensial Firebase Admin, dan sesi Telegram hanya ada di `server/.env` atau secret Dokploy. Yang di-commit hanya `.env.example`.
- **Kamera terkunci privat tidak boleh tampil ke publik.** `lockedPrivate` dan `isPublic` dicek di API pada setiap jalur: hook auth MediaMTX, endpoint kamera, endpoint rekaman, dan endpoint ubah kamera.
- **Data kamera (termasuk URL RTSP) hanya di `data/cameras.json` di server.** Tidak di Firestore, tidak di git, dan tidak dikirim utuh ke browser.
- **Aturan akses ditegakkan di server.** Menyembunyikan menu di frontend bukan pengaman.
- **Frontend tidak membaca Firestore langsung.** Semua data lewat `api`.
- **Tidak ada angka karangan di UI.** Kalau datanya belum ada, bagian itu tidak ditampilkan.
- **Ikuti fase di `design.md` §10.** Firebase baru dipasang di fase 3. Telegram menunggu diskusi detail di §9.

## Perintah

- Frontend: `bun install`, `bun run dev`, `bun run build`, `bun run lint`
- Server lokal: `docker compose -f server/docker-compose.yml up --build`

## Gaya kerja

- Teks UI dalam Bahasa Indonesia. Tanpa em dash, tanpa CTA generik, tanpa buzzword (lihat antislop copywriting).
- Sebelum menyatakan selesai: build, jalankan, klik setiap kontrol, cek console, cek di lebar mobile, lalu tulis laporan Delivery Gate antislop.
- Kalau ada hal yang belum pasti dan jawabannya mengubah apa yang dibangun, tanyakan ke pemilik dulu. Jangan menebak.
