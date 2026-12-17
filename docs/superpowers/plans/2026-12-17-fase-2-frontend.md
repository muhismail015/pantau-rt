# Fase 2: Frontend Tanpa Login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Warga bisa membuka Pantau, masuk sebagai publik, melihat status, peta, dan live kamera musholla; pemilik bisa menaruh titik kamera di peta dari jaringan lokal.

**Architecture:** React SPA (Vite) yang hanya bicara ke `api` lewat `/api`, memutar video dari `/stream` (HLS, hls.js) atau `/webrtc` (WHEP, hanya pintu lokal). `api` menambah `/api/config` (pintu masuk + pusat peta) dan `PATCH /api/cameras/{id}/location` (khusus pintu lokal). Image `web` membangun frontend dengan bun lalu menyajikannya dengan nginx yang sama dari fase 1.

**Tech Stack:** React 19, TypeScript, Vite, Tailwind CSS 4, bun; react-router 7; leaflet + react-leaflet 5; hls.js; @fontsource-variable/plus-jakarta-sans, @fontsource/ibm-plex-mono; @phosphor-icons/react; vitest + @testing-library/react + jsdom; backend tetap FastAPI (fase 1).

**Spec:** `design.md` (§5, §6, §7, §8, §10 fase 2). Baca juga `agent.md` dan aturan antislop di `.claude/skills/antislop*/SKILL.md` (mode **during**).

## Global Constraints

- Teks UI Bahasa Indonesia, tanpa em dash, tanpa CTA generik, tanpa buzzword (antislop R-02, R-15, R-16).
- Label tetap dari spec: "Masuk sebagai publik", "Masuk dengan akun", "Mode publik", "Putar semua", "Hentikan semua", "Tonton live", "Atur titik", "Belum ada titik".
- Palet (§8): halaman awal `#F4EFE6` kapur, `#B4532A` terakota, `#2F4A3A` hijau tua; dashboard `#121820` latar, `#1B2430` permukaan, `#E8E4DA` teks; aksen tunggal `#F2A93B` (status live/aktif, fokus, kerucut cahaya). Nilai boleh digeser sedikit agar lolos WCAG AA; catat perubahan di `design.md` §8.
- Huruf: Plus Jakarta Sans (UI/judul), IBM Plex Mono hanya untuk label OSD. Di-host sendiri lewat @fontsource (tanpa CDN pihak ketiga).
- Halaman awal terang, dashboard gelap, tanpa toggle tema (R-21, alasan di §8).
- Tidak ada angka karangan (R-17); bagian tanpa data asli tidak ditampilkan. Playback (fase 4) dan login (fase 3) tidak muncul sebagai menu (R-24). Tombol "Masuk dengan akun" tampil nonaktif dengan label "Belum tersedia" dan `// TODO fase 3`.
- Setiap tampilan data punya keadaan memuat, kosong, dan error yang menyebut penyebab dan langkah berikutnya (R-27).
- Semua kontrol bisa dipakai dengan keyboard, fokus terlihat, `cursor: pointer`, nama aksesibel (R-32, R-39). Target sentuh minimal 44px, tanpa overflow horizontal di 360px (R-03).
- Animasi berhenti di `prefers-reduced-motion: reduce`; animasi lebih dari 5 detik punya tombol jeda (R-39).
- Live default: klik dulu baru diputar. Stream berhenti saat tile keluar layar atau tab disembunyikan.
- Frontend tidak pernah menerima URL RTSP; hanya memakai field dari `/api/cameras`.
- Commit hanya kalau pemilik meminta (belum).

## Review Focus

- Kamera offline atau stream gagal dimulai (sumber on-demand butuh waktu, 401 sesaat saat api restart). Diharapkan: tile menampilkan error yang jelas dengan tombol "Coba lagi", tidak macet di "Menyambung" (tes di Task 5).
- Banyak tile diputar lalu halaman di-scroll atau tab ditinggal. Diharapkan: stream yang tak terlihat dihentikan, sumber daya dilepas (tes di Task 5).
- Pengunjung lewat domain publik mencoba atur titik (memanggil PATCH langsung). Diharapkan: 403 dari server, tombol tidak tampil (tes di Task 1 dan 9).
- Belum ada satu pun koordinat kamera. Diharapkan: peta tetap tampil di pusat bawaan dan daftar "Belum ada titik" berisi kamera itu (tes di Task 9).
- API tidak terjangkau saat membuka dashboard. Diharapkan: pesan error dengan tombol muat ulang, bukan layar kosong (tes di Task 4 dan 7).

