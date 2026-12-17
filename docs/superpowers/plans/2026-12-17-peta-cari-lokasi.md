# Peta cari lokasi Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax. Tanpa commit (pemilik belum mengizinkan).

**Goal:** Saat atur titik, admin bisa cari tempat, tempel koordinat/link Google Maps, atau pakai lokasi HP; hasilnya titik sementara yang disimpan lewat satu tombol.

**Architecture:** Pengurai murni + pemanggil Nominatim di `src/lib/geo.ts`; panel `CariLokasi` mengelola input dan hasil; `Peta` memegang state titik sementara dan menerbangkan peta lewat komponen `FlyTo` (useMap).

**Tech Stack:** React 19, react-leaflet, vitest + testing-library.

**Spec:** `docs/superpowers/specs/2026-12-17-peta-cari-lokasi-design.md`

## Global Constraints
- Copy bahasa Indonesia, tanpa em dash; antislop mode during.
- Nominatim: `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=id&limit=5&accept-language=id&q=...` (+ `viewbox` dari batas peta, `bounded=0`); hanya saat submit.
- Koordinat dibulatkan 6 desimal saat disimpan (perilaku lama).
- Tap target ≥ 44px, label terlihat untuk input.

## Review Focus
- Koordinat terbalik atau di luar rentang (`106.8, -6.2`, `200, 10`): pesan "Koordinat tidak valid", peta tidak pindah. Tes di Task 1.
- Teks yang mengandung angka tapi bukan koordinat ("Jl. Melati 12"): dicari sebagai teks. Tes di Task 1.
- Tanpa kamera dipilih: titik sementara tetap bisa dibuat, tombol simpan meminta pilih kamera dulu. Tes di Task 3.
- Nominatim gagal atau 0 hasil: pesan jelas, bukan diam. Tes di Task 2.
- Ganti kamera atau keluar dari Atur titik: titik sementara dibuang. Tes di Task 3.

---

### Task 1: Pengurai lokasi
**Files:** Create `src/lib/geo.ts`, `src/lib/geo.test.ts`
**Produces:** `type LatLng = { lat: number; lng: number }`; `type ParsedLocation = { kind: 'coords'; pos: LatLng } | { kind: 'shortlink' } | { kind: 'invalid' } | { kind: 'text'; query: string } | { kind: 'empty' }`; `parseLocation(input: string): ParsedLocation`.
- [ ] Tes: `-6.2345, 106.8123` dan `-6.2345 106.8123` → coords; `https://www.google.com/maps/place/X/@-6.20,106.80,17z/data=!3d-6.2345!4d106.8123` → `!3d/!4d` menang; `https://maps.google.com/?q=-6.1,106.7` → coords; `@-6.2,106.8,17z` saja → coords; `https://maps.app.goo.gl/abc` dan `goo.gl/maps/x` → shortlink; `106.8, -6.2`?? (lat 106.8 di luar rentang) → invalid; `200, 10` → invalid; `Jl. Melati 12` → text; `   ` → empty.
- [ ] Jalankan `bunx vitest run src/lib/geo.test.ts` → FAIL (modul belum ada); implementasi; → PASS.

### Task 2: Pencarian Nominatim
**Files:** Modify `src/lib/geo.ts`, `src/lib/geo.test.ts`
**Produces:** `type Place = { name: string; detail: string; pos: LatLng }`; `searchPlaces(query: string, near?: { south: number; west: number; north: number; east: number }, signal?: AbortSignal): Promise<Place[]>`; melempar `GeoSearchError` bila jaringan gagal atau HTTP bukan 2xx.
- [ ] Tes (fetch di-stub): URL memuat `countrycodes=id`, `limit=5`, `q=` ter-encode, `viewbox=west,north,east,south`; hasil dipetakan (`name` = bagian pertama `display_name`, `detail` = sisanya, `pos` dari `lat`/`lon` string); HTTP 503 → GeoSearchError; fetch melempar → GeoSearchError.
- [ ] FAIL → implementasi → PASS.

### Task 3: Panel cari dan titik sementara di Peta
**Files:** Create `src/pages/app/peta/CariLokasi.tsx`; Modify `src/pages/app/Peta.tsx`, `src/pages/app/Peta.test.tsx`
**Consumes:** `parseLocation`, `searchPlaces`, `GeoSearchError`.
- [ ] Tes Peta (react-leaflet di-mock, tambah `useMap`): klik peta setelah pilih kamera **tidak** langsung menyimpan, muncul tombol "Simpan titik di sini"; klik → `setCameraLocation(id, {lat,lng})`; tempel `-6.2345, 106.8123` + Cari → tombol simpan menyimpan koordinat itu; teks → daftar hasil (fetch di-stub), klik hasil → titik sementara; 0 hasil → "Tidak ada hasil untuk ..."; gagal → pesan pencarian tidak bisa dihubungi; shortlink → pesan buka link; tanpa kamera dipilih → tombol "Pilih kamera dulu" disabled; ganti kamera/Selesai atur titik → titik sementara hilang; "Pakai lokasi saya" tidak tampil tanpa `isSecureContext`.
- [ ] Ubah tes lama "pilih kamera lalu klik peta menyimpan titik" menjadi alur dua langkah.
- [ ] FAIL → implementasi → PASS; `bun run test`, `bun run lint`, `bun run build` hijau.

### Task 4: Uji di browser dan Delivery Gate
- [ ] Bangun ulang container web; agent-browser 1440 dan 360: cari teks nyata, tempel koordinat, seret titik sementara, simpan, batal; tanpa overflow 360.
- [ ] Antislop Delivery Gate (scoped) untuk panel baru, cek kontras pasangan warna baru.
