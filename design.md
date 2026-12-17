# Pantau: Desain

Dokumen ini adalah sumber kebenaran untuk apa yang dibangun dan kenapa. Baca `agent.md` untuk cara kerja di repo ini.

Tanda **[usulan]** berarti keputusan dibuat oleh Claude, bukan oleh pemilik proyek. Boleh dikoreksi.

---

## 1. Maksud dan alasan

Pantau adalah website untuk melihat CCTV di lingkungan rumah dan musholla.

- **Warga RT, atau siapa saja dari luar**, bisa melihat kamera musholla tanpa login: live, rekaman, dan lokasinya di peta.
- **Pemilik (admin)** mengelola kamera mana yang tampil ke publik, mengelola akun user, dan menentukan kamera mana yang boleh dilihat tiap user.
- Rekaman gerak yang selama ini dikirim bot Python ke grup Telegram bisa diputar ulang dari website, tanpa layanan pihak ketiga seperti TeleDrive.

Sukses berarti warga bisa membuka satu alamat di HP dan langsung melihat musholla, sementara kamera rumah tidak pernah terlihat oleh orang yang tidak berhak.

## 2. Tujuan, bukan tujuan, dan kegagalan

**Tujuan**
- Live view banyak kamera yang tetap ringan. Defaultnya diklik dulu baru diputar, dengan opsi "Putar semua".
- Pembagian akses yang tegas: publik, user, dan admin.
- Peta titik kamera di OpenStreetMap.
- Playback rekaman dari Telegram, termasuk rekaman lama yang sudah ada di grup.
- Seluruh server bisa di-deploy di Dokploy (self-hosted, lokal).

**Bukan tujuan**
- Merekam 24 jam atau menyimpan video di server sendiri. Rekaman tetap di Telegram.
- Deteksi objek atau AI. Bot Python yang sudah ada tetap menangani deteksi gerak.
- Aplikasi mobile native.
- Mengubah bot Python yang sudah ada.

**Kegagalan, walaupun secara teknis jalan**
- Kamera rumah atau rekamannya bisa dibuka oleh publik, dengan cara apa pun (URL langsung ke stream, API, atau tebakan ID).
- Password RTSP bocor ke browser, ke repo git, atau ke Firestore.
- Membuka halaman live membuat HP atau server berat karena semua stream langsung diputar.
- Panel Dokploy atau layanan lain di server ikut terbuka ke internet.

## 3. Batasan

- **Server:** Dokploy self-hosted di jaringan lokal (`192.168.100.x`), berjalan di VM Proxmox. Dari luar hanya bisa diakses lewat VPN NetBird. Kamera bisa dijangkau langsung dari server.
- **Perangkat keras:** sekarang mini PC Ryzen 5 4500 dengan RAM 16 GB. Nantinya akan turun ke Intel i5 generasi 6 dengan RAM 8 GB. **Rancang untuk perangkat yang lebih lemah:** transcode hanya dipakai kalau terpaksa dan hanya saat ada penonton (on-demand). Semua image Docker x86_64.
- **Internet rumah:** sekitar 150-200 Mbps. Sub-stream kira-kira 0,3-1 Mbps per penonton, jadi tidak perlu batas jumlah penonton. Tetap catat jumlah penonton aktif di log.
- **Akses publik:** lewat **Cloudflare Tunnel baru** dengan domain milik pemilik. Belum ada tunnel sebelumnya. Tunnel ini **hanya** mengarah ke layanan Pantau. Dokploy dan proyek lain tidak ikut di-tunnel.
- **Risiko yang dicatat:** paket gratis Cloudflare tidak dirancang untuk lalu lintas video besar. Untuk skala RT dengan sub-stream ini kemungkinan aman, tapi kalau Cloudflare membatasi, jalan keluarnya adalah mengecilkan bitrate atau pindah ke VPS.
- **WebRTC tidak tembus Cloudflare Tunnel.** Akses dari internet memakai HLS (jeda sekitar 2-6 detik). Dari LAN atau NetBird boleh memakai WebRTC.
- **Frontend yang sudah ada:** Vite + React 19 + TypeScript + Tailwind CSS 4, package manager **bun**.
- **Firebase** (Auth + Firestore) dipakai, tapi pemasangannya di **fase terakhir** atas permintaan pemilik. Fase sebelumnya harus jalan tanpa Firebase.
- **Rahasia:** URL RTSP berisi password. Password hanya boleh ada di file env server (`.env`, tidak di-commit) dan tidak pernah dikirim ke browser. Password kamera sudah tertulis di riwayat chat, jadi pemilik disarankan menggantinya.
- **Telegram:** Bot API biasa hanya bisa mengunduh file sampai 20 MB dan tidak bisa membaca riwayat chat.

