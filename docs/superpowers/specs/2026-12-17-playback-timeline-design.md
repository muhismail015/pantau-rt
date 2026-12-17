# Playback ala NVR: garis waktu, putar otomatis, kalender terbuka

Status: disetujui pemilik (2026-12-17), pilihan "lanjut otomatis ke kejadian berikutnya".

## Maksud

Halaman Playback sekarang berupa daftar kejadian dan dialog video. Pemilik ingin rasanya seperti aplikasi NVR:
garis waktu 24 jam yang bisa diklik atau digeser dan langsung memutar, popup bila satu titik berisi banyak
kejadian, dan kalender tanggal yang langsung terlihat tanpa diklik.

Fakta data yang membentuk desain: rekaman Telegram adalah klip pendek per kejadian (2–5 detik), bukan rekaman
terus-menerus, dan padat (sekitar 40 kejadian per jam di Musholla depan). URL media bertanda tangan berlaku
sekitar 15 menit.

## Tujuan

- Pemutar besar di halaman (bukan dialog). Kejadian dengan video diputar; kejadian tanpa video menampilkan fotonya
  selama 3 detik.
- Selesai satu kejadian, lanjut otomatis ke kejadian berikutnya secara kronologis (lebih baru) di hari yang sama.
  Di kejadian terakhir hari itu pemutar berhenti. Tombol sebelumnya / berikutnya / jeda tersedia.
- Garis waktu 0–24 jam di bawah pemutar:
  - setiap kejadian adalah garis tipis; daerah padat terlihat lebih tebal;
  - penanda posisi menunjukkan kejadian yang sedang diputar; bisa diseret, dan saat dilepas melompat ke kejadian
    terdekat lalu memutarnya;
  - klik di garis waktu: bila dalam jangkauan klik (setara 1 menit pada perbesaran saat itu, minimal 12 px) ada
    lebih dari 3 kejadian, muncul popup daftar (gambar mini, jam, jenis); kalau 1–3, langsung putar yang terdekat;
  - perbesaran lewat tombol + / − (24 jam, 6 jam, 1 jam), garis waktu bisa digeser mendatar saat diperbesar.
- Kalender bulanan selalu terlihat di samping pemutar pada layar lebar. Di HP berupa satu baris tanggal bulan itu
  yang bisa digeser, otomatis menggulir ke tanggal terpilih. Tanggal yang punya rekaman diberi titik. Tanggal di
  masa depan tidak bisa dipilih. Panah bulan sebelumnya / berikutnya.
- Daftar kejadian yang sekarang tetap ada di bawah garis waktu (cadangan untuk keyboard dan pembaca layar); klik
  baris memutar kejadian itu di pemutar.

## Bukan tujuan

- Rekaman terus-menerus atau menggabungkan klip jadi satu video.
- Cubit dua jari untuk perbesaran (keputusanku: tombol + / − dulu; cubit menyusul bila diminta).
- Lanjut otomatis melewati tengah malam ke hari berikutnya.

## Aturan

- URL kedaluwarsa: bila media gagal dimuat, halaman memuat ulang data hari itu sekali lalu mencoba kejadian yang
  sama lagi. Bila tetap gagal, tampil pesan galat dengan "Coba lagi" dan "Lewati".
- Garis waktu memakai zona waktu server (`config.timezone`).
- Kamera terkunci tetap mengikuti izin yang sama di endpoint baru.
- Hanya satu media dimuat pada satu waktu (server membatasi 3 unduhan bersamaan); gambar mini di garis waktu tidak
  dimuat kecuali di popup dan daftar.

## Pendekatan

1. **Pemutar + garis waktu buatan sendiri di React (dipilih).** Garis waktu digambar sebagai elemen DOM berposisi
   persentase; sesuai komponen dan tema yang sudah ada, tanpa pustaka baru.
2. Pustaka timeline (vis-timeline dsb.): berat, gaya sulit disamakan dengan tema, berlebihan untuk satu baris.
3. Canvas: cepat untuk ribuan penanda, tapi aksesibilitas dan uji lebih sulit. Jumlah kejadian per hari (ratusan
   sampai ribuan) masih aman untuk DOM bila penanda digabung per piksel.

## Bagian server

`GET /api/recordings/days?camera=<id>&month=YYYY-MM` → `{"camera", "month", "days": ["2026-12-01", ...]}`:
tanggal dalam bulan itu (zona waktu server) yang punya setidaknya satu kejadian. 404 "Kamera tidak ditemukan"
dengan aturan izin yang sama seperti `/api/recordings`; 422 "Bulan tidak valid"; kamera belum dipetakan →
`days: []`.

## Diserahkan ke pelaksana

Tata letak persis, ukuran penanda, animasi penanda posisi, teks tombol (mengikuti antislop mode during).
