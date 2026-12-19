# CI/CD: tes di GitHub, deploy otomatis dari server rumah

```
push ke main ──► GitHub Actions: frontend (lint, tes, build) + backend (pytest)
                        │
server rumah ──(tiap 90 dtk)──► "commit terbaru main sudah lulus?" ── tanya ke GitHub
                        │ ya, dan belum di-deploy
                        ▼
                 POST http://localhost:3000/api/compose.deploy
                        ▼
                 Dokploy menarik main, membangun ulang image, menjalankan ulang stack
```

Kenapa server yang bertanya, bukan GitHub yang memanggil Dokploy:

- **Repo tetap publik dengan aman.** Tidak ada runner di server rumah dan tidak ada kode dari repo yang dijalankan di sana. Server hanya membaca status workflow lewat API GitHub.
- **Cloudflare tidak diubah.** Bot Fight Mode menahan panggilan dari server GitHub ke `dokploy.mismail.my.id`. Dengan cara ini tidak ada panggilan masuk sama sekali; Dokploy dipanggil lewat `localhost`. Domain, subdomain, dan tunnel lain tidak tersentuh.
- **Tidak ada secret di GitHub.** API key Dokploy hanya ada di server.

Commit yang tesnya gagal tidak di-deploy; versi yang sedang online tetap dipakai sampai ada commit baru yang lulus. Pull request hanya dites.

File terkait: [.github/workflows/ci-cd.yml](../.github/workflows/ci-cd.yml) dan folder [server/deploy](../server/deploy).

## 1. Environment di Dokploy

Isi tab **Environment** service Compose. Dokploy menulisnya ke file `.env` di sebelah `docker-compose.yml`, yang dibaca container `api` dan dipakai compose untuk variabel `${...}`.

| Variabel | Isi | Rahasia? |
|---|---|---|
| `PANTAU_INTERNAL_SECRET` | String acak panjang. Boleh sama dengan yang di `server/.env` lokal | ya |
| `PANTAU_MAP_CENTER` | `lat,lng` (salinan Google Maps) atau `lat,lng,zoom`, atau kosong | tidak |
| `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN`, `FIREBASE_WEB_PROJECT_ID`, `FIREBASE_WEB_APP_ID` | Sama dengan lokal | tidak (ikut ke browser) |
| `TURNSTILE_SITE_KEY` | Site key widget Cloudflare Turnstile untuk form login akun. Kosong = tanpa Turnstile | tidak (ikut ke browser) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Isi file kunci service account dalam **satu baris** | ya |
| `CLOUDFLARE_TUNNEL_TOKEN` | Token tunnel yang mengarahkan `pantau.mismail.my.id` ke `http://web:8080` | ya |
| `LOCAL_PORT` | `8088` (pintu LAN, kualitas Utama dan WebRTC). Ganti kalau port itu sudah dipakai di server | tidak |
| `WEBRTC_HOSTS` | `192.168.100.127` (IP LAN server Dokploy). Tambahkan IP NetBird server bila ada, dipisah koma | tidak |
| `TELEGRAM_API_ID`, `TELEGRAM_API_HASH` | Sama dengan lokal | ya |
| `CAM1_*` … `CAM5_*` | Hanya dibaca saat `cameras.json` belum ada. **Tidak perlu** bila volume data lama dipindahkan | ya (berisi sandi RTSP) |

Membuat JSON satu baris dari file kunci, langsung ke clipboard tanpa tampil di layar. Dari folder `server/secrets` di Git Bash:

```bash
python -c "import json;print(json.dumps(json.load(open('firebase-service-account.json')),separators=(',',':')))" | clip
```

Tempel di antara kutip tunggal: `FIREBASE_SERVICE_ACCOUNT_JSON='<tempel>'`.

Jangan lupa di **Firebase Console → Authentication → Settings → Authorized domains**, tambahkan `pantau.mismail.my.id`. Tanpa itu, login dengan akun di domain publik ditolak Firebase.

## 2. Siapkan service Compose di Dokploy

Panel: `http://192.168.100.127:3000`.

1. Project **CCTV-Pantau → production → Create Service → Compose**, misalnya bernama `pantau-rt`.
2. Tab **General → Provider**: GitHub, repo `pantau-rt`, branch `main`, Compose Path `./server/docker-compose.yml`.
3. **Autodeploy: matikan.** Deploy dipicu skrip di server setelah tes lulus. Kalau Autodeploy juga menyala, Dokploy men-deploy sebelum tes selesai.
4. Tab **Domains**: biarkan kosong. Akses publik lewat container `cloudflared`.
5. Tab **Environment**: isi seperti bagian 1, lalu **Save** dan **Deploy** sekali secara manual.
6. Catat dua hal untuk langkah berikutnya:
   - **API key**: menu akun (kiri bawah) → **Profile → API/CLI → Generate**. Setara akses admin Dokploy.
   - **Compose ID**: ujung URL browser saat membuka service, `.../services/compose/<COMPOSE_ID>`.

