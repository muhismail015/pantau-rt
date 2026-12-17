# Playback Timeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ganti halaman Playback berbasis daftar + dialog dengan pemutar di halaman, garis waktu 24 jam yang bisa diklik/diseret, putar otomatis ke kejadian berikutnya, dan kalender bulanan yang selalu terlihat.

**Architecture:** Satu endpoint server baru untuk tanggal-bertitik per bulan. Di frontend, logika waktu murni di `src/lib/timeline.ts` (teruji tanpa DOM), tiga komponen di `src/pages/app/playback/` (MonthCalendar, Timeline, Player), lalu `Playback.tsx` merangkainya. Pemutar memegang indeks kejadian dalam urutan kronologis naik.

**Tech Stack:** FastAPI + pytest; React 19 + TS + Tailwind 4 + vitest + Testing Library; @phosphor-icons/react.

**Spec:** `docs/superpowers/specs/2026-12-17-playback-timeline-design.md`

## Global Constraints

- Tanpa commit dan push (instruksi pemilik). Langkah "commit" diganti menjalankan uji.
- antislop mode during (session override); teks UI bahasa Indonesia.
- Zona waktu dari `config.timezone`; tanggal di masa depan tidak bisa dipilih.
- Foto tanpa video tampil 3 detik (`PHOTO_MS = 3000`).
- Klik garis waktu: jangkauan = 60 detik pada perbesaran saat itu, minimal 12 px; > 3 kejadian → popup (`CLUSTER_MIN = 4`).
- Perbesaran: 24 jam, 6 jam, 1 jam.
- Tidak ada pustaka baru.

## Review Focus

1. URL media kedaluwarsa setelah ~15 menit menonton otomatis → muat ulang hari sekali, lanjut kejadian sama; gagal lagi → "Coba lagi" / "Lewati".
2. Ganti kamera/tanggal saat sedang memutar → pemutar berhenti dan memilih ulang; tidak memutar URL milik kamera lama.
3. Data hari yang diperbarui (pemindaian berjalan) mengubah indeks → kejadian yang sedang diputar dicari ulang berdasarkan `at`, bukan indeks lama.
4. Hari tanpa kejadian / kamera belum dipetakan / Telegram galat → pesan keadaan yang ada tetap muncul; galat pemindai tidak tampil sebagai "Belum ada rekaman".
5. Seret penanda di layar sentuh (pointer events) dan keyboard (panah kiri/kanan pindah kejadian) bekerja tanpa mouse.

---

### Task 1: Endpoint tanggal bertitik

**Files:**
- Modify: `server/api/pantau/recordings_api.py`
- Test: `server/api/tests/test_recordings_api.py`

**Interfaces:**
- Produces: `GET /api/recordings/days?camera=<id>&month=YYYY-MM` → `{"camera": str, "month": str, "days": list[str]}` (urut naik).

- [ ] **Step 1: Tulis tes**
  - `test_days_lists_dates_with_events(env)`: fixture punya kejadian 15 dan 17 Des di topik 2 → `days == ["2026-12-15", "2026-12-17"]` untuk `musholla-depan`, `month=2026-12`.
  - `test_days_hidden_camera_and_bad_month(env)`: `rumah-depan` publik → 404; `month` `"2026-13"`, `"x"`, `""` → 422 `"Bulan tidak valid"`; kamera tanpa topik → `days == []`.
- [ ] **Step 2: Jalankan** `.venv/Scripts/python -m pytest tests/test_recordings_api.py -q -k days` → FAIL (404 route).
- [ ] **Step 3: Implementasi** di router yang sama: ambil record `[awal_bulan - FETCH_MARGIN_S, awal_bulan_berikut + FETCH_MARGIN_S)`, `pair_events`, kumpulkan tanggal `Event.at` di `tz` yang jatuh di bulan itu. Izin sama dengan `list_recordings`.
- [ ] **Step 4: Jalankan** seluruh suite backend → PASS.

### Task 2: Logika garis waktu murni

**Files:**
- Create: `src/lib/timeline.ts`, `src/lib/timeline.test.ts`
- Modify: `src/lib/recordings.ts` (+ `getRecordingDays`, `RecordingDays`)

**Interfaces:**
- Produces:
  - `type RecordingDays = { camera: string; month: string; days: string[] }`; `getRecordingDays(cameraId, month): Promise<RecordingDays>`
  - `secondOfDay(iso: string, tz: string): number` (0–86399)
  - `chronological(events: RecordingEvent[]): RecordingEvent[]` (naik menurut `at`)
  - `nearestIndex(seconds: number[], target: number): number` (-1 bila kosong)
  - `indicesNear(seconds: number[], target: number, radius: number): number[]`
  - `monthOf(date: string): string` ("YYYY-MM"), `shiftMonth(month: string, n: number): string`, `monthGrid(month: string): (string | null)[]` (Senin pertama, sel kosong `null`), `monthDates(month: string): string[]`
  - `ZOOMS = [86400, 21600, 3600] as const`
- [ ] **Step 1: Tes** — `secondOfDay("2026-12-17T02:00:05+00:00","Asia/Jakarta") === 32405`; `nearestIndex([10,50,90], 60) === 1`; `nearestIndex([], 5) === -1`; `indicesNear([10,50,55,90], 52, 5)` → `[1,2]`; `monthGrid("2026-12")` dimulai `[null, "2026-12-01", ...]` (1 Des 2026 = Selasa), panjang kelipatan 7; `shiftMonth("2026-12",1) === "2027-01"`; `chronological` membalik urutan API.
- [ ] **Step 2: Jalankan** `bun run test src/lib/timeline.test.ts` → FAIL.
- [ ] **Step 3: Implementasi.**
- [ ] **Step 4: Jalankan** → PASS.