## 4. Kamera

| ID (path) | Nama | Merek (tebakan dari URL) | Status awal |
|---|---|---|---|
| `musholla-depan` | Musholla depan | Dahua-style (`/cam/realmonitor`) | boleh publik |
| `musholla-dalam` | Musholla dalam | Hikvision-style (`/Streaming/Channels/101`) | boleh publik |
| `rumah-depan` | Rumah depan | kamera murah ONVIF (`/onvif1`) | **kunci privat** |
| `rumah-gerbang` | Rumah gerbang | Dahua-style | **kunci privat** |
| `rumah-samping` | Rumah samping | Dahua-style | **kunci privat** |

- **Kunci privat** (`lockedPrivate: true`): kamera tidak bisa dijadikan publik selama kuncinya terpasang, dan API menolak permintaan itu. Admin bisa melepas kunci dari dashboard dengan konfirmasi (fase 3). Kelima kamera rumah dikunci sejak awal. Tujuannya mencegah salah klik.
- **Daftar kamera disimpan di server**, di file data `data/cameras.json` pada volume Docker milik `api`. File ini satu-satunya sumber data kamera: nama, URL RTSP main dan sub, publik, kunci privat, koordinat, dan urutan. Kamera tidak disimpan di Firestore, supaya password RTSP tidak pernah keluar dari server.
- Kelima kamera awal **diimpor sekali** dari `.env` saat `data/cameras.json` belum ada. Setelah itu, perubahan dilakukan lewat API (dan dashboard di fase 3), bukan lewat `.env`.
- `api` mendaftarkan setiap kamera ke MediaMTX lewat Control API bawaan MediaMTX (`/v3/config/paths/...`): semuanya saat server menyala, dan per kamera saat ditambah, diubah, atau dihapus. Kamera baru langsung aktif **tanpa deploy ulang**.
- URL RTSP tidak pernah dikirim utuh ke browser. Respons API hanya berisi host/IP dengan password disamarkan.
- URL RTSP lengkap tidak ditulis di dokumen ini.
- **Sub-stream:** semua live view memakai sub-stream (resolusi rendah), sesuai permintaan pemilik.
- **Transcode 640x360 (keputusan pemilik, 2026-12-17):** sub-stream asli kamera .77/.16/.17 ternyata 1080p (lihat `docs/kamera-probe.md`). Kamera dengan `transcodeSub: true` mendapat jalur `<id>/sub` yang dibuat server: MediaMTX menjalankan ffmpeg saat ada penonton, membaca `<id>/main` dari MediaMTX sendiri (kamera tetap satu koneksi), lalu menerbitkan 640x360, 15 fps, sekitar 600-800 kbps. Satu proses dipakai bersama semua penonton dan berhenti 10 detik setelah penonton terakhir. ffmpeg login sebagai akun internal `pantau-internal` dengan `PANTAU_INTERNAL_SECRET`; hook auth hanya mengizinkannya membaca kamera dan menerbitkan `<id>/sub` milik kamera ber-transcode. Terukur sekitar 40% satu core di laptop pengembang per kamera yang sedang ditonton. Awal: musholla depan `true`, musholla dalam menunggu dicek (sub `Channels/102` mungkin sudah 640x360). **[usulan]** User dan admin yang login boleh memperbesar ke main stream. Publik selalu sub-stream, termasuk saat diperbesar. Playback memakai kualitas asli file yang dikirim bot ke Telegram, jadi tidak bisa lebih tinggi dari itu.
- **Pengecekan kamera:** komputer pengembang tersambung ke `192.168.100.x` (lewat AP dengan kecepatan terbatas), jadi codec dan sub-stream dicek langsung dengan `ffprobe` di fase 1. Tebakan URL sub-stream: Dahua `subtype=1`, Hikvision `Channels/102`, kamera `/onvif1` mungkin `/onvif2`. Wajib dicek ke kamera asli. Kalau sub-stream tidak ada, pakai main stream saja.
- **Codec:** cek codec tiap kamera. Kalau H.265, browser umumnya tidak bisa memutar, jadi MediaMTX harus menjalankan ffmpeg untuk transcode ke H.264 (berat di CPU). Kalau bisa, lebih baik setel kamera ke H.264 dari menu kamera.

