# Pantau RT

![Pantau RT: miniatur gang dengan kamera di tiang lampu](public/og.png)

*Pantau Tertib Aman Untuk Rukun Tetangga.* Alamat publik: https://pantau.mismail.my.id

Website untuk melihat kamera CCTV lingkungan. Kamera musholla bisa dilihat publik, kamera rumah hanya dengan akun keluarga.

## Fitur

- **Live**: putar kamera langsung (HLS di internet, WebRTC dan kualitas Utama di jaringan rumah), unduh snapshot, layar penuh yang memutar HP ke mendatar.
- **Peta**: titik kamera berikon CCTV dengan kerucut arah pandang; klik titik untuk pratinjau dan putar langsung.
- **Playback**: rekaman kejadian dari grup Telegram bot CCTV, dengan kalender, garis waktu yang bisa digeser dan diperbesar, filter label berwarna (orang, mobil, motor, ...), putar otomatis ke kejadian berikutnya, dan unduh video atau foto.
- **Ringkasan**: status kamera, jumlah kejadian, dan rekaman terbaru.
- **Kelola** (admin): kamera, akun keluarga beserta kamera yang boleh ditonton, dan status pemindaian rekaman.
- **Login** dengan Firebase Auth dan Cloudflare Turnstile; tanpa login hanya kamera publik yang tampil.

Desain lengkap ada di [design.md](design.md). Aturan kerja untuk agent ada di [agent.md](agent.md).

## Bagian-bagiannya

| Bagian | Isinya | Jalan di mana |
|---|---|---|
| **web** | nginx: menyajikan frontend dan meneruskan `/api`, `/stream`, `/webrtc` | Docker, buka `http://localhost:8088` |
| **api** | server FastAPI: kamera, login Firebase, Kelola, izin stream | Docker, jaringan internal |
| **mediamtx** | mengambil RTSP kamera, menyajikan HLS/WebRTC | Docker, jaringan internal + UDP 8189 |
| **cloudflared** | tunnel ke internet | Docker, hanya saat deploy |

Pengaturan ada di `server/.env` (contoh: [server/.env.example](server/.env.example)), kunci Firebase di `server/secrets/`. Daftar kamera dan data lain tersimpan di volume Docker `pantau_pantau-data`.

## Menjalankan

Semua dari Docker, dari folder `server`:

```
docker compose -p pantau up -d --build web api mediamtx
```

Buka **http://localhost:8088**. `--build` hanya perlu setelah ada perubahan kode. `cloudflared` sengaja tidak disebut supaya tidak ikut jalan di lokal.

Perintah sehari-hari:

```
docker compose -p pantau ps                          # status
docker compose -p pantau logs -f api                 # log (ganti api: mediamtx / web)
docker compose -p pantau up -d --force-recreate api  # setelah mengubah server/.env
docker compose -p pantau stop                        # matikan, data tetap ada
```

### Frontend dengan hot reload

Saat mengubah tampilan, jalankan backend di Docker seperti di atas, lalu dari root repo:

```
bun install
bun run dev
```

