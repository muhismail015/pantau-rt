# Fase 3 Pantau: login Firebase, peran, dan halaman Kelola

Tanggal: 2026-12-17. Menurunkan `design.md` §5, §6.2 (Kelola), §7, dan §10 butir 3. Kalau ada yang bertentangan, dokumen ini yang berlaku untuk fase 3, dan `design.md` diperbarui mengikutinya.

## Maksud

Pemilik ingin keluarganya (sekitar 3 orang) bisa memantau kamera rumah dari luar. Warga tetap hanya melihat kamera yang dibuka untuk umum. Pemilik juga ingin mengelola kamera dan akun dari dashboard, bukan lewat file atau terminal.

Ukuran keberhasilan:
- Anggota keluarga masuk dengan username dan password, lalu melihat kamera yang diizinkan untuknya, termasuk kamera rumah.
- Pengunjung tanpa akun tetap tidak bisa membuka kamera rumah dengan cara apa pun: daftar, gambar diam, HLS, WebRTC, atau main stream.
- Pemilik bisa menambah kamera baru dan membukanya untuk umum, tanpa menyentuh `.env`.

## Tujuan

1. Login username dan password (Firebase Auth). Akun dibuat admin; tidak ada pendaftaran sendiri.
2. Dua peran:
   - `admin`: semua kamera, Kelola kamera, Kelola user, atur titik.
   - `user`: hanya kamera di `allowedCameraIds` miliknya.
3. Semua akses dicek di server: daftar kamera, gambar diam, stream (hook auth MediaMTX), dan endpoint kelola.
4. Halaman Kelola:
   - **Kamera:** tambah (dengan "Tes koneksi"), ubah, hapus, saklar publik, saklar kunci privat (melepas kunci minta konfirmasi), transcode sub.
   - **User:** buat, ganti password, nonaktifkan dan aktifkan, hapus, peran, centang kamera.
5. Main stream (resolusi penuh) untuk akun yang login, **hanya lewat pintu lokal**. Lewat domain publik semua orang mendapat sub-stream.
6. Atur titik menjadi khusus admin, dari pintu mana pun.

## Bukan tujuan

- Pendaftaran mandiri, lupa password lewat email, login Google, atau 2FA. Admin yang mengganti password.
- Izin per jam, log audit, atau notifikasi.
- Playback dan Telegram (fase 4).
- Mengubah data kamera ke Firestore. Kamera tetap di `data/cameras.json`.
- Login saat internet rumah mati (keputusan pemilik, 2026-12-17). Login dan pembaruan token butuh internet. Saat internet mati, kamera rumah tidak bisa dibuka lewat Pantau; Frigate di jaringan lokal menjadi cadangannya.

## Anti-tujuan (gagal walau "jalan")

- Password RTSP keluar dari server, termasuk ke Firestore, ke browser, atau ke log.
- Kamera rumah bisa dibuka tanpa login karena satu jalur lupa dicek (misalnya gambar diam atau main stream).
- Token login tertulis di URL yang tercatat log (nginx atau Cloudflare) untuk browser yang bisa memakai header.
- Admin terkunci dari sistemnya sendiri (admin terakhir terhapus atau diturunkan).
- Halaman publik menjadi lebih berat karena SDK Firebase.

## Batasan

- Firebase paket gratis (Spark): Auth dan Firestore. Tidak memakai Cloud Functions.
- Server tetap mini PC di rumah. Upload internet rumah terbatas, jadi main stream tidak lewat Cloudflare.
- Kredensial service account Firebase adalah rahasia, diperlakukan seperti `server/.env`. **[keputusan builder]** Ada dua cara memasangnya, dan api memakai yang tersedia:
  - **env `FIREBASE_SERVICE_ACCOUNT_JSON`** berisi isi file JSON. Cara ini dipakai di Dokploy (tab Environment), karena bind mount relatif ke clone repo hilang setiap deploy;
  - **file** yang ditunjuk `GOOGLE_APPLICATION_CREDENTIALS`, untuk lokal: `server/secrets/firebase-service-account.json` (folder `server/secrets/` masuk `.gitignore`), di-mount read-only.
- **Tanpa kredensial, api tetap jalan dalam mode publik saja.** Log mencatat satu peringatan, `/api/config` mengembalikan `firebase: null` (tombol login "Belum tersedia"), endpoint admin menjawab `503`, dan token yang dikirim ditolak `401`. Tujuannya supaya kamera publik tetap tampil walau Firebase salah pasang.
- Konfigurasi web Firebase (apiKey, authDomain, projectId, appId) bukan rahasia. Nilainya disajikan server lewat `/api/config` dari env `FIREBASE_WEB_*`, jadi tidak perlu build ulang frontend saat project Firebase diganti.
- Frontend tidak membaca Firestore. Firestore rules menolak semua akses dari klien (`firestore.rules` di repo). Server memakai Admin SDK yang melewati rules.