## 5. Peran dan akses

| | Publik (tanpa login) | User | Admin |
|---|---|---|---|
| Kamera yang terlihat | yang ditandai publik | yang diizinkan untuk akunnya | semua |
| Ringkasan, peta, live, playback | ya, terbatas kamera publik | ya, terbatas kamera izinnya | ya |
| Kelola kamera | tidak | tidak | ya |
| Kelola user | tidak | tidak | ya |

- Hanya ada dua peran akun: `admin` dan `user` **[usulan]**.
- Aturan akses ditegakkan **di server** (API + hook auth MediaMTX). Frontend hanya menyembunyikan yang tidak boleh dilihat, tidak dianggap sebagai pengaman.
- Login memakai username dan password. Firebase Auth butuh email, jadi username dipetakan ke email sintetis `<username>@pantau.local` **[usulan]**. User tidak pernah melihat email ini.
- Akun dibuat oleh admin, tanpa pendaftaran mandiri. Pembuatan akun lewat API memakai Firebase Admin SDK.

## 6. Halaman

Semua teks UI dalam Bahasa Indonesia yang santai tapi jelas.

### 6.1 Halaman awal (`/`)

```
┌───────────────────────────┬──────────────────────┐
│                           │  Pantau (logo)       │
│   miniatur gang 3D (CSS)  │                      │
│   rumah, kubah musholla,  │  [Masuk sebagai      │
│   tiang lampu, kamera     │   publik]            │
│   yang menyorot pelan     │                      │
│                           │  Masuk dengan akun   │
│                           │   └ form username +  │
│                           │     password muncul  │
└───────────────────────────┴──────────────────────┘
```

- **Kiri:** animasi 3D murni CSS (`transform-style: preserve-3d`, tanpa three.js) berupa miniatur gang: deretan atap, kubah musholla, pos ronda (bale kayu terbuka dengan kentongan, permintaan pemilik 2026-12-17), tiang lampu jalan, dan kamera CCTV yang berputar pelan menyapu gang dengan kerucut cahaya. Tujuannya memperkenalkan "ini kamera lingkungan kita" sebelum pengunjung membaca apa pun.
- **Kanan:** judul dan kalimat penjelas yang tidak menyebut musholla, karena jumlah dan jenis kamera publik akan bertambah (pemilik, 2026-12-17). Lalu dua pilihan.
  - "Masuk sebagai publik": langsung ke dashboard mode publik, tanpa form.
  - "Masuk dengan akun": membuka form username dan password di tempat. Dipakai admin dan user.
- **Mobile:** animasi pindah ke atas sebagai pita pendek (atau versi statis), dan pilihan masuk tetap terlihat tanpa scroll.
- Animasi berhenti di `prefers-reduced-motion: reduce`, dan ada tombol jeda kalau bergerak lebih dari 5 detik.

### 6.2 Dashboard (`/app/...`)

Satu kerangka untuk semua peran: sidebar (bawah di mobile) dan konten. Menu yang tidak boleh diakses peran itu tidak ditampilkan sama sekali.

```
┌────────┬──────────────────────────────────────┐
│ Ringkas│                                      │
│ Peta   │            konten halaman            │
│ Live   │                                      │
│ Playbk │                                      │
│ Kelola*│                         * admin saja │
└────────┴──────────────────────────────────────┘
```

Ada label mode yang jelas di header ("Mode publik" atau nama user) dan tombol keluar.

**Ringkasan (`/app`)** **[usulan isi]**
- Jumlah kamera online/offline. **[usulan]** Sumbernya pengecekan ringan berkala oleh `api` (koneksi RTSP singkat tiap sekitar 60 detik), karena dengan `sourceOnDemand` MediaMTX tidak tahu status kamera saat tidak ada yang menonton. Pengecekan yang sama mengambil gambar diam (snapshot JPEG) tiap beberapa menit untuk tile live.
- Jumlah kejadian gerak hari ini dan 7 hari terakhir, serta 5 snapshot terbaru. Sumbernya katalog Telegram (fase 4). **Sebelum fase 4 bagian ini tidak ditampilkan**, tanpa angka contoh.
- Semua angka berasal dari data asli. Tidak boleh ada angka karangan.

**Peta (`/app/peta`)**
- OpenStreetMap via Leaflet. Titik kamera memakai ikon kamera sendiri.
- Klik titik untuk membuka popup berisi nama, status, dan tombol "Tonton live".
- Mode "Atur titik": klik peta untuk menaruh atau memindah titik kamera. Pemilik akan menaruh titiknya sendiri. Fitur ini dimajukan ke fase 2 (lihat §10).
- Kamera tanpa koordinat ditampilkan di daftar "Belum ada titik".

