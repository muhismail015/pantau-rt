# CI/CD: tes di GitHub, deploy otomatis ke Dokploy

Alurnya:

```
push ke main ──► GitHub Actions
                 ├─ frontend: lint, tes, build
                 └─ backend: pytest
                        │ semua lulus
                        ▼
                 deploy: POST /api/compose.deploy ke Dokploy
                        ▼
                 Dokploy menarik main, membangun ulang image, menjalankan ulang stack
```

Pull request hanya menjalankan tes, tanpa deploy. Kalau satu tes gagal, deploy tidak jalan dan versi yang sedang online tetap dipakai.

Workflow-nya ada di [.github/workflows/ci-cd.yml](../.github/workflows/ci-cd.yml).

## 1. Siapkan service Compose di Dokploy

Panel: `http://192.168.100.127:3000` (LAN) atau `https://dokploy.mismail.my.id`.

1. Project **CCTV-Pantau → production → Create Service → Compose**. Beri nama, misalnya `pantau-rt`.
2. Tab **General → Provider**:
   - Provider: **GitHub** (pasang dulu GitHub App di **Settings → Git**, beri akses ke repo `pantau-rt`).
   - Repository `pantau-rt`, Branch `main`.
   - Compose Path: `./server/docker-compose.yml`
3. **Autodeploy: matikan.** Deploy dipicu GitHub Actions setelah tes lulus. Kalau Autodeploy juga menyala, setiap push di-deploy dua kali dan deploy pertama tidak menunggu tes.
4. Tab **Domains**: biarkan kosong. Akses publik lewat container `cloudflared`.
5. Tab **Environment**: isi seperti bagian 3 di bawah, lalu **Save**.
6. Klik **Deploy** sekali secara manual untuk memastikan stack jalan.

## 2. Hubungkan GitHub ke Dokploy

### a. Ambil API key Dokploy

Di Dokploy: menu akun (kiri bawah) → **Profile** → bagian **API/CLI** → **Generate**. Salin key-nya. Key ini setara akses admin ke Dokploy, simpan hanya di GitHub Secrets.

### b. Ambil Compose ID

Buka service Compose tadi. ID-nya ada di ujung URL browser:

```
.../services/compose/<COMPOSE_ID>
```

### c. Isi secret di GitHub

Repo `pantau-rt` → **Settings → Environments → New environment** bernama `production`. Di dalamnya, **Add environment secret**:

| Secret | Isi |
|---|---|
| `DOKPLOY_URL` | `https://dokploy.mismail.my.id` (tanpa garis miring di akhir juga boleh) |
| `DOKPLOY_API_KEY` | API key dari langkah a |
| `DOKPLOY_COMPOSE_ID` | ID dari langkah b |

Kenapa lewat environment `production`, bukan secret repo biasa: di halaman environment itu kamu bisa membatasi deploy hanya dari branch `main` (**Deployment branches → Selected branches → main**), dan bisa menambah **Required reviewers** kalau ingin menyetujui tiap deploy secara manual.

GitHub Actions berjalan di internet, jadi Dokploy harus terjangkau dari luar. Alamat LAN `192.168.100.127:3000` tidak bisa dipakai di sini.

### d. Kalau panel Dokploy dilindungi Cloudflare Access

Disarankan, karena panel Dokploy memegang semua rahasia. Setelah Access dipasang di `dokploy.mismail.my.id`:

1. Cloudflare Zero Trust → **Access → Service Auth → Service Tokens → Create**. Simpan Client ID dan Client Secret.
2. Di aplikasi Access untuk Dokploy, tambahkan policy dengan Action **Service Auth** yang mengizinkan token tadi.
3. Tambahkan dua secret lagi di environment `production`: `CF_ACCESS_CLIENT_ID` dan `CF_ACCESS_CLIENT_SECRET`.

Workflow otomatis mengirim keduanya bila terisi. Tanpa Access, biarkan kosong.

## 3. Environment di Dokploy

Isi tab **Environment** service Compose. Dokploy menulisnya ke file `.env` di sebelah `docker-compose.yml`, yang dibaca container `api` dan dipakai compose untuk variabel `${...}`.

| Variabel | Isi | Rahasia? |
|---|---|---|
| `PANTAU_INTERNAL_SECRET` | String acak panjang. Boleh sama dengan yang di `server/.env` lokal | ya |
| `PANTAU_MAP_CENTER` | `lat,lng,zoom` pusat peta, atau kosong | tidak |
| `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN`, `FIREBASE_WEB_PROJECT_ID`, `FIREBASE_WEB_APP_ID` | Sama dengan lokal | tidak (ikut ke browser) |
| `TURNSTILE_SITE_KEY` | Site key widget Cloudflare Turnstile untuk form login akun. Kosong = tanpa Turnstile | tidak (ikut ke browser) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Isi file kunci service account dalam **satu baris** | ya |
| `CLOUDFLARE_TUNNEL_TOKEN` | Token tunnel yang mengarahkan `pantau.mismail.my.id` ke `http://web:8080` | ya |
| `LOCAL_PORT` | `8088` (pintu LAN, kualitas Utama dan WebRTC). Ganti kalau port itu sudah dipakai di server | tidak |
| `WEBRTC_HOSTS` | `192.168.100.127` (IP LAN server Dokploy). Tambahkan IP NetBird server bila ada, dipisah koma | tidak |
| `TELEGRAM_API_ID`, `TELEGRAM_API_HASH` | Sama dengan lokal | ya |
| `CAM1_*` … `CAM5_*` | Hanya dibaca saat `cameras.json` belum ada. **Tidak perlu** bila volume data lama dipindahkan | ya (berisi sandi RTSP) |

Membuat JSON satu baris dari file kunci (di PC yang menyimpan filenya, hasilnya langsung ke clipboard, tidak tampil di layar):

```powershell
(Get-Content server\secrets\firebase-service-account.json -Raw | ConvertFrom-Json | ConvertTo-Json -Compress -Depth 10) | Set-Clipboard
```

Lalu tempel sebagai nilai `FIREBASE_SERVICE_ACCOUNT_JSON=`.

Jangan lupa di **Firebase Console → Authentication → Settings → Authorized domains**, tambahkan `pantau.mismail.my.id`. Tanpa itu, login dengan akun di domain publik ditolak Firebase.

## 4. Coba

1. Push perubahan kecil ke `main`.
2. Repo → tab **Actions** → run **CI/CD**: tiga job hijau (frontend, backend, deploy).
3. Dokploy → service → tab **Deployments**: muncul deploy baru.
4. Buka `https://pantau.mismail.my.id`.

Deploy juga bisa dipicu manual dari tab Actions → **CI/CD → Run workflow**.

## Kalau gagal

| Gejala | Penyebab |
|---|---|
| Job deploy: `Secret DOKPLOY_URL belum diisi` | Secret belum dibuat, atau dibuat di luar environment `production` |
| Job deploy: HTTP 401/403 | API key salah/kedaluwarsa, atau Cloudflare Access menolak (cek service token dan policy) |
| Job deploy: HTTP 404 atau galat composeId | `DOKPLOY_COMPOSE_ID` salah |
| Job deploy hijau tapi situs tidak berubah | Lihat log di tab Deployments Dokploy; biasanya build image gagal |
| Login gagal di domain publik | `pantau.mismail.my.id` belum masuk Authorized domains Firebase |