---

## File Structure

```
server/api/pantau/main.py              + /api/config, PATCH /api/cameras/{id}/location
server/api/tests/test_app.py           + tes endpoint baru
server/web/Dockerfile                  multi-stage: bun build -> nginx
server/web/nginx.conf                  + location / SPA fallback
server/docker-compose.yml              web build context = root repo
.dockerignore                          node_modules, .venv, server/.env, server/data, .superpowers, .git
index.html                             lang="id", title "Pantau", favicon
vite.config.ts                         + proxy dev ke http://127.0.0.1:8088, + vitest
public/logo.svg, public/favicon.svg, public/icon-192.png, public/icon-512.png
scripts/render-icons.ts                SVG -> PNG (dev, @resvg/resvg-js)
src/main.tsx                           router
src/index.css                          Tailwind 4 + @theme token palet/huruf + base (cursor, fokus)
src/lib/api.ts                         tipe + fetch
src/lib/useApi.ts                      useConfig, useCameras (polling)
src/lib/players.ts                     startWhep, startHls, startPlayer
src/components/Logo.tsx
src/components/OsdLabel.tsx
src/components/CameraPlayer.tsx
src/components/StateMessage.tsx        loading/empty/error seragam
src/pages/Landing.tsx
src/pages/landing/Alley3D.tsx + alley3d.css
src/pages/app/AppShell.tsx
src/pages/app/Ringkasan.tsx
src/pages/app/Live.tsx
src/pages/app/Peta.tsx
src/pages/NotFound.tsx
src/**/*.test.ts(x)
```

Dihapus: `src/App.tsx`, `src/App.css`, `src/assets/*`, `public/icons.svg` (sisa template Vite).

---

### Task 1: Endpoint config dan atur titik (backend)

**Files:**
- Modify: `server/api/pantau/main.py`, `server/api/tests/test_app.py`, `server/.env.example` (+ `PANTAU_MAP_CENTER=` dengan komentar format `lat,lng,zoom`)

**Interfaces:**
- Produces:
  - `GET /api/config` mengembalikan `{"entry": "public" | "local", "map": {"lat": float, "lng": float, "zoom": int}}`. `entry` dari header `X-Pantau-Entry` (nilai selain `local` dianggap `public`). `map` dari env `PANTAU_MAP_CENTER` berformat `lat,lng,zoom`, default `-2.5,118,5`. Format salah: pakai default dan log peringatan.
  - `PATCH /api/cameras/{id}/location` dengan body `{"lat": number|null, "lng": number|null}`: 403 `{"detail": "Atur titik hanya bisa dari jaringan lokal"}` kalau entry bukan `local`; 404 kalau kamera tidak ada atau tidak publik (fase 2 hanya kamera publik); 422 kalau hanya salah satu yang null atau di luar rentang; 200 dengan objek kamera yang sama bentuknya dengan item `/api/cameras`.
  - `Settings.map_center: tuple[float, float, int]`.

- [ ] **Step 1: Tulis tes yang gagal**