**Live (`/app/live`)**
- Grid kamera dengan sub-stream. **Default: diklik dulu baru diputar.** Setiap tile menampilkan gambar diam terakhir (kalau tersedia) atau placeholder dan tombol putar.
- Tombol "Putar semua" / "Hentikan semua". Pilihan diingat di `localStorage`.
- Klik tile untuk memperbesar, Escape untuk kembali. Saat diperbesar, user login dapat main stream, sedangkan publik tetap sub-stream (§4).
- Pemutar: WebRTC (WHEP) kalau tersedia, jatuh ke HLS (hls.js) kalau gagal. Di akses lewat Cloudflare langsung HLS.
- Stream yang tidak terlihat di layar (di luar viewport atau tab tersembunyi) dihentikan supaya tidak boros.
- Label nama kamera dan jam bergaya OSD CCTV (lihat motif identitas di §8).

**Playback (`/app/playback`)** (fase 4)
- Pilih kamera dan tanggal, lalu tampil timeline/daftar kejadian berisi video dan snapshot dari katalog Telegram.
- Klik untuk memutar. Video dialirkan oleh API dari Telegram.
- Publik hanya melihat rekaman kamera publik.

**Kelola (`/app/kelola`)** (admin, fase 3)
- **Kamera:**
  - Tambah kamera: nama, URL RTSP utama, URL sub-stream (opsional), dan tombol "Tes koneksi" (cek kamera terjangkau dan codec bisa diputar browser).
  - Ubah atau hapus kamera, termasuk mengganti URL saat password kamera diganti. URL yang tersimpan tidak pernah ditampilkan utuh lagi; kolom kosong berarti "tidak diubah".
  - Saklar publik/privat.
  - Saklar kunci privat. Melepas kunci minta konfirmasi. Selama terkunci, saklar publik tidak aktif dan ada penjelasannya.
  - Koordinat (lewat mode atur titik di peta).
- **User:** buat, ubah password, nonaktifkan, hapus. Pilih kamera yang boleh dilihat (checkbox). Pilih peran.

Setiap tampilan data wajib punya keadaan kosong, memuat, dan error (contoh: kamera offline, server tidak terjangkau, belum ada rekaman di tanggal itu).

## 7. Arsitektur

```
 Browser ──HTTPS──► Cloudflare ──tunnel──► cloudflared (di Dokploy)
                                              │
                         ┌────────────────────┼────────────────────┐
                         ▼                    ▼                    ▼
                    web (nginx)          api (FastAPI)        mediamtx
                    file statis          /api/*               /stream/* (HLS)
                    React                     ▲                    │
                                              └── auth hook ◄──────┘
                                              │                    │
                               Firebase Auth + Firestore     RTSP ke kamera
                               Telegram (Telethon, fase 4)   192.168.100.x
```

**Dua pintu masuk** **[usulan]**:
- **Publik:** `pantau.<domain>` lewat Cloudflare Tunnel. `cloudflared` meneruskan ke satu reverse proxy (nginx di `web`) yang membagi per path: `/` ke frontend, `/api` ke `api`, `/stream` ke HLS `mediamtx`. Satu origin, jadi tidak perlu CORS. Live memakai HLS.
- **Lokal (LAN/NetBird):** `http://<ip-server>:<port>` langsung ke nginx yang sama, ditambah port UDP WebRTC MediaMTX yang dibuka di host. MediaMTX mengiklankan IP LAN dan IP NetBird server. Live memakai WebRTC (WHEP), jatuh ke HLS kalau gagal.
- Frontend memilih pemutar dari alamat yang sedang dibuka: hostname publik berarti HLS, alamat lokal berarti WebRTC.
- nginx menandai setiap permintaan dengan header `X-Pantau-Entry: public` atau `local` sesuai pintu masuknya, dan header ini tidak bisa diisi dari luar (nginx selalu menimpanya). Dipakai untuk mode atur titik di fase 2.

**Layanan (satu `docker-compose.yml` di folder `server/`, di-deploy sebagai Compose di Dokploy)**
- `web`: build frontend (bun) lalu disajikan nginx.
- `api`: Python 3.12 + FastAPI.
  - `POST /api/mediamtx/auth`: hook auth MediaMTX. Menerima path dan token, lalu mengizinkan kalau kamera publik, atau kalau token Firebase valid dan kamera ada di izin user, atau kalau user admin. Selain itu ditolak.
  - Endpoint kamera, status, user (admin), dan nantinya rekaman.
  - Firebase Admin SDK untuk verifikasi ID token dan akses Firestore.
