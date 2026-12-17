# Fase 4: Playback rekaman dari Telegram

Status: draf untuk disetujui pemilik. Melengkapi `design.md` §9 dan menggantikan bagian "Masih terbuka" di sana.

## 1. Maksud

Bot Python milik pemilik (terpisah dari Pantau, tidak diubah) mengirim setiap kejadian deteksi Frigate ke satu grup Telegram: foto saat kejadian mulai, lalu video klip saat kejadian selesai. Selama ini rekaman hanya bisa dilihat dengan menggulir grup. Fase 4 membuat rekaman itu bisa dicari per kamera dan tanggal lalu diputar dari website Pantau, termasuk riwayat lama di grup, dengan aturan akses yang sama seperti live.

Siapa yang memakai:
- Publik (tanpa login): rekaman kamera publik saja.
- User keluarga: kamera publik + kamera izinnya.
- Admin: semua kamera, plus status pemindai dan pemetaan topik.

## 2. Tujuan, bukan tujuan, anti-tujuan

**Tujuan**
- Halaman Playback: pilih kamera dan tanggal, lihat daftar kejadian (foto + video), putar video dengan seek.
- Riwayat grup yang sudah ada ikut terbaca (pemindaian awal sekali), pesan baru tercatat otomatis.
- Ringkasan menampilkan jumlah kejadian hari ini dan 7 hari terakhir, dan 5 foto terbaru (dari kamera yang boleh dilihat).

**Bukan tujuan**
- Mengubah bot Python, mengirim pesan ke Telegram, atau menghapus pesan.
- Menyimpan semua video di server. Video tetap di Telegram; server hanya menyimpan cache kecil.
- Filter per jenis objek, pencarian teks, notifikasi.

**Anti-tujuan (gagal walau berfungsi)**
- Rekaman kamera rumah (`lockedPrivate`) bisa dibuka publik lewat cara apa pun: daftar, URL langsung, tebakan ID pesan.
- Sesi Telegram, API hash, atau isi chat lain akun itu bocor ke git, log, browser, atau respons API.
- Pemindai membuat akun Telegram terkena pembatasan karena permintaan berlebihan.

## 3. Fakta dari bot yang ada (sumber: kode bot yang dibagikan pemilik, 2026-12-17)

- Satu grup (`CHAT_ID`), berbentuk forum dengan **topik per kamera** (`message_thread_id`). Default bot: topik 2 = mushola_depan, 3 = mushola_dalam, 4 = rumah_gerbang, 5 = rumah_depan, 6 = rumah_samping. Nama Frigate berbeda ejaan dengan id Pantau (`mushola_depan` vs `musholla-depan`).
- Foto: caption `🚨📸 Peringatan: Terdeteksi {label} di {camera}!`, dikirim saat event `new`.
- Video: caption `🎥 Rekaman Video: Event {label} di {camera}`, dikirim 8 sampai sekitar 60 detik setelah event `end`, ukuran maksimal 50 MB.
- Antrean bot bisa membuang media lama saat penuh, jadi foto tanpa video atau sebaliknya memang bisa terjadi.
- Grup bernama "CCTV Rumah" sudah berbentuk forum sejak awal: topik Musholla Depan, Musholla Dalam, Rumah Gerbang, Rumah Pintu, Rumah Ruang Tamu, dan General (General hanya berisi pesan sistem). Nama topik **tidak sama** dengan default bot dan daftar kamera Pantau (ada "Rumah Pintu" dan "Rumah Ruang Tamu"). (tangkapan layar pemilik, 2026-12-17)
- Riwayat beberapa bulan; topik Musholla Depan saja sekitar 119 ribu pesan, jadi total riwayat berukuran ratusan ribu pesan. Pemindaian awal bisa memakan waktu berjam-jam karena batas kecepatan Telegram; ini wajar dan ditampilkan sebagai progres.
- Pesan lama mungkin memakai format caption lain; pemindai tidak boleh bergantung pada caption untuk menentukan kamera.

## 4. Keputusan pemilik

- **Sumber:** grup Telegram, dibaca dengan **akun Telegram biasa lewat Telethon**, memakai **nomor baru khusus** yang sudah diundang ke grup (bukan nomor utama). (design.md §9, dikonfirmasi 2026-12-17)
- **Katalog:** **SQLite** di volume data server (`/data`), bukan Firestore. Katalog adalah salinan yang bisa dibangun ulang dengan memindai ulang grup. (2026-12-17)
- Video dan foto tetap di Telegram.

## 5. Pendekatan