```python
def test_config_entry_from_header(client):
    assert client.get("/api/config").json()["entry"] == "public"
    assert client.get("/api/config", headers={"X-Pantau-Entry": "local"}).json()["entry"] == "local"
    assert client.get("/api/config", headers={"X-Pantau-Entry": "admin"}).json()["entry"] == "public"
    assert client.get("/api/config").json()["map"] == {"lat": -2.5, "lng": 118.0, "zoom": 5}

def test_map_center_from_env():
    assert Settings.from_env({"PANTAU_MAP_CENTER": "-6.2,106.8,17"}).map_center == (-6.2, 106.8, 17)
    assert Settings.from_env({"PANTAU_MAP_CENTER": "ngawur"}).map_center == (-2.5, 118.0, 5)

def test_location_requires_local_entry(client):
    r = client.patch("/api/cameras/musholla-depan/location", json={"lat": -6.2, "lng": 106.8})
    assert r.status_code == 403

def test_location_set_and_clear(client):
    h = {"X-Pantau-Entry": "local"}
    r = client.patch("/api/cameras/musholla-depan/location", json={"lat": -6.2, "lng": 106.8}, headers=h)
    assert r.status_code == 200 and (r.json()["lat"], r.json()["lng"]) == (-6.2, 106.8)
    assert client.get("/api/cameras").json()[0]["lat"] == -6.2
    r = client.patch("/api/cameras/musholla-depan/location", json={"lat": None, "lng": None}, headers=h)
    assert r.json()["lat"] is None

def test_location_rejects_private_and_bad_input(client):
    h = {"X-Pantau-Entry": "local"}
    assert client.patch("/api/cameras/rumah-depan/location", json={"lat": 1, "lng": 1}, headers=h).status_code == 404
    assert client.patch("/api/cameras/musholla-depan/location", json={"lat": 1, "lng": None}, headers=h).status_code == 422
    assert client.patch("/api/cameras/musholla-depan/location", json={"lat": 91, "lng": 1}, headers=h).status_code == 422
```

- [ ] **Step 2: Jalankan, pastikan gagal** — Run: `cd server/api && .venv/Scripts/python -m pytest tests/test_app.py -q` — Expected: 5 FAIL baru.
- [ ] **Step 3: Implementasi di `pantau/main.py`** — model body pydantic `LocationBody(lat: float | None, lng: float | None)` dengan validator "keduanya null atau keduanya angka"; simpan lewat `store.update(id, CameraPatch(lat=..., lng=...))`; ubah `CameraStoreError` jadi 422. Ekstrak pembentuk JSON kamera publik ke fungsi `_public_camera(c) -> dict` yang dipakai `/api/cameras` dan endpoint ini.
- [ ] **Step 4: Jalankan seluruh tes** — Expected: semua PASS.

---

### Task 2: Fondasi frontend

**Files:**
- Modify: `package.json`, `vite.config.ts`, `index.html`, `src/main.tsx`, `src/index.css`, `tsconfig.app.json` (types vitest)
- Create: `src/pages/NotFound.tsx`, `src/components/StateMessage.tsx`, `src/test/setup.ts`, `src/components/StateMessage.test.tsx`
- Delete: sisa template Vite (lihat File Structure)

**Interfaces:**
- Produces:
  - Rute: `/` (Landing), `/app` (AppShell: index Ringkasan, `peta`, `live`), `*` NotFound. Komponen halaman dimuat dengan `React.lazy` supaya Leaflet hanya diunduh di halaman peta.
  - Token Tailwind (`@theme`): `--color-kapur`, `--color-terakota`, `--color-hijau`, `--color-malam`, `--color-permukaan`, `--color-teks`, `--color-lampu`; `--font-sans` (Plus Jakarta Sans Variable), `--font-osd` (IBM Plex Mono).
  - Base CSS: `cursor: pointer` untuk kontrol aktif, `not-allowed` untuk disabled; `:focus-visible` outline 2px `--color-lampu` offset 2px.
  - `StateMessage({kind: "loading" | "empty" | "error", title: string, detail?: string, action?: {label: string, onClick: () => void}})`.

