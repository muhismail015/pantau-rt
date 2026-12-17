# Peta: cari lokasi dan koordinat saat atur titik

Disetujui pemilik 2026-12-17 ("oke sesuai, lanjut kerjakan").

## Maksud
Admin tidak perlu menggeser dan memperbesar peta untuk menemukan rumahnya sendiri. Saat "Atur titik" aktif, admin bisa mencari nama tempat, menempel koordinat atau link Google Maps, atau memakai lokasi HP-nya, lalu peta langsung ke sana.

## Yang dibangun
- Panel "Cari lokasi" di bawah daftar "Pilih kamera" (hanya saat Atur titik, hanya admin).
- Satu kolom: koordinat (`-6.2345, 106.8123` atau dipisah spasi) atau link Google Maps panjang (`!3d..!4d..`, `@lat,lng`, `q=`/`query=`/`ll=`) langsung memindah peta; teks lain dicari ke Nominatim (OpenStreetMap), `countrycodes=id`, condong ke area peta, maksimal 5 hasil, hanya saat tombol Cari ditekan (kebijakan Nominatim: tanpa autocomplete, maks 1 permintaan/detik).
- Link pendek `maps.app.goo.gl` / `goo.gl/maps`: pesan "Buka link-nya dulu, lalu salin koordinat dari Google Maps". Server tidak menghubungi Google.
- Hasil pencarian, koordinat, lokasi saya, dan klik peta semuanya menaruh **titik sementara** (bisa diseret), peta terbang ke sana (zoom 18). Simpan lewat tombol "Simpan titik di sini" untuk kamera yang dipilih; "Batal" membuang titik sementara.
- "Pakai lokasi saya" hanya tampil bila browser punya geolocation dan halaman aman (HTTPS/localhost).
- Titik yang sudah tersimpan tetap bisa diseret dan langsung tersimpan seperti sekarang.

## Bukan tujuan
Autocomplete saat mengetik; geocoding lewat server; format derajat-menit-detik; membuka link pendek Google.

## Pendekatan
1. **Nominatim langsung dari browser** (dipilih): gratis, tanpa kunci, peta sudah memakai ubin OSM dari browser; data kampung/gang terbatas, jadi titik sementara yang bisa diseret menutup kekurangannya.
2. Proxy lewat server: bisa cache dan User-Agent sendiri, tapi menambah endpoint untuk 1 admin yang jarang mencari.
3. Google Places: data paling lengkap, tapi butuh kunci API dan billing.

## Keputusan pembangun
- Pengurai lokasi murni di `src/lib/geo.ts` (teruji tanpa jaringan); panel di `src/pages/app/peta/CariLokasi.tsx`.
- Bila Nominatim gagal/tidak terjangkau: pesan "Pencarian tidak bisa dihubungi. Coba lagi, atau tempel koordinat dari Google Maps."