- `mediamtx`: path per kamera (main + sub) didaftarkan oleh `api` lewat Control API (port Control API hanya di jaringan internal compose, tidak dibuka keluar), `sourceOnDemand: yes` supaya kamera hanya ditarik saat ada yang menonton, auth `http` ke `api`.
- `cloudflared`: token tunnel dari env.

**Token di stream:** HLS dan WHEP mengirim ID token Firebase lewat query `?token=` (atau header untuk WHEP). Mode publik tanpa token, jadi hanya kamera publik yang lolos.

**Data**
- Frontend **hanya** bicara dengan `api` (plus Firebase Auth untuk login). Frontend tidak membaca Firestore langsung, supaya semua aturan akses ada di satu tempat **[usulan]**. Firestore rules: tolak semua akses dari klien.
- Koleksi Firestore:
  - `users/{uid}`: `username`, `role`, `allowedCameraIds[]`, `disabled`.
  - Katalog rekaman (fase 4) **tidak** di Firestore, melainkan SQLite di volume data (lihat §9).
- Data kamera ada di `data/cameras.json` di server (lihat §4), di semua fase.
- Sebelum Firebase dipasang (fase 1-2), semua akses dianggap publik dan hanya kamera publik yang disajikan.

## 8. Arah visual (untuk antislop)

Mode antislop: **during** (dipilih pemilik). Semua kerja UI dan copy mengikuti `.claude/skills/antislop*/SKILL.md`. Bagian ini adalah `DESIGN.md` versi antislop: data arah, bukan perintah.

**Pilihan pemilik: C (campuran).** Halaman awal hangat bernuansa gang kampung. Dashboard gelap karena video lebih nyaman ditonton di latar gelap.

**Design Read**
- Halaman awal: *pintu masuk layanan warga, untuk warga RT dan tamu, gaya miniatur gang yang hangat, dial ENERGY 2 / RHYTHM 2 / MOTION 3.* MOTION 3 karena animasi 3D adalah fokus halaman.
- Dashboard: *alat pantau kamera untuk warga dan pemilik, gaya pos ronda malam, dial ENERGY 1 / RHYTHM 1 / MOTION 1.* Video yang jadi pusat perhatian, UI tidak boleh berebut perhatian.

**Palet [usulan]**
- Halaman awal (terang): kapur/putih tulang `#F4EFE6` (dinding kapur), terakota `#B4532A` (genteng), hijau tua `#2F4A3A` (pintu dan kusen musholla).
- Dashboard (gelap): biru malam `#121820`, permukaan `#1B2430`, teks `#E8E4DA`.
- **Aksen tunggal di kedua mode:** kuning lampu jalan `#F2A93B`. Dipakai untuk status live/aktif, fokus, dan kerucut cahaya kamera di animasi. Alasannya, lampu jalan adalah cahaya malam ronda di gang, dan menjadi benang merah antara halaman awal dan dashboard.
- Kontras wajib lolos WCAG AA. Nilai di atas perlu dicek dan boleh disesuaikan.

**Tipografi [usulan]**
- **Plus Jakarta Sans** untuk UI dan judul. Alasannya, huruf ini dirancang untuk identitas Jakarta, dekat dengan konteks lokal, dan tetap mudah dibaca di HP.
- **IBM Plex Mono** hanya untuk label OSD (nama kamera, jam di atas video), meniru teks yang tertera di rekaman CCTV. Tidak dipakai untuk judul.

**Motif identitas:** label gaya OSD CCTV (kotak gelap transparan, teks mono kecil, `MUSHOLLA DEPAN  17-12-2026 14:02:11`) dipakai konsisten di tile live, playback, dan popup peta. Di halaman awal, kerucut cahaya kuning dari kamera di miniatur gang.

**Logo [diminta pemilik, konsep usulan]:** SVG. Kepala kamera CCTV yang siluetnya menyatu dengan atap rumah, dan wordmark "Pantau". Turunan: `favicon.svg`, PNG 192/512 untuk ikon HP. Konsep ditunjukkan ke pemilik sebelum dipakai final.