## Pendekatan yang dipertimbangkan

| | Pendekatan | Untung | Rugi |
|---|---|---|---|
| **Dipilih** | **ID token Firebase dikirim ke API dan MediaMTX lewat header `Authorization: Bearer`.** API memverifikasi token (Admin SDK) dan membaca profil user di Firestore. Hook MediaMTX menerima token yang sama. | Satu jenis kredensial di semua jalur. Token tidak masuk URL. Sudah dicek di MediaMTX 1.22: token dari header Bearer diteruskan ke hook (`"token"`) untuk HLS dan WHEP. | hls.js harus menambah header di setiap permintaan (`xhrSetup`). Pemutar HLS bawaan Safari lama tidak bisa memakai header, jadi perlu cadangan lewat query. |
| | Server menerbitkan "tiket stream" sendiri (HMAC, berlaku pendek) per kamera | Hook tidak perlu memverifikasi JWT Firebase. Tiket bisa ditaruh di URL. | Satu jenis kredensial lagi, plus endpoint penerbit. Tiket di URL tercatat log. |
| | Cookie sesi dari API, lalu nginx atau hook membaca cookie | Tidak perlu header khusus di pemutar | MediaMTX tidak meneruskan cookie ke hook, jadi perlu `auth_request` di nginx dan CSRF. Lebih banyak bagian yang bergerak. |

Pilihan ini keputusan builder: pemilik menyerahkan cara pembuatannya.

## Desain

### Akun dan data

- Firebase Auth memakai email sintetis `<username>@pantau.local`. User tidak pernah melihat email ini.
- Aturan username: `^[a-z0-9][a-z0-9._-]{2,31}$`, disimpan huruf kecil. Password minimal 8 karakter.
- Firestore `users/{uid}` berisi `username`, `role` (`admin` atau `user`), `allowedCameraIds` (array id kamera), `disabled` (bool), dan `createdAt`.
- **Admin pertama** dibuat dari terminal container api dengan `python -m pantau.users create-admin <username>`. Password diminta lewat prompt, tidak lewat argumen supaya tidak tersimpan di riwayat shell. Perintah yang sama bisa mereset password admin yang lupa.
- Menonaktifkan user mengisi `disabled: true` di Firestore dan mematikan akun di Firebase Auth (`disabled=True`). Menghapus user menghapus keduanya.
- Pengaman admin terakhir: API menolak menghapus, menonaktifkan, atau menurunkan admin terakhir yang masih aktif. Admin juga tidak bisa menonaktifkan atau menghapus dirinya sendiri.
- Id kamera yang tidak dikenal di `allowedCameraIds` diabaikan. Menghapus kamera juga membersihkan id itu dari semua user.

### Identitas di server

- Setiap permintaan API boleh membawa `Authorization: Bearer <ID token>`. Token diverifikasi dengan `firebase_admin.auth.verify_id_token`, tanpa `check_revoked` supaya tidak ada panggilan jaringan per permintaan.
- Profil user dibaca dari Firestore dan di-cache 30 detik per uid.
- Hasil verifikasi:
  - token tidak ada → **publik**;
  - token tidak valid atau kedaluwarsa → `401` (frontend memperbarui token lalu mencoba sekali lagi);
  - profil tidak ada atau `disabled` → `403` "Akun ini dinonaktifkan".
- Satu fungsi akses dipakai semua jalur: `can_view(viewer, camera, variant)`.
  - Publik: hanya `sub`, dan hanya kamera `visible_to_public()`.
  - User: kamera publik, ditambah kamera di `allowedCameraIds`; varian `sub`, dan `main` kalau lewat pintu lokal.
  - Admin: semua kamera, `sub` dan `main`.
  - Akun internal ffmpeg tetap seperti sekarang, hanya dari loopback.