- [ ] **Step 1: Pasang dependensi** — Run: `bun add react-router leaflet react-leaflet hls.js @fontsource-variable/plus-jakarta-sans @fontsource/ibm-plex-mono @phosphor-icons/react && bun add -d vitest jsdom @testing-library/react @testing-library/user-event @testing-library/jest-dom @types/leaflet @resvg/resvg-js` — Expected: sukses. Tambah script `"test": "vitest run"`.
- [ ] **Step 2: Konfigurasi** — `vite.config.ts`: `server.proxy` untuk `/api`, `/stream`, `/webrtc` ke `http://127.0.0.1:8088` (pintu lokal compose fase 1); blok `test: { environment: "jsdom", setupFiles: "src/test/setup.ts" }`. `index.html`: `lang="id"`, `<title>Pantau</title>`, `<meta name="description">`, `<meta name="theme-color" content="#121820">`, favicon SVG + `apple-touch-icon` 192.
- [ ] **Step 3: Tulis tes yang gagal** — `StateMessage.test.tsx`: `error` dengan action merender tombol bernama label itu dan memanggil `onClick` saat diklik; `loading` punya `role="status"`; `error` punya `role="alert"`.
- [ ] **Step 4: Jalankan, pastikan gagal** — Run: `bun run test` — Expected: FAIL.
- [ ] **Step 5: Implementasi** router di `main.tsx`, token di `index.css`, `StateMessage`, `NotFound` (teks "Halaman ini tidak ada" + tautan ke `/`).
- [ ] **Step 6: Verifikasi** — Run: `bun run test && bun run build && bun run lint` — Expected: PASS, build sukses, lint bersih.

---

### Task 3: Logo dan ikon

**Files:**
- Create: `public/logo.svg`, `public/favicon.svg`, `src/components/Logo.tsx`, `scripts/render-icons.ts`, `public/icon-192.png`, `public/icon-512.png`

**Interfaces:**
- Produces: `Logo({variant: "light" | "dark", withWordmark?: boolean, className?: string})` (SVG inline, `role="img"`, `aria-label="Pantau"`).

Konsep (§8): kepala kamera CCTV yang siluet atasnya adalah atap pelana rumah, lensa berwarna aksen `#F2A93B`, wordmark "Pantau" dalam Plus Jakarta Sans tebal. Dua warna utama: terakota/hijau di varian terang, kapur di varian gelap. Favicon: simbol saja, terbaca di 16px.

- [ ] **Step 1: Gambar `public/logo.svg` dan `public/favicon.svg`** (viewBox persegi untuk simbol; path manual, tanpa teks di favicon).
- [ ] **Step 2: Render PNG** — `scripts/render-icons.ts` membaca `favicon.svg`, menulis `icon-192.png` dan `icon-512.png` dengan latar `#121820`. Run: `bun scripts/render-icons.ts` — Expected: dua file PNG ada.
- [ ] **Step 3: GERBANG PEMILIK (R-23)** — tampilkan logo (render PNG) ke pemilik dan tanya: dipakai, diubah, atau ganti konsep. **Jangan lanjut ke Task 6 sebelum dijawab**; Task 4-5 boleh berjalan sambil menunggu.
- [ ] **Step 4: Implementasi `Logo.tsx`** dari SVG yang disetujui.

---

### Task 4: Klien API dan hook data

**Files:**
- Create: `src/lib/api.ts`, `src/lib/useApi.ts`, `src/lib/api.test.ts`, `src/lib/useApi.test.tsx`

**Interfaces:**
- Produces:
  - `type Camera = { id: string; name: string; lat: number | null; lng: number | null; online: boolean | null; snapshotAt: string | null; hls: string; whep: string }`
  - `type AppConfig = { entry: "public" | "local"; map: { lat: number; lng: number; zoom: number } }`
  - `class ApiError extends Error { status: number }` (status 0 = jaringan gagal)
  - `getConfig(): Promise<AppConfig>`, `getCameras(): Promise<Camera[]>`, `setCameraLocation(id: string, pos: { lat: number; lng: number } | null): Promise<Camera>`
  - `snapshotUrl(c: Camera): string | null` = `/api/cameras/${id}/snapshot.jpg?t=${encodeURIComponent(snapshotAt)}` atau `null`
  - `type Loadable<T> = { state: "loading" } | { state: "error"; error: ApiError } | { state: "ready"; data: T }`
  - `useConfig(): Loadable<AppConfig>`; `useCameras(intervalMs = 30000): Loadable<Camera[]> & { reload(): void; replace(c: Camera): void }`. Polling berhenti saat tab tersembunyi dan langsung memuat ulang saat tab terlihat lagi. Saat polling gagal setelah pernah `ready`, data lama dipertahankan (state tetap `ready`) supaya layar tidak berkedip.