### Task 3: MonthCalendar

**Files:**
- Create: `src/pages/app/playback/MonthCalendar.tsx`, `MonthCalendar.test.tsx`

**Interfaces:**
- Consumes: `monthGrid`, `monthDates`, `shiftMonth`, `monthOf`.
- Produces: `MonthCalendar({ month, selected, today, marked: Set<string>, onSelect(date), onMonth(month) })`.
- [ ] **Step 1: Tes** — tombol hari ber-`aria-label` seperti "Kamis, 17 Desember 2026" (dari `dateLabel`), `aria-pressed` pada terpilih, tanggal > today `disabled`, hari bertanda punya teks tersembunyi "ada rekaman"; tombol "Bulan berikutnya" `disabled` bila bulan = bulan today; klik hari memanggil `onSelect`.
- [ ] **Step 2–4:** FAIL → implementasi (grid 7 kolom `md:` ke atas; di bawah `md` satu baris `monthDates` dengan `overflow-x-auto snap-x`, tanggal terpilih di-`scrollIntoView({inline:'center'})`) → PASS.

### Task 4: Timeline

**Files:**
- Create: `src/pages/app/playback/Timeline.tsx`, `Timeline.test.tsx`

**Interfaces:**
- Consumes: `nearestIndex`, `indicesNear`, `ZOOMS`.
- Produces: `Timeline({ seconds: number[], current: number, onPick(index), onCluster(indices: number[]) })`. Lebar dalam = `100% * 86400 / span`; penanda digabung per 0,25% lebar; klik → hitung detik dari posisi, jangkauan `max(60 * 86400/span-scale, 12px)`; seret penanda (pointer events + `setPointerCapture`) → saat lepas `onPick(nearestIndex)`; tombol "Perbesar" / "Perkecil"; `role="slider"` pada penanda dengan `aria-valuetext` jam, panah kiri/kanan → `onPick(current ± 1)`.
- [ ] **Step 1: Tes** (jsdom: stub `getBoundingClientRect` lebar 1000) — klik di x=500 dengan 1 kejadian di 43200 → `onPick(0)`; 5 kejadian dalam 30 detik di sekitar 43200 → `onCluster` 5 indeks; ArrowRight pada slider → `onPick(current+1)`; "Perbesar" tiga kali → tombol `disabled` di 1 jam.
- [ ] **Step 2–4:** FAIL → implementasi → PASS.

### Task 5: Player

**Files:**
- Create: `src/pages/app/playback/Player.tsx`, `Player.test.tsx`

**Interfaces:**
- Produces: `Player({ event: RecordingEvent | null, cameraName, tz, hasPrev, hasNext, onPrev, onNext, onEnded, onMediaError(): Promise<boolean> })`. Video: `autoPlay playsInline controls`, `onEnded → onEnded()`. Foto: timer `PHOTO_MS` → `onEnded()`, dihentikan saat jeda. Jeda/lanjut tombol sendiri ("Jeda"/"Putar"), juga menahan lanjut otomatis. Galat: panggil `onMediaError()` sekali (pemanggil memuat ulang hari dan mengembalikan `true` bila URL baru tersedia); bila `false` atau galat kedua → alert "Video gagal diambil dari Telegram." dengan "Coba lagi" dan "Lewati". OsdLabel di pojok, status "Mengambil video dari Telegram…".
- [ ] **Step 1: Tes** (fake timers) — foto: setelah 3000 ms `onEnded` sekali; jeda sebelum 3000 ms → tidak dipanggil; video `ended` → `onEnded`; video `error` → `onMediaError` dipanggil, resolve `false` → alert muncul, "Lewati" → `onNext`.
- [ ] **Step 2–4:** FAIL → implementasi → PASS.

### Task 6: Rangkai Playback

**Files:**
- Modify: `src/pages/app/Playback.tsx`, `src/pages/app/Playback.test.tsx`
- Delete: `src/pages/app/playback/MediaDialog.tsx` (tidak dipakai lagi)

**Interfaces:**
- Consumes: semua di atas.
- [ ] **Step 1: Tes** — sesuaikan tes lama (daftar tetap ada, tombol baris "Putar video {jam}" kini memutar di pemutar, bukan dialog) dan tambah:
  - klik baris → pemutar menampilkan OSD jam itu; `ended` → pemutar pindah ke kejadian kronologis berikutnya;
  - kejadian terakhir `ended` → tetap di situ, "Berikutnya" `disabled`;
  - klik tanggal di kalender → URL `tanggal` berubah, pemutar dikosongkan;
  - data dimuat ulang dengan urutan berbeda → kejadian yang diputar tetap sama (cari berdasarkan `at`);
  - `scan.state === 'error'` dan hari kosong → pesan "Telegram sedang bermasalah" bukan "Belum ada rekaman";
  - kalender memanggil `getRecordingDays` untuk bulan tanggal terpilih dan menandai harinya;
  - `onCluster` dari garis waktu → popup (`dialog` native, judul "{n} kejadian sekitar {jam}") berisi gambar mini, jam, jenis; pilih satu → popup tertutup dan kejadian itu diputar.
- [ ] **Step 2–4:** FAIL → implementasi. Tata letak: `lg:grid-cols-[1fr_20rem]` pemutar kiri, kalender kanan; garis waktu selebar penuh di bawah; daftar di bawahnya. Kamera tetap `select`. Pemutar awalnya memilih kejadian terbaru tapi tidak memutar otomatis sampai pengguna mengklik (kebijakan autoplay peramban). → PASS.
- [ ] **Step 5:** `bun run test`, `bun run lint`, `bun run build` → semua bersih; `docker compose -p pantau up -d --build web`; cek peramban di 1440 dan 360 (tanpa overflow, kontras AA, penanda dapat diseret).