| | Pendekatan | Untung | Rugi | Status |
|---|---|---|---|---|
| Pembaca | Telethon dengan akun user | Riwayat lama terbaca, file sampai 2 GB, bot tidak diubah | Sesi = akses penuh akun itu, harus dijaga | **dipilih** (design.md §9) |
| | Bot mencatat sendiri | Tanpa akun tambahan | Riwayat lama tidak terjangkau, unduhan bot maksimal 20 MB, harus mengubah bot | ditolak |
| Katalog | SQLite di `/data` | Tanpa pengaturan, cepat, tanpa kuota | Hilang bersama volume (bisa dipindai ulang) | **dipilih** |
| | Firestore | Selamat walau volume hilang | Butuh index gabungan, kuota baca, jalur kode tambahan | ditolak |
| Media | Ambil dari Telegram saat diputar, simpan di cache disk terbatas | Hemat disk, sesuai "rekaman tetap di Telegram" | Putaran pertama menunggu unduhan beberapa detik | **dipilih** |
| | Unduh semua media di muka | Putar instan | Disk penuh, banyak permintaan ke Telegram | ditolak |

## 6. Pemasangan oleh pemilik (sekali)

1. Buka https://my.telegram.org dengan **nomor baru**, menu *API development tools*, buat aplikasi (nama bebas, misalnya "Pantau"). Catat **api_id** dan **api_hash**.
2. Isi `server/.env`: `TELEGRAM_API_ID` dan `TELEGRAM_API_HASH` (rahasia), lalu buat ulang container api.
3. Jalankan di terminal:
   ```
   docker compose -p pantau exec api python -m pantau.telegram login
   ```
   - Ketik nomor baru (format +62...).
   - Telegram mengirim **kode ke aplikasi Telegram** nomor itu (bukan SMS kalau nomor itu sudah login di HP). Ketik kodenya.
   - Kalau akun memakai verifikasi dua langkah, ketik password-nya.
   - Perintah menampilkan daftar grup yang diikuti akun itu, pemilik memilih grup bot dengan nomor urut.
   - Sesi tersimpan di `/data/telegram.session` (izin file 600), pilihan grup di `/data/telegram.json`. Tidak ada yang dicetak selain nama grup.
4. Pemindai mulai sendiri (tanpa restart). Status terlihat di Kelola → Rekaman.

`python -m pantau.telegram logout` menghapus sesi (dan mengeluarkan sesi itu dari Telegram).

## 7. Perilaku

### 7.1 Pemindai (di dalam proses `api`)
- Jalan sebagai tugas latar di lifespan FastAPI bila sesi dan grup sudah ada; tanpa sesi, Playback menampilkan "Rekaman belum disambungkan" dan sisa Pantau berjalan normal.
- **Pemindaian riwayat:** membaca pesan **dari yang terbaru mundur ke yang terlama**, supaya rekaman hari ini dan minggu ini muncul dulu. Titik lanjut (ID pesan terlama yang sudah terbaca) disimpan di SQLite, sehingga restart tidak mengulang dari awal. Pesan yang lebih baru dari awal pemindaian ditangani jalur pesan baru di bawah. *(keputusan pembangun)* Telethon menangani `FloodWait` dengan menunggu; pemindai tidak memaksa.
- **Pesan baru:** dicatat dari event pesan baru; setelah tersambung ulang, pemindai menyusul dari ID pesan terbaru yang tercatat.
- **Ganti grup:** bila login ulang memilih grup lain, katalog dan cache dikosongkan lalu dipindai ulang. Katalog menyimpan ID grup dan tanda tangan URL memuat ID grup, jadi URL lama tidak bisa membuka media grup baru. *(keputusan pembangun)*
- **Pesan dihapus di grup:** catatannya ikut dihapus (bila Telegram mengirim event hapus).
- Yang dicatat: hanya pesan berisi **foto atau video** yang **dikirim oleh akun bot** (pengirim bertanda bot di Telegram). Foto yang dikirim anggota keluarga ke topik kamera publik tidak pernah tercatat, jadi tidak bisa tampil ke publik. Pesan lain diabaikan. *(keputusan pembangun: aman bawaan)*
- Per pesan disimpan: `message_id`, `topic_id` (topik forum; `null` untuk topik General), `kind` (`photo`/`video`), `taken_at` (waktu pesan, UTC), `label` (diambil dari caption bila cocok pola §3, selain itu `null`), `size`, `duration`/`width`/`height` untuk video, `caption` mentah.
- **Kamera tidak disimpan di catatan.** Kamera ditentukan saat dibaca dari pemetaan topik (§7.2), sehingga mengubah pemetaan langsung berlaku untuk riwayat lama.

### 7.2 Pemetaan topik ke kamera
- Pemindai membaca daftar topik grup beserta namanya.
- Form Kelola → Kamera mendapat pilihan **"Topik Telegram"** berisi nama topik grup (opsional, satu topik hanya untuk satu kamera). Tidak ada pengisian otomatis dari default bot, karena nama dan isi topik di grup sudah berbeda dari default itu; admin memilih sendiri.
- Pesan dari topik yang tidak dipetakan **tidak pernah tampil** kepada siapa pun di Playback. Kelola → Rekaman menampilkan daftar topik tak dikenal beserta jumlah pesannya supaya admin bisa memetakan.