- [ ] **Step 1: Tulis tes yang gagal** (mock `fetch`)
  - `getCameras` mengembalikan array; status 500 melempar `ApiError` dengan `status === 500`; `fetch` reject melempar `ApiError` dengan `status === 0`.
  - `setCameraLocation("a", null)` mengirim `PATCH /api/cameras/a/location` body `{"lat":null,"lng":null}`; 403 melempar `ApiError` dengan pesan `detail` dari server.
  - `snapshotUrl` `null` kalau `snapshotAt` null.
  - `useCameras`: awalnya `loading`, lalu `ready`; fetch pertama gagal memberi `error`; `reload()` setelah error kembali `ready`; gagal setelah `ready` tetap `ready` dengan data lama.
- [ ] **Step 2: Jalankan, pastikan gagal** — Run: `bun run test src/lib` — Expected: FAIL.
- [ ] **Step 3: Implementasi** `api.ts` dan `useApi.ts`.
- [ ] **Step 4: Jalankan, pastikan lolos** — Expected: PASS.

---

### Task 5: Pemutar dan tile kamera

**Files:**
- Create: `src/lib/players.ts`, `src/components/CameraPlayer.tsx`, `src/components/OsdLabel.tsx`, `src/components/CameraPlayer.test.tsx`, `src/lib/players.test.ts`

**Interfaces:**
- Consumes: `Camera`, `snapshotUrl`, `AppConfig["entry"]` (Task 4)
- Produces:
  - `type Stop = () => void`
  - `startWhep(url: string, video: HTMLVideoElement): Promise<Stop>`: `RTCPeerConnection` recvonly video, POST offer `application/sdp` ke `url`, set answer, `video.srcObject` = stream; stop menutup PC dan mengirim `DELETE` ke header `Location` kalau ada. Gagal (HTTP bukan 201, timeout 10 detik tanpa track) melempar Error.
  - `startHls(url: string, video: HTMLVideoElement): Promise<Stop>`: hls.js kalau `Hls.isSupported()`, selain itu `video.src = url` (Safari). Selesai saat event `loadeddata`; error fatal atau timeout 20 detik melempar Error.
  - `startPlayer(entry: "public" | "local", cam: Camera, video: HTMLVideoElement): Promise<Stop>`: `local` mencoba WHEP lalu jatuh ke HLS; `public` langsung HLS.
  - `OsdLabel({ name: string, time?: Date })`: teks `NAMA KAMERA  DD-MM-YYYY HH:MM:SS` (mono, uppercase nama) di kotak gelap transparan; jam berdetik tiap detik hanya saat `time` dikirim.
  - `CameraPlayer({ camera, entry, autoPlay, onExpand?, size?: "tile" | "large" })`: keadaan `idle` (snapshot atau placeholder + tombol putar bernama "Putar <nama>"), `connecting` ("Menyambung ke kamera"), `playing` (video `muted playsInline`, OSD dengan jam), `error` ("Kamera tidak bisa diputar" + "Coba lagi"), `offline` (kalau `camera.online === false`: "Kamera sedang mati", tombol putar tetap ada). Rasio 16:9 tetap (`aspect-ratio`). Stop saat unmount, saat tile keluar viewport (IntersectionObserver, threshold 0), dan saat `document.hidden`; kembali `idle` (bukan otomatis putar lagi, kecuali `autoPlay`).

- [ ] **Step 1: Tulis tes yang gagal** (`startPlayer` di-mock lewat `vi.mock("../lib/players")`)
  - idle menampilkan tombol "Putar Musholla depan"; klik memanggil `startPlayer("public", cam, video)` dan menampilkan "Menyambung ke kamera", lalu OSD nama saat resolve.
  - `startPlayer` reject menampilkan "Kamera tidak bisa diputar"; "Coba lagi" memanggil ulang.
  - unmount saat `playing` memanggil `Stop`.
  - IntersectionObserver melaporkan tidak terlihat saat `playing`: `Stop` dipanggil dan kembali idle.
  - `autoPlay` memulai tanpa klik.
  - `players.test.ts`: `startPlayer("local", ...)` memanggil HLS kalau WHEP gagal; `startPlayer("public", ...)` tidak pernah memanggil WHEP.