- **Main stream hanya lewat pintu lokal:** server nginx publik (8080) menolak `^/stream/[^/]+/main/` dengan `403`. `/webrtc/` di pintu publik sudah `404`. Hook tidak tahu pintu masuknya (MediaMTX tidak meneruskan header nginx), jadi batasan ini ditegakkan di nginx.
- **Hook MediaMTX** (`POST /api/mediamtx/auth`): token diambil dari field `token`. Kalau kosong, diambil dari `token=` di field `query` (cadangan untuk HLS bawaan Safari). Hasil verifikasi token di hook di-cache 60 detik per token, karena HLS bisa memanggil hook berkali-kali.
- `location = /api/mediamtx/auth` di nginx menjawab `404` di kedua pintu, karena MediaMTX memanggil `api:8000` langsung, bukan lewat nginx. Ini menutup catatan minor dari fase 1.

### API

Endpoint yang sudah ada berubah mengikuti viewer:

- **`GET /api/config`** menambah:
  - `firebase` (konfigurasi web atau `null` kalau env belum diisi; dengan `null` tombol login tetap "Belum tersedia");
  - `viewer`: `null` untuk publik, atau `{username, role}`.
- **`GET /api/cameras`** mengembalikan kamera yang boleh dilihat viewer. Field tambahan:
  - `hlsMain` dan `whepMain`: hanya kalau viewer login dan pintunya lokal, selain itu `null`;
  - `snapshot`: URL gambar diam. Untuk kamera non-publik URL-nya ditandatangani (`?exp=&sig=`, HMAC dengan `PANTAU_INTERNAL_SECRET`, berlaku 15 menit), karena `<img>` tidak bisa membawa header;
  - `isPublic` dan `lockedPrivate`: hanya untuk admin.
- **`GET /api/cameras/{id}/snapshot.jpg`:** kamera publik dibuka bebas. Kamera lain butuh tanda tangan yang valid dan belum kedaluwarsa. Kalau tidak boleh: `404`, sama seperti sekarang, supaya keberadaan kamera tidak bocor.
- **`PATCH /api/cameras/{id}/location`:** khusus admin (`403` untuk selain admin). Syarat pintu lokal dihapus.

Endpoint baru, khusus admin (`403` untuk selain admin, `401` tanpa token):

- **`GET /api/admin/cameras`:** semua kamera. URL RTSP hanya dalam bentuk tersamar (`mask_rtsp`). Ditambah status online.
- **`POST /api/admin/cameras`:**
  - isi: `name`, `mainUrl`, `subUrl?`, `transcodeSub?`;
  - id dibuat dari nama (slug, diberi akhiran angka kalau bentrok);
  - kamera baru selalu **privat dan tidak terkunci**.
- **`PATCH /api/admin/cameras/{id}`:**
  - field yang bisa diubah: `name`, `mainUrl`, `subUrl`, `transcodeSub`, `isPublic`, `lockedPrivate`;
  - URL yang kosong atau tidak dikirim berarti tidak diubah. **[keputusan builder]** `subUrl: null` menghapus URL sub, sehingga sub-stream memakai URL utama atau transcode. Alasannya, URL sub hasil salin dari Frigate ternyata 1080p (`docs/kamera-probe.md`), jadi menghapusnya adalah tindakan admin yang wajar;
  - melepas kunci wajib menyertakan `confirmUnlock: true`;
  - menjadikan publik saat terkunci ditolak dengan pesan jelas.
- **`DELETE /api/admin/cameras/{id}`:** menghapus kamera, gambar diamnya, dan id-nya dari izin semua user.
- **`POST /api/admin/cameras/test`:**
  - isi: `mainUrl`, atau `id` untuk menguji URL yang tersimpan;
  - mengembalikan `{reachable, codec, width, height, playable, message}`;
  - memakai fungsi probe yang sudah ada, dengan batas waktu 10 detik;
  - pesan error disamarkan dengan `scrub_rtsp`.
- **`GET /api/admin/users`, `POST /api/admin/users`** (isi: `username`, `password`, `role`, `allowedCameraIds`).
- **`PATCH /api/admin/users/{uid}`:** `password?`, `role?`, `allowedCameraIds?`, `disabled?`.
- **`DELETE /api/admin/users/{uid}`.**
- Setiap perubahan kamera langsung memicu sinkron ke MediaMTX, tanpa menunggu siklus 30 detik.

### Frontend

- **SDK Firebase hanya untuk Auth, dimuat lazy.** Halaman publik tidak mengunduhnya. SDK dimuat kalau:
  - user menekan "Masuk dengan akun", atau
  - ada tanda sesi tersimpan di `localStorage` (`pantau.session=1`, diisi saat login dan dihapus saat logout).
- **Form login di halaman awal**, terbuka di tempat saat menekan "Masuk dengan akun". Isinya:
  - kolom "Username" dan "Password", tombol "Masuk", dan tombol "Batal";
  - error sesuai penyebab: "Username atau password salah", "Akun ini dinonaktifkan", "Terlalu banyak percobaan, coba lagi beberapa menit lagi", "Tidak bisa menghubungi server login".
  - Setelah berhasil, user diarahkan ke `/app`.