### 7.3 Kejadian (pasangan foto dan video)
- Untuk satu kamera, sebuah **video** dipasangkan dengan **foto** terdekat sebelumnya dari kamera yang sama bila foto itu dikirim sebelum video dan jarak dari foto ke **awal klip** (waktu video dikurangi durasinya) ≤ 3 menit, sehingga kejadian panjang (mobil berhenti lama di gerbang) tetap berpasangan *(keputusan pembangun)* dan label keduanya sama (atau salah satunya `null`), dan foto itu belum dipasangkan.
- Hasilnya satu kejadian: waktu = waktu foto (atau video bila tanpa foto), label, foto (opsional), video (opsional).
- Pasangan dihitung saat daftar diminta, bukan disimpan.

### 7.4 Batas hari
- Tanggal mengikuti zona waktu `PANTAU_TIMEZONE` (default `Asia/Jakarta`).

### 7.5 Media
- Foto dan video diambil dari Telegram saat diminta, disimpan di cache `/data/recordings-cache`, batas total `PANTAU_RECORDING_CACHE_MB` (default 2048). Bila penuh, file yang paling lama tidak diakses dibuang.
- Video dilayani dengan dukungan HTTP Range (seek). Selama unduhan pertama, permintaan menunggu sampai file lengkap (video bot ≤ 50 MB), lalu dilayani dari cache. Dua permintaan bersamaan untuk file yang sama hanya memicu satu unduhan.
- Foto juga dipakai sebagai gambar kecil di daftar.

## 8. Akses dan keamanan

- Setiap catatan dinilai dengan `can_view(viewer, camera, "sub")` setelah topiknya dipetakan ke kamera. Catatan tanpa kamera = tidak terlihat.
- URL foto dan video memakai **tanda tangan** seperti gambar diam (HMAC atas `recording:<chat_id>:<message_id>:<exp>`, berlaku 10 sampai 15 menit), karena `<img>` dan `<video>` tidak bisa mengirim header Authorization. API hanya menerbitkan URL bila viewer boleh melihat kameranya. Saat URL dipakai, API mengecek lagi bahwa kamera catatan itu masih ada; bila kamera itu sudah tidak publik, URL bertanda tangan tetap berlaku sampai kedaluwarsa (sama dengan gambar diam).
- ID pesan Telegram tidak cukup untuk membuka media tanpa tanda tangan yang sah.
- `TELEGRAM_API_HASH` dan file sesi tidak pernah dicetak ke log atau respons. Log hanya mencatat jumlah dan status.
- Endpoint rekaman tersedia di kedua pintu (lokal dan publik), sama dengan aturan live sub-stream.

## 9. Tampilan

### 9.1 Playback (`/app/playback`), menu baru di antara Live dan Kelola
```
Playback
[ Kamera: Musholla depan  v ]  [ ‹ ]  [ 17-12-2026 ]  [ › ]

12 kejadian
┌──────────┐ 14:02:11  orang          [ Putar ]
│  foto    │
└──────────┘
┌──────────┐ 13:47:30  mobil          (tanpa video)
...
```
- Pilihan kamera hanya berisi kamera yang boleh dilihat. Kamera dan tanggal tersimpan di URL (`?kamera=...&tanggal=YYYY-MM-DD`).
- Daftar terbaru di atas. Label diterjemahkan: person→orang, car→mobil, motorcycle→motor, bicycle→sepeda, cat→kucing, dog→anjing, bird→burung; label lain apa adanya; tanpa label → "gerakan".
- Klik foto: foto besar. **Putar:** dialog dengan `<video controls>` dan label OSD kamera + jam (motif identitas). Saat video sedang diambil dari Telegram: "Mengambil video dari Telegram...".
- Keadaan: memuat; kosong ("Belum ada rekaman di tanggal ini"); error; pemindaian masih berjalan ("Riwayat grup sedang dipindai, rekaman lama muncul bertahap"); belum disambungkan.

### 9.2 Ringkasan
- Kartu jumlah kejadian hari ini dan 7 hari terakhir (kamera yang boleh dilihat), dan 5 foto terbaru yang bisa diklik ke Playback pada kamera dan tanggal itu. Tidak tampil sama sekali sebelum pemindai tersambung.

### 9.3 Kelola → tab baru "Rekaman" (admin)
- Status: belum disambungkan / memindai riwayat (jumlah pesan tercatat dan tanggal terlama yang sudah terbaca) / terbaru / error dengan pesan yang bisa dipahami.
- Grup yang tersambung (nama).
- Topik yang belum dipetakan (nama topik) beserta jumlah pesannya.
- Jumlah media yang dilewati karena bukan dikirim bot, supaya ketahuan kalau aturan pengirim salah.
- Petunjuk perintah login bila belum disambungkan.

## 10. Hal yang diserahkan ke pembangun
- Versi Telethon, skema tabel dan index SQLite, cara menyimpan titik lanjut.
- Bentuk endpoint API (selama aturan §8 terpenuhi) dan pembagian file kode.
- Cara mengunci unduhan ganda dan menghitung ukuran cache.
- Tata letak rinci halaman, mengikuti design.md §8 dan antislop.