- [ ] **Step 2: Jalankan, pastikan gagal** — Expected: FAIL.
- [ ] **Step 3: Implementasi.**
- [ ] **Step 4: Jalankan, pastikan lolos** — Expected: PASS.

---

### Task 6: Halaman awal dengan miniatur gang 3D

**Files:**
- Create: `src/pages/Landing.tsx`, `src/pages/landing/Alley3D.tsx`, `src/pages/landing/alley3d.css`, `src/pages/Landing.test.tsx`

**Interfaces:**
- Consumes: `Logo` (Task 3)
- Produces: rute `/`.

Isi (§6.1): kiri miniatur gang murni CSS 3D (`transform-style: preserve-3d`, perspektif): deretan rumah beratap terakota, musholla berkubah hijau, tiang lampu jalan, kamera CCTV di tiang yang menyapu pelan dengan kerucut cahaya `#F2A93B` semi transparan. Kanan: Logo, satu judul (H1) dan satu kalimat penjelas tentang apa yang bisa dilihat (kamera musholla, live dan lokasi), tombol utama "Masuk sebagai publik" (ke `/app`), tombol "Masuk dengan akun" nonaktif dengan label "Belum tersedia". Mobile (<768px): gang jadi pita setinggi ~38vh di atas, pilihan masuk terlihat tanpa scroll di 360x640.

Gerak (MOTION 3, §8): kamera menyapu (sekitar 8 detik bolak-balik), kerucut cahaya ikut; satu kali masuk adegan saat dimuat. Tombol "Jeda animasi"/"Lanjutkan animasi" (`aria-pressed`). `prefers-reduced-motion`: tanpa gerak, kamera diam menghadap gang. Adegan `aria-hidden="true"` (dekoratif), satu teks alternatif tidak diperlukan.

- [ ] **Step 1: Tulis tes yang gagal** — klik "Masuk sebagai publik" navigasi ke `/app`; tombol "Masuk dengan akun" `disabled` dan teks "Belum tersedia" ada; tombol jeda mengubah `aria-pressed`; satu `h1`.
- [ ] **Step 2: Jalankan, pastikan gagal** — Expected: FAIL.
- [ ] **Step 3: Implementasi** (copy mengikuti antislop-copywriting; tulis alasan Design Read di komentar atas `alley3d.css` satu baris).
- [ ] **Step 4: Jalankan, pastikan lolos** — Expected: PASS.

---

### Task 7: Kerangka dashboard dan Ringkasan

**Files:**
- Create: `src/pages/app/AppShell.tsx`, `src/pages/app/Ringkasan.tsx`, `src/pages/app/AppShell.test.tsx`, `src/pages/app/Ringkasan.test.tsx`

**Interfaces:**
- Consumes: `useConfig`, `useCameras`, `snapshotUrl`, `StateMessage`, `Logo`, `OsdLabel`
- Produces: `AppShell` menyediakan `useOutletContext<{ config: AppConfig; cameras: ReturnType<typeof useCameras> }>()` untuk halaman anak (satu polling untuk semua halaman).

Kerangka: header berisi Logo (gelap), label "Mode publik", tautan "Keluar" ke `/`. Navigasi tiga tujuan saja: Ringkasan (`/app`), Peta (`/app/peta`), Live (`/app/live`), dengan ikon Phosphor `House`/`MapPin`/`VideoCamera` + teks; aktif ditandai bobot huruf dan garis aksen, bukan warna saja. Desktop: rail kiri; mobile: bar bawah tetap (tinggi 56px, target 44px+). Kalau `config` gagal dimuat: `StateMessage` error "Server Pantau tidak terjangkau" + "Muat ulang".