- **Header dashboard:**
  - label "Mode publik" diganti nama user, ditambah "(admin)" untuk admin;
  - "Keluar" melakukan logout Firebase, menghapus tanda sesi, lalu kembali ke `/`.
- **Menu "Kelola"** hanya muncul untuk admin (`/app/kelola`). Rute itu menampilkan "Halaman ini khusus admin" untuk selain admin. Server tetap menolak walau halamannya dibuka.
- **Klien API** menambah header Bearer saat login. Kalau dijawab `401`, token diperbarui (`getIdToken(true)`) lalu dicoba sekali lagi. Kalau masih gagal, sesi dianggap habis: logout dan tampil "Sesi berakhir, silakan masuk lagi".
- **Pemutar:**
  - hls.js memakai `xhrSetup` untuk header Bearer, dengan token terbaru di setiap permintaan;
  - pemutar HLS bawaan (Safari tanpa MSE) memakai `?token=` di URL;
  - WHEP memakai header Bearer.
- **Layar besar (dialog Live):** untuk user yang login di pintu lokal, ada pilihan kualitas "Sub" dan "Utama", default "Utama". Pengunjung publik dan pintu publik tidak melihat pilihan ini.
- **Peta:** tombol "Atur titik" untuk admin saja.
- **Kelola** memakai tab "Kamera" dan "User", dengan pola tabel/daftar yang tenang. Dial dashboard tetap ENERGY 1 / RHYTHM 1 / MOTION 1.
  - **Kamera:** daftar berisi nama, status, publik, kunci, dan transcode. Tombol "Tambah kamera" membuka form: nama, URL utama, URL sub (opsional), centang transcode, tombol "Tes koneksi" yang menampilkan codec, resolusi, dan bisa-tidaknya diputar browser, lalu "Simpan".
  - **Ubah kamera:** URL tersimpan tampil tersamar, dan kolom URL kosong berarti tidak diubah. Ada centang "Hapus URL sub" untuk mengosongkan URL sub. Saklar publik nonaktif selama terkunci, disertai penjelasan "Lepas kunci privat dulu". Melepas kunci memakai dialog konfirmasi dengan nama kamera.
  - **Hapus kamera:** dialog konfirmasi yang menyebut efeknya (hilang dari izin user).
  - **User:** daftar berisi username, peran, status, dan jumlah kamera. Form buat dan ubah berisi peran, centang kamera (untuk admin tertulis "Admin melihat semua kamera"), dan password baru (kosong berarti tidak diubah). Ada tombol nonaktifkan/aktifkan dan hapus dengan konfirmasi.
- Semua tampilan data punya keadaan memuat, kosong, dan error, dengan teks Indonesia mengikuti antislop.

### Teks UI yang dikunci

"Masuk dengan akun", "Username", "Password", "Masuk", "Batal", "Keluar", "Kelola", "Kamera", "User", "Tambah kamera", "Tes koneksi", "Simpan", "Hapus kamera", "Lepas kunci privat", "Buat user", "Nonaktifkan", "Aktifkan", "Hapus user", "Utama", "Sub", dan pesan error di bagian Frontend.

## Diserahkan ke builder

- Struktur modul server (misalnya `pantau/identity.py`, `pantau/users.py`, `pantau/admin_api.py`) dan bentuk fake untuk tes. Tes tidak boleh memanggil Firebase sungguhan: verifikasi token dan Firestore disuntikkan sebagai antarmuka.
- Bentuk tanda tangan URL gambar diam, selama memakai HMAC dan kedaluwarsa.
- Tata letak detail halaman Kelola, selama mengikuti dial dashboard dan aturan antislop.
- Urutan tugas, asalkan setiap tugas bisa dites sendiri.

## Langkah pemilik (tidak bisa dikerjakan builder)

1. Buat project Firebase, aktifkan Authentication (Email/Password) dan Firestore (mode production, region `asia-southeast2` Jakarta).
2. Daftarkan web app. Salin konfigurasinya ke `server/.env` (`FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN`, `FIREBASE_WEB_PROJECT_ID`, `FIREBASE_WEB_APP_ID`).
3. Buat kunci service account (Project settings, Service accounts), lalu simpan ke `server/secrets/firebase-service-account.json`.
4. Pasang `firestore.rules` (tolak semua) lewat konsol.
5. Jalankan `create-admin` sekali.
