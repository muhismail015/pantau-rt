# Pindah ke PC server lain

Panduan ini untuk memindahkan Pantau dari PC server lama ke PC baru tanpa kehilangan pengaturan.

## Apa saja yang perlu dibawa

Pantau menyimpan data di tiga tempat. Ketiganya harus ikut pindah.

| Apa | Di mana | Isinya | Masuk git? |
|---|---|---|---|
| Kode | folder repo `preview-cctv` | program Pantau | ya, setelah di-commit |
| Rahasia | `server/.env` dan folder `server/secrets/` | password internal, kunci Firebase, token Cloudflare, nanti juga API Telegram | **tidak** |
| Data | volume Docker `pantau_pantau-data` | daftar kamera beserta URL RTSP-nya (`cameras.json`), gambar diam terakhir (`snapshots/`), sesi login Telegram (`telegram.session`, `telegram.json`), katalog rekaman (`recordings.db`), dan cache video (`recordings-cache/`) | **tidak** |

**Volume Docker** adalah folder penyimpanan yang dikelola Docker di disk PC server, terpisah dari container. Isinya tetap ada walau container dimatikan, dibangun ulang, atau PC di-reboot. Isinya baru hilang kalau volume dihapus (misalnya `docker compose down -v`) atau disk diformat. Volume tidak ikut terbawa kalau hanya menyalin folder repo, jadi perlu di-backup sendiri seperti di bawah.

Folder `recordings-cache/` hanya salinan sementara video dari Telegram (bisa sampai 2 GB). Boleh tidak ikut dibackup: cukup hapus dulu sebelum backup dengan `docker compose -p pantau exec api rm -rf /data/recordings-cache`, nanti terisi lagi saat video diputar.

Rahasia dan isi volume sama sensitifnya dengan password. `telegram.session` sama dengan akses penuh ke akun Telegram nomor khusus itu. Pindahkan lewat flashdisk atau kabel LAN, jangan lewat chat atau penyimpanan awan.

## Di PC lama

Jalankan dari folder `server`.

1. Matikan Pantau supaya data tidak berubah saat di-backup:
   ```
   docker compose -p pantau stop
   ```
2. Backup volume data ke file `pantau-data.tgz` di folder `server`:
   - PowerShell (Windows):
     ```
     docker run --rm -v pantau_pantau-data:/data -v "${PWD}:/backup" alpine tar czf /backup/pantau-data.tgz -C /data .
     ```
   - Linux:
     ```
     docker run --rm -v pantau_pantau-data:/data -v "$PWD:/backup" alpine tar czf /backup/pantau-data.tgz -C /data .
     ```
3. Salin ke flashdisk:
   - folder repo (kalau belum di-commit ke git, salin seluruh folder `preview-cctv`),
   - `server/.env`,
   - folder `server/secrets/`,
   - `server/pantau-data.tgz`.

## Di PC baru

1. Pasang Docker (Docker Desktop di Windows, atau Docker Engine di Linux).
2. Taruh folder repo, lalu kembalikan `server/.env` dan `server/secrets/` ke tempatnya.
3. Pulihkan volume dari folder `server`:
   - PowerShell:
     ```
     docker volume create pantau_pantau-data
     docker run --rm -v pantau_pantau-data:/data -v "${PWD}:/backup" alpine tar xzf /backup/pantau-data.tgz -C /data
     ```
   - Linux: sama, ganti `${PWD}` dengan `$PWD`.
4. Sesuaikan `server/.env`:
   - `WEBRTC_HOSTS` diisi IP LAN PC baru (dan IP NetBird kalau ada).
   - Nilai lain tetap.
5. Jalankan:
   ```
   docker compose -p pantau up -d --build web api mediamtx
   ```
   Untuk deploy dengan Cloudflare Tunnel, tambahkan `cloudflared` di akhir perintah.
6. Cek:
   - `http://localhost:8088` terbuka dan kamera menyala. PC baru harus satu jaringan dengan kamera (192.168.100.x).
   - Login dengan akun admin berhasil. Akun user ada di Firebase, jadi tidak perlu dipindah.

## Setelah berhasil

- **Jangan jalankan PC lama dan baru bersamaan.** Keduanya akan berebut kamera, dan nanti sesi Telegram yang sama dipakai dua tempat bisa diputus Telegram.
- Di PC lama, hapus rahasia dan datanya:
  ```
  docker compose -p pantau down -v
  ```
  Lalu hapus `server/.env`, `server/secrets/`, dan `pantau-data.tgz` dari PC lama dan flashdisk.

## Pindah ke server Dokploy (192.168.100.127)

Di Dokploy, kode dan rahasia tidak perlu disalin: kode ditarik dari GitHub dan rahasia diisi di tab Environment (lihat [ci-cd.md](ci-cd.md)). Yang dipindah hanya volume data.

### 1. Di PC lama (PowerShell, dari folder `server`)

```
docker compose -p pantau stop
docker run --rm -v pantau_pantau-data:/data alpine rm -rf /data/recordings-cache
docker run --rm -v pantau_pantau-data:/data -v "${PWD}:/backup" alpine tar czf /backup/pantau-data.tgz -C /data .
scp pantau-data.tgz <user-ssh>@192.168.100.127:/tmp/
```

Baris kedua membuang cache video (bisa sampai 2 GB); nanti terisi lagi sendiri. `scp` sudah ada di Windows 10/11 dan berjalan lewat LAN, jadi file tidak lewat internet.

### 2. Di Dokploy

Deploy service Compose sekali sampai jalan (ini membuat volume kosongnya), lalu klik **Stop**.

### 3. Di server (SSH ke 192.168.100.127)

```
docker volume ls | grep pantau-data
```

Nama volumenya berawalan nama aplikasi Dokploy, misalnya `pantau-rt-a1b2c3_pantau-data`. Pakai nama itu di perintah berikut:

```
docker run --rm -v <nama-volume>:/data -v /tmp:/backup alpine sh -c "rm -rf /data/* && tar xzf /backup/pantau-data.tgz -C /data"
rm /tmp/pantau-data.tgz
```

Perintah pertama mengganti isi volume baru dengan data lama; pemilik file (pengguna `pantau` di container) ikut terbawa. Perintah kedua menghapus salinan backup, karena isinya termasuk sesi Telegram.

### 4. Nyalakan lagi

Klik **Deploy** di Dokploy. Di log container `api` harus muncul `Tersambung ke grup Telegram`, dan kamera di Kelola sama seperti di PC lama.

Biarkan stack di PC lama tetap mati. Satu sesi Telegram yang dipakai dua mesin sekaligus bisa diputus Telegram, dan login ulang butuh kode dari aplikasi Telegram.

## Kalau backup volume hilang

Pantau tetap bisa dipulihkan, hanya lebih lama:
- **Daftar kamera** diisi ulang lewat Kelola → Kamera. Di instalasi yang benar-benar baru, kamera dari `CAM1_...` di `.env` juga dimuat otomatis sekali.
- **Titik peta** diatur ulang lewat Peta → Atur titik.
- **Sesi Telegram** perlu login ulang sekali dengan kode dari aplikasi Telegram (lihat README, bagian Menyambungkan Telegram).
- **Katalog rekaman** dibangun ulang otomatis dengan memindai ulang grup. Video dan fotonya sendiri tidak pernah hilang karena tersimpan di Telegram.