Ringkasan (tugas layar: "kamera mana yang menyala dan seperti apa sekarang"): satu kalimat status dari data asli ("2 dari 2 kamera publik menyala" / "1 dari 2 ..."), lalu daftar kamera dengan snapshot terbaru (gambar 16:9 `width`/`height`, `loading="lazy"`), OsdLabel nama + waktu snapshot, status, tautan "Tonton live" ke `/app/live?kamera=<id>`. Kamera `online === null`: "Status belum dicek". Tanpa snapshot: placeholder bertuliskan "Belum ada gambar". Kosong: "Belum ada kamera publik."

- [ ] **Step 1: Tulis tes yang gagal** (mock `useApi`)
  - nav hanya tiga tautan dengan `href` di atas; tautan aktif punya `aria-current="page"`.
  - Ringkasan: kalimat status menghitung `online === true`; kamera tanpa snapshot menampilkan "Belum ada gambar"; error cameras menampilkan "Coba lagi" yang memanggil `reload`; daftar kosong menampilkan "Belum ada kamera publik."
- [ ] **Step 2: Jalankan, pastikan gagal** — Expected: FAIL.
- [ ] **Step 3: Implementasi.**
- [ ] **Step 4: Jalankan, pastikan lolos** — Expected: PASS.

---

### Task 8: Halaman Live

**Files:**
- Create: `src/pages/app/Live.tsx`, `src/pages/app/Live.test.tsx`

**Interfaces:**
- Consumes: outlet context (Task 7), `CameraPlayer` (Task 5)

Grid `CameraPlayer` (1 kolom di <640px, 2 kolom di atasnya, 3 di ≥1280px). Tombol "Putar semua" / "Hentikan semua" (toggle, `aria-pressed`), pilihan disimpan di `localStorage["pantau.live.autoPlay"]`, default mati. Klik "Perbesar" pada tile membuka `<dialog>` modal berisi `CameraPlayer size="large" autoPlay`; Escape dan tombol "Tutup" menutup, fokus kembali ke tombol pemicu. Query `?kamera=<id>` membuka dialog kamera itu saat halaman dimuat (dari Ringkasan/Peta). Publik di dialog tetap sub-stream (URL dari API sudah sub).

- [ ] **Step 1: Tulis tes yang gagal** — "Putar semua" mengubah `autoPlay` semua tile dan menulis `localStorage`; nilai `localStorage` dibaca saat mount; `?kamera=musholla-depan` membuka dialog berjudul "Musholla depan"; Escape menutup dialog.
- [ ] **Step 2: Jalankan, pastikan gagal** — Expected: FAIL.
- [ ] **Step 3: Implementasi.**
- [ ] **Step 4: Jalankan, pastikan lolos** — Expected: PASS.

---

### Task 9: Halaman Peta dan atur titik

**Files:**
- Create: `src/pages/app/Peta.tsx`, `src/pages/app/cameraIcon.ts`, `src/pages/app/Peta.test.tsx`

**Interfaces:**
- Consumes: outlet context, `setCameraLocation`, `useCameras().replace`

Leaflet + tile OSM (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, atribusi "© OpenStreetMap" wajib). Ikon kamera `L.divIcon` dari SVG yang sejalan dengan logo; warna aksen untuk online, abu untuk offline/belum dicek. Tampilan awal: kalau ada koordinat, `fitBounds` semua titik (padding, maxZoom 18); kalau tidak, `config.map`. Popup: nama, status, tautan "Tonton live" (`/app/live?kamera=<id>`). Daftar "Belum ada titik" di bawah/samping peta untuk kamera tanpa koordinat.

Atur titik (hanya `config.entry === "local"`): tombol "Atur titik" (toggle) → pilih kamera dari daftar → klik peta menaruh titik (`setCameraLocation`) → kamera hilang dari "Belum ada titik"; marker bisa diseret (`dragend` menyimpan); tombol "Hapus titik" di popup. Gagal simpan: pesan di atas peta dengan alasan dari server. Lewat pintu publik tombol tidak dirender.

