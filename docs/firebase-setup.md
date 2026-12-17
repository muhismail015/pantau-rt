# Memasang login Firebase untuk Pantau

Langkah ini dikerjakan sekali oleh pemilik. Tanpa langkah ini Pantau tetap jalan, tapi hanya menampilkan kamera publik.

## 1. Buat project Firebase

1. Buka https://console.firebase.google.com, klik **Add project**. Google Analytics tidak perlu.
2. Menu **Build > Authentication > Get started**, tab **Sign-in method**, aktifkan **Email/Password**. Opsi "Email link" biarkan mati.
3. Menu **Build > Firestore Database > Create database**. Pilih lokasi `asia-southeast2 (Jakarta)` dan mode **production**.

Username di Pantau disimpan sebagai email `<username>@pantau.local`. Email itu tidak pernah dipakai untuk mengirim apa pun.

## 2. Daftarkan web app

1. **Project settings** (ikon roda gigi) > **General** > **Your apps** > ikon `</>`. Beri nama `pantau`, Firebase Hosting tidak perlu.
2. Salin nilai dari `firebaseConfig` ke `server/.env`:

```
FIREBASE_WEB_API_KEY=<apiKey>
FIREBASE_WEB_AUTH_DOMAIN=<authDomain>
FIREBASE_WEB_PROJECT_ID=<projectId>
FIREBASE_WEB_APP_ID=<appId>
```

Nilai ini memang dikirim ke browser dan bukan rahasia.

## 3. Buat kunci service account (rahasia)

1. **Project settings > Service accounts > Generate new private key**.
2. Simpan file yang terunduh sebagai `server/secrets/firebase-service-account.json`. Folder ini diabaikan git dan tidak ikut ke image Docker.
3. Di Dokploy: isi variabel `FIREBASE_SERVICE_ACCOUNT_JSON` dengan isi file itu dalam satu baris.

Jangan kirim file ini lewat chat, jangan di-commit, jangan ditempel di issue. Kalau bocor, hapus kuncinya di halaman yang sama lalu buat yang baru.

## 4. Kunci Firestore

**Firestore Database > Rules**, ganti isinya dengan isi `server/firestore.rules`, lalu **Publish**. Aturan ini menolak semua akses dari browser. Server Pantau tetap bisa membaca karena memakai service account.

## 5. Buat admin pertama

```
cd server
docker compose -p pantau up -d --build
docker compose -p pantau exec api python -m pantau.users create-admin <username>
```

Perintah ini meminta password dua kali (minimal 8 karakter). Kalau username sudah ada, perintah yang sama mengganti passwordnya dan menjadikannya admin aktif lagi. Pakai ini kalau admin lupa password.

Setelah itu masuk di halaman awal Pantau dengan **Masuk dengan akun**, lalu buat akun keluarga lain dari menu **Kelola > User**.