Buka alamat dari Vite (biasanya http://localhost:5173). Vite meneruskan `/api`, `/stream`, `/webrtc` ke `http://127.0.0.1:8088`, jadi container `web` harus menyala.

Perubahan kode server (`server/api/pantau/`) perlu `docker compose -p pantau up -d --build api`.

## Akun

Admin pertama atau reset password admin (password diketik dua kali):

```
docker compose -p pantau exec api python -m pantau.users create-admin <username>
```

User lain dibuat dari halaman **Kelola → User**. Pemasangan Firebase: [docs/firebase-setup.md](docs/firebase-setup.md).

## Menyambungkan Telegram (rekaman)

Halaman Playback membaca rekaman yang dikirim bot CCTV ke grup Telegram, memakai akun Telegram nomor khusus yang sudah bergabung ke grup itu.

1. Buka https://my.telegram.org dengan nomor khusus, menu **API development tools**, buat aplikasi (nama bebas). Isi `TELEGRAM_API_ID` dan `TELEGRAM_API_HASH` di `server/.env` (rahasia), lalu buat ulang container api:
   ```
   docker compose -p pantau up -d api
   ```
2. Login sekali dari terminal:
   ```
   docker compose -p pantau exec -it api python -m pantau.telegram login
   ```
   Ketik nomor telepon (format +62...), lalu kode yang dikirim Telegram ke aplikasi Telegram nomor itu, lalu password verifikasi dua langkah kalau ada. Setelah itu pilih grup rekaman dari daftar.
3. Dalam 30 detik pemindai mulai membaca riwayat grup dari yang terbaru. Progresnya di **Kelola → Rekaman**. Riwayat beberapa bulan bisa memakan waktu berjam-jam karena Telegram membatasi kecepatan baca.
4. Di **Kelola → Kamera**, pilih **Topik Telegram** untuk tiap kamera. Topik yang belum dipilih tidak tampil kepada siapa pun.

Untuk melepas akun: `docker compose -p pantau exec -it api python -m pantau.telegram logout` (menunggu sekitar 35 detik supaya pemindai berhenti dulu).

## Tes

```
bun run test
bun run lint
bun run build

cd server/api
.venv/Scripts/python -m pytest -q
```

## Deploy ke Dokploy

Server Dokploy ada di rumah (192.168.100.127, satu jaringan dengan kamera), jadi MediaMTX bisa menarik RTSP langsung.

1. Push repo ini ke GitHub (repo publik). Rahasia tidak ikut: `server/.env`, `server/secrets/`, dan volume data ada di `.gitignore`.
2. Di Dokploy: **Create Service → Compose**, provider GitHub, branch `main`, **Compose Path** `./server/docker-compose.yml`.
3. Tab **Environment**: isi sama seperti `server/.env`. Kunci Firebase masuk lewat `FIREBASE_SERVICE_ACCOUNT_JSON` (isi file JSON dalam satu baris), karena folder `secrets/` di server kosong.
4. Jangan isi tab **Domains**. Akses publik lewat container `cloudflared`; di Cloudflare, `pantau.mismail.my.id` diarahkan ke `http://web:8080`.
5. Pindahkan volume data dari mesin lama (lihat [pindah-server](docs/pindah-server.md)) supaya sesi Telegram, katalog rekaman, dan pengaturan kamera ikut. Di Dokploy nama volumenya berawalan nama aplikasi Dokploy, bukan `pantau_`: cek dengan `docker volume ls | grep pantau-data` setelah deploy pertama, lalu pulihkan ke volume itu saat stack berhenti. Matikan stack lama setelah server baru jalan: satu sesi Telegram di dua mesin bisa diputus Telegram.
6. Deploy otomatis: GitHub Actions hanya menjalankan tes. Skrip kecil di server (`server/deploy`, systemd timer tiap 90 detik) mengecek apakah commit terbaru `main` lulus, lalu meminta Dokploy men-deploy lewat `localhost`. Repo bisa tetap publik dan pengaturan Cloudflare tidak diubah. **Autodeploy** Dokploy dibiarkan mati. Cara pasang dan daftar environment lengkap ada di [docs/ci-cd.md](docs/ci-cd.md).

## Panduan lain

- [Pindah ke PC server lain](docs/pindah-server.md): apa yang dibawa, backup dan pulihkan volume data.
- [Pasang Firebase](docs/firebase-setup.md).

## Catatan

- Port 8088 adalah pintu lokal (LAN): kualitas Utama dan WebRTC tersedia. Pintu publik lewat Cloudflare Tunnel memblokir kualitas Utama.
- Tanpa kunci Firebase, Pantau RT tetap jalan dalam mode publik dan tombol login bertuliskan "Belum tersedia".
- Setiap `--build` menambah cache Docker. Kalau disk mulai penuh, `docker builder prune` aman dijalankan.
- Header keamanan (CSP dan lainnya) ada di [server/web/security-headers.conf](server/web/security-headers.conf). Mengubah skrip inline di `index.html` berarti memperbarui hash CSP di sana; tesnya gagal kalau lupa.

---

<p align="center">
  Created, Maintained &amp; Developed by <strong>Muh.Ismail</strong> with ☕
</p>

<p align="center">Supported by</p>

<p align="center">
  <a href="https://github.com/SuikaStudio">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/suika-studio-dark.png">
      <img src="docs/assets/suika-studio-light.png" alt="Suika Studio" width="160">
    </picture>
  </a>
  <br>
  <a href="https://www.suikastd.dev">Suika Studio</a> · <a href="https://www.suikastd.dev">suikastd.dev</a>
</p>