## 3. Pasang pengecek deploy di server

Cukup sekali. SSH ke server (`ssh dokploy@192.168.100.127`), lalu:

```bash
curl -fsSLO https://raw.githubusercontent.com/muhismail015/pantau-rt/main/server/deploy/install.sh
sudo bash install.sh
```

Skrip menanyakan **Compose ID** dan **API key** dari langkah 2.6 (API key tidak tampil saat diketik), menyimpannya di `/etc/pantau-deploy.env` yang hanya bisa dibaca root, lalu menyalakan timer. Putaran pertama langsung men-deploy commit terbaru `main` kalau tesnya lulus; itu aman, hanya membangun ulang versi terbaru.

Di akhir, skrip menampilkan log pertama. Yang benar berisi salah satu dari: `... lulus tes, deploy diminta ke Dokploy`, `... sudah ditangani, tidak ada yang baru`, `... masih dites, menunggu`, atau `... gagal tes, tidak di-deploy`.

Service berjalan sebagai user `dokploy` tanpa akses tulis ke sistem selain `/var/lib/pantau-deploy` (tempat mencatat commit terakhir), dan tidak butuh akses Docker.

Kalau skripnya diperbarui di repo, jalankan lagi dua baris di atas; konfigurasi lama dipakai, tidak ditanya ulang. Untuk mengganti API key: `sudo nano /etc/pantau-deploy.env`.

### Status deploy di halaman GitHub (opsional)

Tanpa token, bagian **Deployments** di halaman repo tidak tahu apa-apa soal deploy di Dokploy. Dengan token, pengecek mencatat tiap deploy di sana: kuning saat Dokploy membangun, hijau (dengan link ke situs) saat selesai, merah kalau build di Dokploy gagal.

1. GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Isi: nama `pantau-deploy`, **Expiration** sesuai selera (catat tanggalnya), **Repository access → Only select repositories → pantau-rt**.
3. **Permissions → Repository permissions**: **Deployments: Read and write**, **Actions: Read-only**, **Contents: Read-only**. Lainnya biarkan.
4. Generate, salin tokennya (`github_pat_...`, hanya tampil sekali).
5. Di server: `sudo nano /etc/pantau-deploy.env`, isi `GITHUB_TOKEN=` dengan token tadi dan tambahkan baris `PANTAU_URL=https://pantau.mismail.my.id`. Simpan.

Tidak perlu restart; putaran berikutnya langsung memakainya. Laporan dibuat mulai deploy berikutnya. Kalau token salah atau kedaluwarsa, deploy tetap jalan; log menulis `laporan ke GitHub gagal: ...`.

## 4. Coba

1. Push perubahan kecil ke `main`.
2. Repo → tab **Actions** → run **CI/CD**: job frontend dan backend hijau.
3. Paling lama ±90 detik kemudian, `journalctl -u pantau-deploy -f` menulis `lulus tes, deploy diminta`, dan tab **Deployments** di Dokploy menampilkan deploy baru.
4. Buka `https://pantau.mismail.my.id`.

Commit yang tesnya gagal lalu lulus setelah **Re-run jobs** di GitHub tetap ikut ter-deploy.

## Kalau gagal

Lihat log: `journalctl -u pantau-deploy -n 50 --no-pager`.

| Log | Penyebab |
|---|---|
| `Konfigurasi belum lengkap: ...` | `/etc/pantau-deploy.env` belum diisi |
| `Dokploy menolak deploy ...: HTTP 401` | `DOKPLOY_API_KEY` salah atau kedaluwarsa |
| `Dokploy menolak deploy ...: HTTP 400/404` | `DOKPLOY_COMPOSE_ID` salah |
| `Tidak bisa menghubungi http://localhost:3000/...` | Dokploy di server sedang mati |
| `GitHub menjawab HTTP 403 API rate limit exceeded` | Batas 60 permintaan/jam tanpa token terlampaui (misalnya ada program lain di jaringan rumah yang memakai API GitHub). Isi `GITHUB_TOKEN` di `/etc/pantau-deploy.env` dengan fine-grained token tanpa izin apa pun |
| `laporan ke GitHub gagal: GitHub menjawab HTTP 401/403 ...` | `GITHUB_TOKEN` kedaluwarsa atau tanpa izin Deployments. Deploy tetap jalan, hanya status di GitHub yang tidak diperbarui |
| `... tidak punya run CI, dilewati` | Commit di-push dengan `[skip ci]` atau workflow dimatikan |
| Log bilang deploy diminta, tapi situs tidak berubah | Lihat log di tab Deployments Dokploy; biasanya build image gagal |
| Login gagal di domain publik | `pantau.mismail.my.id` belum masuk Authorized domains Firebase |

Mematikan deploy otomatis sementara: `sudo systemctl stop pantau-deploy.timer` (nyalakan lagi dengan `start`).