**Ikon:** sedikit saja, dan hanya yang relevan (kamera, peta, putar, rekaman). Ikon kamera dan pin peta digambar sendiri agar sejalan dengan logo. Sisanya Phosphor (regular) **[usulan]**, dipilih karena bentuknya lebih tegas dari set tipis-bulat bawaan.

**Tema:** tidak ada toggle. Halaman awal terang dan dashboard gelap dengan alasan di atas (R-21).

## 9. Playback dari Telegram (fase 4)

Yang sudah disepakati:
- Video dan foto **tetap di Telegram**. Katalog kecil (ID pesan, topik, waktu, jenis, label) disimpan di **SQLite** pada volume data (`data/recordings.db`), bukan Firestore (keputusan pemilik 2026-12-17). Kalau hilang, katalog dibangun ulang dengan memindai ulang grup.
- Pemindai berjalan di `api` memakai **Telethon dengan akun user** (disarankan nomor khusus), bukan bot. Dengan begitu:
  - riwayat grup yang sudah ada bisa dipindai sekali,
  - pesan baru tercatat otomatis tanpa mengubah bot Python,
  - batas ukuran file naik ke 2 GB.
- Pemutaran: API mengunduh atau mengalirkan file dari Telegram (mendukung HTTP Range supaya bisa di-seek), dengan cache disk kecil.

Rincian yang sudah diputuskan ada di `docs/superpowers/specs/2026-12-17-fase-4-playback-telegram-design.md`: kamera ditentukan dari topik forum grup (dipetakan admin di Kelola → Kamera), foto ikut tampil sebagai gambar kecil dan foto besar, cache video 2 GB dengan pembuangan yang paling lama tidak diputar.

## 10. Fase pengerjaan

1. **Server streaming:** compose `mediamtx` + `api` (penyimpanan kamera di `data/cameras.json` dengan impor awal dari `.env`, sinkron ke MediaMTX lewat Control API, hook auth publik/privat) + `cloudflared`. Cek codec dan sub-stream tiap kamera. Hasilnya, stream kamera publik terbuka lewat domain dan stream kamera rumah ditolak.
2. **Frontend tanpa login:** logo, halaman awal dengan animasi 3D, dashboard mode publik (ringkasan status, peta, live), dan **mode atur titik**. Karena belum ada login, **[usulan]** atur titik hanya bisa dipakai lewat pintu masuk lokal (LAN/NetBird), dicek di server dari header `X-Pantau-Entry`. Lewat domain publik tombolnya tidak muncul dan API menolak. Koordinat disimpan di `data/cameras.json`.
3. **Firebase:** (rincian: `docs/superpowers/specs/2026-12-17-fase-3-firebase-design.md`) Auth, Firestore, login dengan akun, peran, halaman Kelola (kamera: tambah, ubah, hapus, publik/privat, kunci privat; user), hook auth membaca izin user dari Firestore. Atur titik berubah menjadi khusus admin.
4. **Telegram dan playback:** dibahas dulu detailnya (lihat §9), lalu pemindai, katalog, halaman Playback, dan angka gerak di Ringkasan.

## 11. Pendekatan yang dipertimbangkan

| | Pendekatan | Untung | Rugi |
|---|---|---|---|
| **Dipilih** | **MediaMTX + FastAPI** | Auth per path bawaan lewat hook HTTP, WebRTC + HLS, ringan, satu bahasa (Python) dengan pemindai Telegram | Kamera dengan format aneh mungkin butuh ffmpeg |
| | go2rtc + FastAPI sebagai gerbang | Kompatibilitas kamera murah lebih baik | Tidak ada auth per stream, jadi semua video harus lewat proxy API |
| | Frigate | Live dan rekaman langsung jadi | Berat (deteksi), tumpang tindih dengan bot, tidak bisa membatasi publik/privat per kamera |

Akses publik: **Cloudflare Tunnel** dipilih daripada VPS sebagai pintu depan (biaya dan perawatan) atau tetap privat (orang luar tidak bisa membuka).

Playback: **Telethon dengan akun user** dipilih daripada mengubah bot agar mencatat sendiri (rekaman lama tidak terjangkau, batas 20 MB) atau TeleDrive (layanan tambahan tanpa keuntungan berarti).

## 12. Diserahkan ke pembangun

- Struktur folder frontend, state management, dan library routing (saran: React Router).
- Detail konfigurasi MediaMTX dan nginx.
- Bentuk persis endpoint API, selama aturan akses di §5 dan §7 dipenuhi.
- Detail animasi 3D, selama sesuai §6.1 dan §8.
- Penyesuaian nilai warna untuk lolos kontras.