- [ ] **Step 1: Tulis tes yang gagal** (mock `react-leaflet` jadi komponen ringan yang merekam props, mock `setCameraLocation`)
  - entry `public`: tidak ada tombol "Atur titik".
  - entry `local`: "Atur titik" → pilih "Musholla depan" → simulasi klik peta (`lat -6.2, lng 106.8`) memanggil `setCameraLocation("musholla-depan", {lat: -6.2, lng: 106.8})` dan `replace` dengan hasilnya.
  - tanpa koordinat: daftar "Belum ada titik" memuat kedua kamera dan peta dipusatkan ke `config.map`.
  - `setCameraLocation` reject (403): pesan error tampil.
- [ ] **Step 2: Jalankan, pastikan gagal** — Expected: FAIL.
- [ ] **Step 3: Implementasi.** Impor `leaflet/dist/leaflet.css` hanya di modul ini.
- [ ] **Step 4: Jalankan, pastikan lolos** — Expected: PASS.

---

### Task 10: Paket image web dan uji Docker

**Files:**
- Modify: `server/web/Dockerfile`, `server/web/nginx.conf`, `server/docker-compose.yml`, `.gitignore`
- Create: `.dockerignore`

Nilai yang dikunci:
- `Dockerfile`: tahap 1 `oven/bun:1.3` (`bun install --frozen-lockfile`, `bun run build`), tahap 2 `nginx:1.27-alpine` menyalin `dist/` ke `/usr/share/nginx/html` dan `server/web/nginx.conf`.
- `nginx.conf` kedua server: `location / { root /usr/share/nginx/html; try_files $uri /index.html; }`; `location /assets/ { root ...; expires 1y; add_header Cache-Control "public, immutable"; }`; `index.html` `Cache-Control: no-cache`.
- compose `web.build`: `context: ..`, `dockerfile: server/web/Dockerfile`.
- `.dockerignore`: `node_modules`, `dist`, `server/api/.venv`, `server/.env`, `server/data`, `.superpowers`, `.git`, `**/__pycache__`.

- [ ] **Step 1: Tulis file.**
- [ ] **Step 2: Build dan jalankan** — Run: `cd server && docker compose -p pantau up -d --build web api mediamtx` — Expected: sukses; `docker compose -p pantau exec -T web nginx -t` sukses.
- [ ] **Step 3: Cek isi image tidak membawa rahasia** — Run: `docker compose -p pantau exec -T web sh -c "grep -rl 'rtsp://' /usr/share/nginx/html || echo bersih"` — Expected: `bersih`.
- [ ] **Step 4: Cek rute** — `http://127.0.0.1:8088/`, `/app`, `/app/peta`, `/app/live`, `/tidak-ada` semuanya 200 (SPA), `/api/config` memuat `"entry":"local"`; dari dalam container `web`, `http://127.0.0.1:8080/api/config` memuat `"entry":"public"` dan `PATCH .../location` jawab 403.

---

### Task 11: Verifikasi tampilan dan Delivery Gate antislop

**Files:** tidak ada file produk; hasil di laporan akhir.

- [ ] **Step 1: Klik semua kontrol** dengan skill `agent-browser` di `http://127.0.0.1:8088` (pintu lokal) pada lebar 1440 dan 360: Masuk sebagai publik, jeda animasi, tiga tautan nav, Keluar, Putar (tile), Putar semua/Hentikan semua, Perbesar + Escape, Tonton live dari Ringkasan dan dari popup peta, Atur titik → taruh titik musholla depan → seret → Hapus titik, NotFound. Catat hasil per elemen dan error console.
- [ ] **Step 2: Cek mobile 360x640** — tanpa overflow horizontal, pilihan masuk terlihat tanpa scroll, bar bawah tidak menutupi konten.
- [ ] **Step 3: Cek kontras** semua pasangan teks/latar dengan pemeriksa kontras di `.claude/skills/antislop-human/` — Expected: AA. Sesuaikan token kalau gagal dan catat di `design.md` §8.
- [ ] **Step 4: Keyboard saja** — Tab melewati semua kontrol berurutan, fokus terlihat, Escape menutup dialog.
- [ ] **Step 5: Tulis laporan Delivery Gate lengkap** (empat blok, setiap PASS dengan bukti) untuk diserahkan bersama hasil.
