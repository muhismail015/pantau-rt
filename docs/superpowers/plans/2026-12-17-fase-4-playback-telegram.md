# Fase 4: Playback dari Telegram, Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rekaman deteksi di grup Telegram "CCTV Rumah" bisa dicari per kamera dan tanggal lalu diputar di Pantau, dengan aturan akses yang sama seperti live.

**Architecture:**
- Proses `api` menjalankan pemindai Telethon (akun nomor khusus). Pemindai mencatat metadata pesan foto/video dari bot ke SQLite di `/data/recordings.db`.
- Kamera ditentukan saat dibaca, dari pemetaan topik forum ke `Camera.telegram_topic`.
- Media diambil dari Telegram saat diminta, disimpan di cache disk LRU, dan dilayani lewat URL bertanda tangan yang mendukung Range.
- Frontend mendapat halaman `/app/playback`, bagian rekaman di Ringkasan, tab Kelola → Rekaman, dan pilihan topik di form kamera.

**Tech Stack:**
- Backend: FastAPI, Telethon 1.x, sqlite3 (stdlib), zoneinfo + tzdata, pytest.
- Frontend: React 19, react-router, Tailwind 4, vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-fase-4-playback-telegram-design.md`

## Global Constraints

- **Git:** tidak ada commit dan tidak ada push (instruksi pemilik). Setiap langkah commit di template diganti "tanpa commit".
- **Rahasia yang tidak boleh keluar:** `TELEGRAM_API_HASH`, isi `/data/telegram.session`, nomor telepon, dan kode login tidak pernah masuk log, respons API, browser, atau git.
  - Jangan membuka `server/.env` maupun `server/secrets/`.
  - Log hanya berisi jumlah, status, dan nama tipe error.
- **Hanya media dari bot yang dicatat:** pesan foto/video dengan pengirim bertanda bot. Media dari pengirim lain hanya dihitung ke `skipped_non_bot`.
- **Kamera kunci privat:** media kamera `lockedPrivate` tidak pernah bisa dibuka tanpa login yang berhak.
  - Topik yang tidak dipetakan ke kamera mana pun tidak tampil kepada siapa pun.
- **Pemetaan topik:** tidak ada pengisian otomatis dari default bot. Satu topik hanya untuk satu kamera.
- **Pemindaian riwayat:** dari pesan terbaru mundur ke yang terlama, dengan titik lanjut. Pesan baru dicatat dari event.
- **Pasangan foto dan video:** foto dikirim sebelum video, dan `|awal_klip − foto| ≤ 180 s`, dengan `awal_klip = waktu video − durasi`. Label harus sama, atau salah satunya kosong.
- **Hari:** `PANTAU_TIMEZONE`, default `Asia/Jakarta`.
- **Cache media:** `/data/recordings-cache`, `PANTAU_RECORDING_CACHE_MB` default 2048, LRU berdasarkan waktu akses terakhir (mtime).
- **URL media:** bertanda tangan HMAC atas `recording:<chat_id>:<message_id>:<exp>` dengan `PANTAU_INTERNAL_SECRET`. TTL 900 s, `exp` dibulatkan per 300 s.
- **Ganti grup:** katalog dan cache dikosongkan.
- **Copy UI:** bahasa Indonesia, antislop mode during. Terjemahan label: person→orang, car→mobil, motorcycle→motor, bicycle→sepeda, cat→kucing, dog→anjing, bird→burung. Label lain ditampilkan apa adanya. Tanpa label → "gerakan".
- **Menjalankan tes:**
  - Backend: `cd server/api && .venv/Scripts/python -m pytest -q`
  - Frontend: `bun run test`, `bun run lint`, `bun run build`

## Review Focus

1. **Tebak message_id atau tanda tangan milik grup lain untuk kamera kunci privat:** harus 404, tanpa membocorkan apakah pesannya ada. Diuji di Task 7.
2. **Topik diubah atau dilepas dari kamera saat URL lama masih berlaku:** media pesan yang topiknya tidak lagi dipetakan harus 404. Diuji di Task 7.
3. **Kejadian 23:59:30 WIB dengan video terkirim 00:01:** muncul sekali di hari sebelumnya, tidak muncul di hari berikutnya. Diuji di Task 2.
4. **Dua penonton membuka video yang sama dan belum ter-cache:** Telegram hanya diunduh sekali. Diuji di Task 4.
5. **Unduhan Telegram gagal di tengah jalan:** respons 502 dengan pesan jelas, dan tidak ada file setengah jadi tertinggal di cache. Diuji di Task 4.

---

## File Structure

**Backend** (`server/api/pantau/`)

| File | Status | Isi |
|---|---|---|
| `catalog.py` | baru | Katalog SQLite: `Record`, `Catalog` |
| `events.py` | baru | Fungsi murni: `parse_label`, `pair_events`, `day_bounds` |
| `media.py` | baru | `MediaCache`: LRU, single-flight, batas ukuran |
| `scanner.py` | baru | `Incoming`, `GroupInfo`, `Source` (Protocol), `ScanStatus`, `Scanner` |
| `telegram.py` | baru | `TelethonSource`, `to_incoming`, `make_source_factory`, CLI `login`/`logout` |
| `recordings_api.py` | baru | Router publik dan admin rekaman |
| `cameras.py` | ubah | Field `telegram_topic` |
| `admin_cameras.py` | ubah | Terima dan validasi `telegramTopic` |
| `signing.py` | ubah | `sign_recording`, `verify_recording` |
| `main.py` | ubah | Settings baru, wiring lifespan, `timezone` di `/api/config` |

- `server/api/pyproject.toml`: tambah `telethon>=1.46,<2` dan `tzdata`.
- `server/web/nginx.conf`: tambah location media rekaman di kedua server.
- Tes baru di `server/api/tests/`: `test_catalog.py`, `test_events.py`, `test_media.py`, `test_scanner.py`, `test_telegram.py`, `test_recordings_api.py`.
- Tes yang diubah: `test_signing.py`, `test_admin_cameras.py`, `test_app.py`. `fakes.py` mendapat `FakeSource`.

**Frontend** (`src/`)

| File | Status | Isi |
|---|---|---|
| `lib/recordings.ts` (+ `.test.ts`) | baru | Tipe, panggilan API, `labelText`, helper tanggal |
| `pages/app/Playback.tsx` (+ `.test.tsx`) | baru | Halaman Playback |
| `pages/app/playback/MediaDialog.tsx` | baru | Dialog putar video dan foto besar |
| `pages/app/ringkasan/RekamanRingkas.tsx` | baru | Bagian rekaman di Ringkasan |
| `pages/app/kelola/RekamanTab.tsx` (+ `.test.tsx`) | baru | Tab Kelola → Rekaman |

File yang diubah:
- `lib/api.ts`: `AppConfig.timezone`, `AdminCamera.telegramTopic`, `NewCamera`/`CameraUpdate.telegramTopic`.
- `main.tsx`: route `playback`.
- `pages/app/AppShell.tsx`: menu Playback; grid 5 kolom untuk admin.
- `pages/app/Ringkasan.tsx`: menyisipkan `RekamanRingkas`.
- `pages/app/Kelola.tsx`: tab Rekaman.
- `pages/app/kelola/KameraForm.tsx`: pilihan topik.
- Tes yang ada ikut disesuaikan: `AppShell.test.tsx`, `Kelola.test.tsx`, `KameraTab.test.tsx`, `Ringkasan.test.tsx`.

---

### Task 1: Katalog SQLite

**Files:**
- Create: `server/api/pantau/catalog.py`
- Test: `server/api/tests/test_catalog.py`

**Interfaces:**
- Produces:
  ```python
  Kind = Literal["photo", "video"]

  @dataclass(frozen=True)
  class Record:
      message_id: int
      topic_id: int | None
      kind: Kind
      taken_at: float          # detik unix UTC
      label: str | None
      size: int | None = None
      duration: float | None = None
      width: int | None = None
      height: int | None = None
      caption: str = ""

  class Catalog:
      def __init__(self, path: Path) -> None   # membuat skema; satu koneksi (check_same_thread=False) dijaga threading.Lock; WAL
      def add(self, records: Iterable[Record]) -> int            # INSERT OR REPLACE, mengembalikan jumlah
      def delete(self, message_ids: Iterable[int]) -> int
      def get(self, message_id: int) -> Record | None
      def in_range(self, topic_ids: Collection[int], start: float, end: float) -> list[Record]  # start <= taken_at < end, urut taken_at naik; topic_ids kosong -> []
      def latest(self, topic_ids: Collection[int], kind: Kind, limit: int) -> list[Record]       # terbaru dulu
      def topic_counts(self) -> dict[int | None, int]
      def count(self) -> int
      def oldest_taken_at(self) -> float | None
      def newest_message_id(self) -> int | None
      def get_state(self, key: str) -> str | None
      def set_state(self, key: str, value: str) -> None
      def bump_state(self, key: str, by: int = 1) -> None        # penghitung integer, mulai dari 0
      def clear(self) -> None                                   # hapus semua record dan state
  ```
- Kunci state yang dipakai task lain: `chat_id`, `chat_title`, `backfill_cursor` (ID pesan terlama yang sudah terbaca), `backfill_done` (`"1"`), `skipped_non_bot`.
- Index wajib: `(topic_id, taken_at)` dan `(kind, taken_at)`.

- [ ] **Step 1: Tulis tes yang gagal.** Buat `test_catalog.py` dengan tes berikut (pakai `tmp_path`):
  - `test_add_get_roundtrip`: semua field kembali sama.
  - `test_add_is_idempotent`: record yang sama dua kali → `count() == 1`.
  - `test_in_range_filters_topic_and_half_open_range`: rentang `[100, 200)` menyertakan 100, tidak menyertakan 200, mengabaikan topik lain, dan urut naik. `in_range([], ...) == []`.
  - `test_latest_by_kind`: hanya foto, terbaru dulu, dibatasi `limit`.
  - `test_topic_counts_includes_general_none`.
  - `test_delete_and_newest_oldest`.
  - `test_state_set_get_bump`: `bump_state("skipped_non_bot")` dua kali → `"2"`.
  - `test_clear_removes_records_and_state`.
  - `test_persists_across_instances`: buka ulang path yang sama dan datanya masih ada.
- [ ] **Step 2:** Jalankan `.venv/Scripts/python -m pytest tests/test_catalog.py -q`. Diharapkan: FAIL, `ModuleNotFoundError: pantau.catalog`.
- [ ] **Step 3:** Implementasikan `catalog.py` sesuai Interfaces. Folder induk dibuat bila belum ada.
- [ ] **Step 4:** Jalankan tes yang sama. Diharapkan: semua PASS.

### Task 2: Label, pasangan kejadian, batas hari

**Files:**
- Create: `server/api/pantau/events.py`
- Test: `server/api/tests/test_events.py`

**Interfaces:**
- Consumes: `Record` dari Task 1.
- Produces:
  ```python
  PAIR_WINDOW_S = 180
  FETCH_MARGIN_S = 600   # pemanggil mengambil record [start - margin, end + margin) lalu menyaring Event.at

  @dataclass(frozen=True)
  class Event:
      camera_id: str
      at: float               # waktu foto, atau waktu video bila tanpa foto
      label: str | None
      photo: Record | None
      video: Record | None

  def parse_label(caption: str) -> str | None
  def pair_events(camera_id: str, records: list[Record]) -> list[Event]   # terbaru dulu
  def day_bounds(day: date, tz: ZoneInfo) -> tuple[float, float]
  def events_for_day(camera_id: str, records: list[Record], day: date, tz: ZoneInfo) -> list[Event]  # pair_events lalu hanya at dalam hari itu
  ```
- `parse_label` mengenali `Terdeteksi (?P<label>.+?) di ` dan `Event (?P<label>.+?) di `, lalu mengembalikan label dalam huruf kecil dan sudah di-strip. Caption lain → `None`.
- Algoritma `pair_events`:
  - Proses video dari yang terlama.
  - Untuk tiap video, `clip_start = video.taken_at - (video.duration or 0)`.
  - Kandidat foto: belum dipasangkan, `foto.taken_at <= video.taken_at`, `abs(clip_start - foto.taken_at) <= PAIR_WINDOW_S`, dan label cocok (sama, atau salah satunya `None`).
  - Ambil kandidat dengan `taken_at` terbesar.
  - Label kejadian = label foto, atau label video.
  - Foto dan video yang tersisa masing-masing menjadi kejadian sendiri.

- [ ] **Step 1: Tulis tes yang gagal.**
  - `test_parse_label_photo_and_video_captions`:
    - `"🚨📸 Peringatan: Terdeteksi person di mushola_depan!"` → `"person"`.
    - `"🎥 Rekaman Video: Event car di rumah_gerbang"` → `"car"`.
    - `"halo"` → `None`.
  - `test_pairs_photo_with_video_within_window`: foto t=1000 dan video t=1100 dengan durasi 60 → 1 kejadian, keduanya terisi, `at == 1000`.
  - `test_long_event_still_pairs_by_clip_start`: foto t=1000 dan video t=1000+600 dengan durasi 590 → berpasangan.
  - `test_outside_window_gives_two_events`: foto t=1000 dan video t=1400 dengan durasi 10 → 2 kejadian.
  - `test_label_mismatch_not_paired` (person vs car) dan `test_none_label_pairs`.
  - `test_photo_after_video_not_paired`.
  - `test_each_photo_used_once`: dua video, satu foto → foto hanya dipakai oleh video yang pertama diproses.
  - `test_newest_first`.
  - `test_day_bounds_jakarta`: `day_bounds(date(2026,12,17), ZoneInfo("Asia/Jakarta")) == (datetime(2026,12,16,17,tzinfo=UTC).timestamp(), datetime(2026,12,17,17,tzinfo=UTC).timestamp())`.
  - `test_event_near_midnight_belongs_to_photo_day` (Review Focus 3): foto 23:59:30 WIB tgl 17, video 00:01:10 WIB tgl 18 dengan durasi 30. `events_for_day(..., 17)` → 1 kejadian lengkap. `events_for_day(..., 18)` → 0.
- [ ] **Step 2:** Jalankan `pytest tests/test_events.py -q`. Diharapkan: FAIL karena impor.
- [ ] **Step 3:** Implementasikan `events.py`.
- [ ] **Step 4:** Jalankan lagi. Diharapkan: PASS.

### Task 3: Topik Telegram pada kamera

**Files:**
- Modify: `server/api/pantau/cameras.py`, `server/api/pantau/admin_cameras.py`
- Test: `server/api/tests/test_admin_cameras.py`, `server/api/tests/test_cameras.py`

**Interfaces:**
- Produces:
  - `Camera.telegram_topic: int | None = None` (alias JSON `telegramTopic`, nilainya `ge=1`) dan `CameraPatch.telegram_topic: int | None = None`.
  - `_admin_json` menambah `"telegramTopic"`.
  - POST dan PATCH `/api/admin/cameras` menerima `telegramTopic`, berupa `null` atau bilangan bulat ≥ 1. Nilai bool atau string → 422 `"Topik Telegram tidak valid"`.
  - Topik yang sudah dipakai kamera lain → 409 `"Topik ini sudah dipakai kamera {name}"`.
- Daftar `/api/cameras` (non-admin) **tidak** menampilkan topik.

- [ ] **Step 1: Tulis tes yang gagal.**
  - `test_cameras.py::test_telegram_topic_default_none_and_old_file_loads`: `cameras.json` tanpa field ini tetap bisa dimuat.
  - `test_admin_cameras.py`:
    - `test_set_and_clear_telegram_topic`: PATCH 4 → `telegramTopic == 4`; PATCH `null` → `None`.
    - `test_telegram_topic_unique`: 409 dengan nama kamera lain di pesannya.
    - `test_telegram_topic_rejects_bool_and_text` (parametrize: `True`, `"4"`, `0`) → 422.
    - `test_create_with_telegram_topic`.
  - `test_app.py::test_public_cameras_hide_topic`.
- [ ] **Step 2:** Jalankan `pytest tests/test_admin_cameras.py tests/test_cameras.py tests/test_app.py -q`. Diharapkan: tes baru FAIL.
- [ ] **Step 3:** Implementasikan field, validasi (`_topic_or_422(value) -> int | None`), dan cek unik di POST/PATCH.
- [ ] **Step 4:** Jalankan lagi. Diharapkan: semua PASS.

### Task 4: Tanda tangan media dan cache

**Files:**
- Modify: `server/api/pantau/signing.py`
- Create: `server/api/pantau/media.py`
- Test: `server/api/tests/test_signing.py`, `server/api/tests/test_media.py`

**Interfaces:**
- Produces:
  ```python
  # signing.py
  RECORDING_TTL_S = 900
  def sign_recording(chat_id: int, message_id: int, secret: str, now: float) -> str   # "exp=..&sig=.."
  def verify_recording(chat_id: int, message_id: int, exp: str, sig: str, secret: str, now: float) -> bool

  # media.py
  Variant = Literal["full", "thumb"]
  Fetch = Callable[[int, Variant, Path], Awaitable[None]]   # menulis file lengkap ke path yang diberikan

  class MediaFetchError(Exception): ...

  class MediaCache:
      def __init__(self, root: Path, limit_bytes: int, max_concurrent: int = 3) -> None
      async def path(self, message_id: int, variant: Variant, fetch: Fetch) -> Path
      def clear(self) -> None
  ```
- Pesan yang ditandatangani `signing` harus berbeda prefix dari snapshot. `_sig` direfaktor menjadi `_hmac(message: str, secret)`. Snapshot tetap memakai `f"{camera_id}:{exp}"` supaya URL lama tetap sah; rekaman memakai `f"recording:{chat_id}:{message_id}:{exp}"`.
- Cara kerja `MediaCache.path`:
  - Nama file: `{message_id}-{variant}`.
  - **Hit:** perbarui mtime (`os.utime`) lalu kembalikan path.
  - **Miss:**
    - Satu `asyncio.Future` per kunci (single-flight). Permintaan lain menunggu future yang sama.
    - `asyncio.Semaphore(max_concurrent)` membatasi unduhan paralel.
    - `fetch` ke `{name}.part`, lalu `os.replace`.
    - Bila `fetch` melempar: hapus `.part`, lalu lempar `MediaFetchError` ke semua penunggu. Kegagalan tidak di-cache.
    - Setelah file selesai, buang file lain dengan mtime terlama sampai total ≤ `limit_bytes`. File yang baru ditulis tidak pernah dibuang.

- [ ] **Step 1: Tulis tes yang gagal.**
  - `test_signing.py`:
    - `test_recording_signature_roundtrip`.
    - `test_recording_signature_bound_to_chat_and_message`: tanda tangan untuk (chat 1, msg 5) ditolak untuk (chat 2, msg 5) dan (chat 1, msg 6).
    - `test_recording_signature_expires`.
    - `test_snapshot_signature_unchanged`: nilai `sig` untuk input tetap sama dengan sebelum refaktor (hitung manual dengan `hmac`).
  - `test_media.py` (async):
    - `test_miss_fetches_then_hit_reuses`: fetch dipanggil sekali untuk dua permintaan berurutan.
    - `test_concurrent_requests_single_fetch` (Review Focus 4): `asyncio.gather` lima permintaan → fetch dipanggil 1 kali dan path-nya sama.
    - `test_failed_fetch_leaves_no_file_and_retries` (Review Focus 5): fetch menulis sebagian lalu melempar → `MediaFetchError`, tidak ada file `*.part` maupun file final; permintaan berikutnya memanggil fetch lagi.
    - `test_evicts_least_recently_used`: limit 25 byte, tiga file 10 byte. Akses ulang file pertama → yang dibuang file kedua.
    - `test_never_evicts_file_just_written`: limit 5, file 10 byte → tetap ada.
    - `test_clear`.
- [ ] **Step 2:** Jalankan `pytest tests/test_signing.py tests/test_media.py -q`. Diharapkan: FAIL.
- [ ] **Step 3:** Implementasikan.
- [ ] **Step 4:** Jalankan lagi. Diharapkan: PASS.

### Task 5: Pemindai

**Files:**
- Create: `server/api/pantau/scanner.py`
- Modify: `server/api/tests/fakes.py` (tambah `FakeSource`)
- Test: `server/api/tests/test_scanner.py`

**Interfaces:**
- Consumes: `Catalog`, `Record` (Task 1); `parse_label` (Task 2); `MediaCache`, `Variant` (Task 4).
- Produces:
  ```python
  @dataclass(frozen=True)
  class Incoming:
      message_id: int
      topic_id: int | None
      kind: Kind | None        # None = bukan foto/video
      taken_at: float
      from_bot: bool
      caption: str = ""
      size: int | None = None
      duration: float | None = None
      width: int | None = None
      height: int | None = None

  @dataclass(frozen=True)
  class GroupInfo:
      chat_id: int
      title: str

  class Source(Protocol):
      async def connect(self) -> GroupInfo
      async def topics(self) -> dict[int, str]
      def history(self, *, offset_id: int = 0, min_id: int = 0, newest_first: bool = True) -> AsyncIterator[Incoming]
      def on_new(self, callback: Callable[[Incoming], Awaitable[None]]) -> None
      def on_deleted(self, callback: Callable[[list[int]], Awaitable[None]]) -> None
      async def download(self, message_id: int, variant: Variant, dest: Path) -> None
      def still_configured(self) -> bool          # False bila telegram.json dihapus (logout)
      async def disconnect(self) -> None

  ScanState = Literal["disconnected", "scanning", "ready", "error"]

  @dataclass
  class ScanStatus:
      state: ScanState = "disconnected"
      message: str | None = None   # kalimat untuk admin, tanpa detail teknis

  class Scanner:
      def __init__(self, catalog: Catalog, cache: MediaCache, source_factory: Callable[[], Source | None], poll_s: float = 30, topics_refresh_s: float = 600) -> None
      status: ScanStatus
      topics: dict[int, str]
      source: Source | None          # terisi selama tersambung
      @property
      def chat_id(self) -> int | None   # dari catalog state
      async def handle(self, m: Incoming) -> None
      async def run(self, stop: asyncio.Event) -> None
  ```
- Aturan `handle`:
  - `kind is None` → abaikan.
  - `not from_bot` → `bump_state("skipped_non_bot")` tanpa mencatat.
  - Selain itu → `catalog.add(Record(..., label=parse_label(caption)))`.
- Alur `run`. Loop sampai `stop`:
  1. `source_factory()`. Bila `None` → status `disconnected`, tunggu `poll_s`, ulangi.
  2. `info = await source.connect()`. Bila `catalog.get_state("chat_id") != str(info.chat_id)` → `catalog.clear()` dan `cache.clear()`, lalu set `chat_id` dan `chat_title`.
  3. `topics = await source.topics()`, lalu daftarkan `on_new(handle)` dan `on_deleted(...)`. Callback hapus berupa fungsi async kecil yang memanggil `catalog.delete(ids)`.
  4. **Menyusul:** bila `newest_message_id()` ada, iterasi `history(min_id=newest, newest_first=False)` dan panggil `handle` untuk tiap pesan.
  5. **Backfill:** bila `backfill_done != "1"`:
     - status `scanning`;
     - iterasi `history(offset_id=int(backfill_cursor or 0))`, panggil `handle` per pesan, dan simpan `backfill_cursor = message_id` tiap 100 pesan serta di akhir;
     - setelah habis → `backfill_done = "1"`.
  6. Status `ready`. Lalu tunggu: tiap `poll_s` cek `source.still_configured()`, bila `False` → putuskan sambungan dan kembali ke langkah 1. Tiap `topics_refresh_s` perbarui `topics`.
- Error di langkah 2–6:
  - status `error` dengan pesan `"Gagal tersambung ke Telegram, dicoba lagi sebentar lagi."`;
  - log `"Pemindai Telegram berhenti: %s"` dengan `type(e).__name__`;
  - `disconnect`, tunggu `poll_s * 2`, ulangi.
  - Pengecualian: error dengan nama `AuthKeyUnregisteredError` atau `SessionRevokedError` → status `disconnected` dengan pesan `"Sesi Telegram tidak berlaku lagi. Jalankan login ulang."`.
- `FakeSource` di `fakes.py` mengikuti Protocol:
  - `messages: list[Incoming]` urut ID naik;
  - `history` menghormati `offset_id` (ID < offset), `min_id` (ID > min), dan arah;
  - `emit_new(m)` dan `emit_deleted(ids)` memanggil callback;
  - `fail_on_connect: Exception | None`;
  - `configured: bool`;
  - `downloads: list[tuple[int, str]]`.

- [ ] **Step 1: Tulis tes yang gagal.** Pakai `poll_s=0.01`. Helper `run_until(pred)` menjalankan `scanner.run` sebagai task, menunggu `pred()` dengan timeout 2 s, lalu `stop.set()`.
  - `test_no_source_is_disconnected`.
  - `test_backfill_newest_first_records_only_bot_media`: 5 pesan (3 media bot, 1 media non-bot, 1 teks) → `count() == 3` dan `skipped_non_bot == "1"`. Urutan iterasi yang tercatat di FakeSource adalah dari ID besar ke kecil. Akhirnya `backfill_done == "1"` dan status `ready`.
  - `test_backfill_resumes_from_cursor`: state `backfill_cursor="3"` → hanya pesan ID < 3 yang dibaca di backfill.
  - `test_catch_up_after_restart`: katalog sudah berisi ID 10 dan `backfill_done` → `history(min_id=10, newest_first=False)` dipanggil dan pesan 11–12 tercatat.
  - `test_new_and_deleted_events`.
  - `test_group_change_clears_catalog_and_cache`: `chat_id` lama "1", `connect` mengembalikan 2 → katalog kosong sebelum pesan baru dicatat dan `cache.clear` terpanggil.
  - `test_connect_error_sets_error_status_and_retries`: `fail_on_connect` hanya pada percobaan pertama → akhirnya `ready`.
  - `test_logout_detected_disconnects`: `configured=False` setelah ready → `disconnect` dipanggil dan status `disconnected`.
  - `test_label_parsed_from_caption`.
- [ ] **Step 2:** Jalankan `pytest tests/test_scanner.py -q`. Diharapkan: FAIL.
- [ ] **Step 3:** Implementasikan `scanner.py` dan `FakeSource`.
- [ ] **Step 4:** Jalankan lagi. Diharapkan: PASS.

### Task 6: Telethon, CLI login, dan wiring aplikasi

**Files:**
- Create: `server/api/pantau/telegram.py`
- Modify: `server/api/pantau/main.py`, `server/api/pyproject.toml`
- Test: `server/api/tests/test_telegram.py`, `server/api/tests/test_app.py`

**Interfaces:**
- Consumes: `Incoming`, `GroupInfo`, `Source`, `Scanner` (Task 5); `MediaCache` (Task 4); `Catalog` (Task 1).
- Produces:
  ```python
  # telegram.py
  SESSION_FILE = "telegram"        # Telethon menambah .session -> /data/telegram.session
  CONFIG_FILE = "telegram.json"    # {"chat_id": int, "title": str}, izin 600
  def topic_of(message) -> int | None          # reply_to.forum_topic -> reply_to_top_id or reply_to_msg_id, selain itu None
  def to_incoming(message, from_bot: bool) -> Incoming
  class TelethonSource:            # memenuhi Source
      def __init__(self, api_id: int, api_hash: str, data_dir: Path) -> None
  def make_source_factory(api_id: int | None, api_hash: str | None, data_dir: Path) -> Callable[[], Source | None]
      # None bila kredensial kosong, CONFIG_FILE tidak ada, atau file sesi tidak ada
  def main(argv: list[str] | None = None) -> int    # python -m pantau.telegram login|logout

  # main.py Settings (tambahan)
  telegram_api_id: int | None = None        # TELEGRAM_API_ID; bukan angka -> None + log peringatan tanpa nilai
  telegram_api_hash: str | None = None      # TELEGRAM_API_HASH
  timezone: str = "Asia/Jakarta"            # PANTAU_TIMEZONE; tidak dikenal -> bawaan + peringatan
  recording_cache_mb: int = 2048            # PANTAU_RECORDING_CACHE_MB

  # create_app parameter baru
  recordings_source: Callable[[], Source | None] | None = None
  # app.state.catalog, app.state.scanner, app.state.media_cache
  ```
- Rincian `to_incoming`:
  - `kind`: `"photo"` bila `message.photo`. `"video"` bila `message.video` atau dokumen dengan `mime_type` diawali `video/`. Selain itu `None`.
  - `taken_at = message.date.timestamp()`, `caption = message.message or ""`.
  - `size`, `duration`, `width`, `height` diambil dari `message.file` (`size`, `duration`, `width`, `height`; boleh `None`).
- `TelethonSource`:
  - `TelegramClient(str(data_dir / SESSION_FILE), api_id, api_hash)` dengan `flood_sleep_threshold = 900`.
  - `connect()` membaca `CONFIG_FILE`, memastikan `is_user_authorized()`, lalu mengembalikan `GroupInfo`.
  - `topics()` memakai `functions.channels.GetForumTopicsRequest` (berhalaman), menghasilkan `{id: title}` tanpa General (id 1).
  - `from_bot` ditentukan dari `await message.get_sender()` dengan cache per `sender_id`.
  - `history` memakai `iter_messages(chat, offset_id=..., min_id=..., reverse=not newest_first)`.
  - `download`:
    - ambil pesan dengan `get_messages(chat, ids=message_id)`;
    - `thumb` untuk foto memilih ukuran bertipe `"m"` bila ada, kalau tidak ukuran terbesar;
    - `full` memakai `download_media(message, file=dest)`;
    - pesan hilang → `FileNotFoundError`.
  - `still_configured()` = `CONFIG_FILE` masih ada.
- CLI `login`:
  - Kredensial kosong → cetak `"Isi TELEGRAM_API_ID dan TELEGRAM_API_HASH di server/.env dulu, lalu buat ulang container api."` dan keluar dengan kode 2.
  - `CONFIG_FILE` sudah ada → cetak `"Sudah tersambung ke grup {title}. Jalankan logout dulu kalau mau ganti."` dan keluar dengan kode 1.
  - Lalu `client.start(phone=..., code_callback=..., password=getpass)` dengan prompt:
    - `"Nomor telepon (format +62...): "`
    - `"Kode dari aplikasi Telegram: "`
    - `"Password verifikasi dua langkah: "`
  - Tampilkan daftar grup bernomor (`iter_dialogs`, hanya `is_group`), dengan tanda "(forum)" bila grup forum. Minta nomor pilihan.
  - Tulis `CONFIG_FILE`, lalu `chmod 600` untuk sesi dan config. Cetak `"Tersambung ke grup {title}. Pemindaian mulai dalam 30 detik."`.
- CLI `logout`:
  - Hapus `CONFIG_FILE`, cetak `"Menunggu pemindai berhenti..."`, lalu tunggu 35 detik.
  - Buka sesi, `log_out()`, hapus file sesi, cetak `"Sesi Telegram dihapus."`.
- `/api/config` menambah `"timezone": settings.timezone`.
- Lifespan:
  - `Catalog(data_dir / "recordings.db")` dan `MediaCache(data_dir / "recordings-cache", recording_cache_mb * 1024 * 1024)` dibuat di `create_app`.
  - Scanner hanya dijalankan bila `start_background`, dengan `recordings_source or make_source_factory(...)`.
- `pyproject.toml`: tambah `"telethon>=1.46,<2"` dan `"tzdata"`, lalu `pip install -e ".[dev]"` di venv.

- [ ] **Step 1: Tulis tes yang gagal.**
  - `test_telegram.py`, memakai `types.SimpleNamespace` sebagai pengganti pesan Telethon:
    - `test_topic_of_forum_reply_header`: `forum_topic=True, reply_to_top_id=None, reply_to_msg_id=4` → 4; `reply_to_top_id=5` → 5; tanpa `reply_to` → `None`; `forum_topic=False` → `None`.
    - `test_to_incoming_photo_video_text`.
    - `test_source_factory_none_without_credentials_or_config` (pakai `tmp_path`).
    - `test_login_refuses_without_credentials` (`main(["login"])` dengan env kosong → 2, pesan tercetak via `capsys`).
    - `test_login_refuses_when_configured` → 1.
  - `test_app.py`:
    - `test_settings_telegram_and_timezone`: `TELEGRAM_API_ID="12"` → 12; `"abc"` → `None`; `PANTAU_TIMEZONE="Mars/Base"` → `"Asia/Jakarta"`; `PANTAU_RECORDING_CACHE_MB="512"` → 512.
    - `test_settings_repr_hides_hash`: `"rahasia"` tidak muncul di `repr(settings)`. Gunakan `field(repr=False)`.
    - `test_config_includes_timezone`.
- [ ] **Step 2:** Jalankan `pytest tests/test_telegram.py tests/test_app.py -q`. Diharapkan: FAIL.
- [ ] **Step 3:** Pasang dependensi, implementasikan `telegram.py`, dan tambahkan Settings serta wiring di `main.py`. Impor Telethon di dalam fungsi atau kelas, supaya tes `to_incoming` tidak bergantung pada koneksi.
- [ ] **Step 4:** Jalankan lagi, lalu jalankan seluruh suite backend. Diharapkan: semua PASS.

### Task 7: API rekaman

**Files:**
- Create: `server/api/pantau/recordings_api.py`
- Modify: `server/api/pantau/main.py` (include router), `server/web/nginx.conf`
- Test: `server/api/tests/test_recordings_api.py`

**Interfaces:**
- Consumes: `can_view` (access.py); `Catalog`, `events_for_day`, `pair_events`, `day_bounds`, `FETCH_MARGIN_S`; `Scanner` (`status`, `topics`, `chat_id`, `source`); `MediaCache`, `MediaFetchError`; `sign_recording`, `verify_recording`; `admin_dependency`.
- Produces `recordings_router(identity, store, catalog, scanner, cache, secret: str | None, tz: ZoneInfo, clock: Callable[[], float] = time.time) -> APIRouter`.

**Endpoint**

`GET /api/recordings?camera=&date=YYYY-MM-DD`
- Kamera tidak ada atau `not can_view(viewer, cam, "sub")` → 404 `"Kamera tidak ditemukan"`.
- Tanggal salah format → 422 `"Tanggal tidak valid"`.
- 200:
  ```json
  {"camera","date","mapped": bool,
   "scan": {"state","backfillDone": bool},
   "events": [{"at": iso, "label", "photo", "thumb", "video", "duration"}]}
  ```
  - URL media berbentuk `/api/recordings/media/{id}?v=full|thumb&exp=..&sig=..`. Isinya `null` bila tidak ada `secret` atau `chat_id`.
  - Kamera tanpa topik → `mapped: false`, `events: []`.

`GET /api/recordings/summary`
- Mengembalikan `{"connected": bool, "today": int, "week": int, "latest": [{"cameraId","cameraName","at","label","thumb","date"}]}`.
- Hanya dihitung dari kamera yang dipetakan dan terlihat oleh viewer. `week` = 7 hari sampai hari ini, termasuk hari ini.
- `latest` = 5 kejadian terbaru yang punya foto, berasal dari `catalog.latest(..., "photo", 5)`.
- `connected` = `chat_id is not None`.

`GET /api/recordings/media/{message_id}?v=&exp=&sig=`
- Urutan cek, semuanya gagal ke 404 `"tidak ditemukan"`:
  1. tanda tangan untuk `chat_id` saat ini sah;
  2. record ada;
  3. topiknya dipetakan ke kamera yang masih ada.
- Lalu ambil file lewat `cache.path(message_id, variant, scanner.source.download)`:
  - `scanner.source is None` dan file belum ada di cache → 503 `"Telegram belum tersambung"`;
  - `MediaFetchError` → 502 `"Gagal mengambil dari Telegram, coba lagi"`.
- Respons berupa `FileResponse` dengan `media_type` `video/mp4` atau `image/jpeg` dan `Cache-Control: private, max-age=3600`. Range ditangani Starlette.
- Untuk video, `v=thumb` diperlakukan sebagai `full`.

`GET /api/admin/recordings` (admin saja)
- Mengembalikan `{"state","message","group","count","oldest","backfillDone","skippedNonBot","topics": [{"id","title","cameraId","cameraName","count"}]}`.
- `topics` menggabungkan `scanner.topics` dengan `catalog.topic_counts()`, sehingga topik yang ada di katalog tapi tidak ada di daftar tetap tampil dengan judul `"Topik {id}"`. General (`None`) tidak ditampilkan.

**nginx:** tambahkan `location /api/recordings/media/` di kedua server, berisi blok proxy yang sama dengan `/api/` ditambah `proxy_buffering off; proxy_read_timeout 180s;`.

- [ ] **Step 1: Tulis tes yang gagal.** Siapkan fixture dengan `create_app(..., start_background=False, firebase=_fb())` dari `test_app.py`. Isi `app.state.catalog`, set `chat_id`, `ENV` ditambah topik (musholla-depan=2 publik, rumah-depan=5 kunci). Scanner diganti stub yang `source`-nya `FakeSource`. Clock dibekukan pada 2026-12-17 12:00 WIB.
  - `test_list_public_camera_events_with_signed_urls`: urutan terbaru dulu; URL `video` berhasil di-GET dengan isi dari `FakeSource`.
  - `test_list_locked_camera_hidden_from_public_and_unpermitted_user` → 404 untuk publik dan `t-adik`, 200 untuk `t-ayah`.
  - `test_list_unmapped_camera_returns_mapped_false`.
  - `test_list_bad_date_422`.
  - `test_media_rejects_bad_or_foreign_signature` (Review Focus 1): sig untuk chat lain → 404; tanpa sig → 404; sig kedaluwarsa → 404; ID pesan yang tidak ada dengan sig sah → 404 (isi respons sama).
  - `test_media_404_after_topic_unmapped` (Review Focus 2).
  - `test_media_range_request`: header `Range: bytes=0-3` → 206 dan 4 byte.
  - `test_media_503_when_disconnected_and_not_cached`, `test_media_502_on_fetch_error`.
  - `test_summary_counts_only_visible_cameras`: publik tidak menghitung `rumah-depan`; admin menghitungnya.
  - `test_admin_status_lists_unmapped_topics` dan `test_admin_status_requires_admin` → 403 untuk user.
- [ ] **Step 2:** Jalankan `pytest tests/test_recordings_api.py -q`. Diharapkan: FAIL.
- [ ] **Step 3:** Implementasikan router, include di `create_app`, dan perbarui nginx.conf.
- [ ] **Step 4:** Jalankan lagi, lalu seluruh suite backend. Diharapkan: semua PASS.

### Task 8: Lib frontend dan halaman Playback

**Files:**
- Create: `src/lib/recordings.ts`, `src/lib/recordings.test.ts`, `src/pages/app/Playback.tsx`, `src/pages/app/Playback.test.tsx`, `src/pages/app/playback/MediaDialog.tsx`
- Modify: `src/lib/api.ts` (`AppConfig.timezone: string`; ekspor `request` sebagai `apiRequest`), `src/main.tsx`, `src/pages/app/AppShell.tsx`, `src/pages/app/AppShell.test.tsx`

**Interfaces:**
- Consumes: endpoint Task 7; `useAppData()` (`config`, `cameras`); `StateMessage`; `OsdLabel`.
- Produces (`recordings.ts`):
  ```ts
  export type ScanState = 'disconnected' | 'scanning' | 'ready' | 'error'
  export type RecordingEvent = { at: string; label: string | null; photo: string | null; thumb: string | null; video: string | null; duration: number | null }
  export type RecordingDay = { camera: string; date: string; mapped: boolean; scan: { state: ScanState; backfillDone: boolean }; events: RecordingEvent[] }
  export type RecordingSummary = { connected: boolean; today: number; week: number; latest: { cameraId: string; cameraName: string; at: string; label: string | null; thumb: string | null; date: string }[] }
  export type AdminRecordingTopic = { id: number; title: string; cameraId: string | null; cameraName: string | null; count: number }
  export type AdminRecordings = { state: ScanState; message: string | null; group: string | null; count: number; oldest: string | null; backfillDone: boolean; skippedNonBot: number; topics: AdminRecordingTopic[] }
  export function getRecordings(cameraId: string, date: string): Promise<RecordingDay>
  export function getRecordingSummary(): Promise<RecordingSummary>
  export function adminRecordings(): Promise<AdminRecordings>
  export function labelText(label: string | null): string
  export function todayIn(timeZone: string, now?: Date): string             // 'YYYY-MM-DD'
  export function shiftDate(date: string, days: number): string
  export function isValidDate(date: string): boolean
  export function timeIn(iso: string, timeZone: string): string             // 'HH.MM.SS' format id-ID
  export function dateLabel(date: string): string                           // 'Rabu, 17 Desember 2026'
  ```

**Perilaku halaman** (`/app/playback?kamera=&tanggal=`)
- **Kendali:**
  - `<select>` berlabel "Kamera" berisi `cameras` yang terlihat oleh viewer. Default ke param `kamera`, atau kamera pertama bila param tidak dikenal.
  - Tombol "Hari sebelumnya" dan "Hari berikutnya" (ikon dengan `aria-label`). "Hari berikutnya" nonaktif pada hari ini.
  - `<input type="date">` berlabel "Tanggal" dengan `max` = hari ini. Tanggal tidak valid atau di masa depan → hari ini.
  - Perubahan ditulis ke URL dengan `replace`.
- **Judul daftar:** `dateLabel(date)` dan "{n} kejadian".
- **Isi daftar:**
  - Terbaru di atas. Render 50 baris dulu; tombol "Tampilkan 50 lagi".
  - Tiap baris: gambar kecil (`loading="lazy"`, 160×90, dibungkus tombol "Lihat foto {jam}"), atau kotak "Tanpa foto".
  - Jam memakai `timeIn` dengan font OSD.
  - `labelText`.
  - Tombol "Putar" (aria `Putar video {jam}`) bila ada video. Bila tidak ada, teks redup "Tanpa video".
- **MediaDialog:**
  - `<dialog>` native dengan `showModal`; Esc dan tombol "Tutup" menutupnya; fokus kembali ke tombol pemicu.
  - Video: `<video controls autoPlay playsInline>` dan `OsdLabel` (nama kamera + jam kejadian).
  - Sampai event `canplay`, tampilkan "Mengambil video dari Telegram…".
  - Event `error` → "Video gagal diambil dari Telegram." dengan tombol "Coba lagi" (memuat ulang `src`).
  - Foto: `<img>` besar dengan OsdLabel yang sama.
- **Keadaan (urut prioritas):**

| Keadaan | Judul | Detail |
|---|---|---|
| kamera memuat / error | ikut pola Live | |
| tidak ada kamera | `emptyCameras(viewer)` | |
| memuat | "Memuat rekaman" | |
| error API | pesan API | tombol "Coba lagi" |
| `scan.state === 'disconnected'` dan tanpa kejadian | "Rekaman belum disambungkan" | admin: "Sambungkan akun Telegram di Kelola → Rekaman."; lainnya: "Pengelola belum menyambungkan rekaman." |
| `mapped === false` | "Kamera ini belum dihubungkan ke topik Telegram" | admin: "Pilih topiknya di Kelola → Kamera."; lainnya: "Rekaman kamera ini belum tersedia." |
| kosong | "Belum ada rekaman di tanggal ini" | bila `scanning && !backfillDone`, tambah "Riwayat grup masih dipindai, rekaman lama muncul bertahap." |

  - Pemberitahuan sebaris "Riwayat grup sedang dipindai, rekaman lama muncul bertahap." tampil di atas daftar yang berisi bila `state === 'scanning' && !backfillDone`.
- **Menu:** urutan menjadi Ringkasan, Peta, Live, Playback (ikon `FilmStrip`), lalu Kelola. `ul` di HP memakai `grid-cols-4` atau `grid-cols-5` sesuai jumlah item.

- [ ] **Step 1: Tulis tes yang gagal.**
  - `recordings.test.ts`:
    - `labelText('person') === 'orang'`, `labelText('truck') === 'truck'`, `labelText(null) === 'gerakan'`.
    - `todayIn('Asia/Jakarta', new Date('2026-12-17T18:30:00Z')) === '2026-12-18'`.
    - `shiftDate('2026-12-01', -1) === '2026-11-30'`.
    - `isValidDate('2026-02-30') === false`.
    - `timeIn('2026-12-17T07:02:11Z','Asia/Jakarta') === '14.02.11'`.
  - `Playback.test.tsx`: mock `getRecordings` dengan `vi.mock('../../lib/recordings', ...)`, sisanya diimpor asli. Kasus:
    - `menampilkan kejadian terbaru dulu dengan label Indonesia`;
    - `Putar membuka dialog video dengan OSD`;
    - `tanpa video menampilkan Tanpa video`;
    - `hari berikutnya nonaktif pada hari ini`;
    - `mengganti kamera menulis ?kamera= dan memuat ulang`;
    - `tanggal masa depan di URL jatuh ke hari ini`;
    - `belum disambungkan: pesan beda untuk admin dan publik`;
    - `kamera belum dipetakan`;
    - `kosong saat memindai menyebut pemindaian`;
    - `Tampilkan 50 lagi menambah baris` (120 kejadian → 50, lalu 100);
    - `error menampilkan Coba lagi`.
  - `AppShell.test.tsx`: menu publik berisi "Playback"; admin berisi 5 item.
- [ ] **Step 2:** Jalankan `bun run test -- src/lib/recordings.test.ts src/pages/app/Playback.test.tsx src/pages/app/AppShell.test.tsx`. Diharapkan: FAIL.
- [ ] **Step 3:** Implementasikan. Baca dulu `.claude/skills/antislop/SKILL.md`, `antislop-ui`, `antislop-copywriting`, `antislop-human`, dan `antislop-layoutmobile`. Umumkan `antislop active: during (session override).` sebelum edit UI pertama.
- [ ] **Step 4:** Jalankan lagi, lalu `bun run test`, `bun run lint`, `bun run build`. Diharapkan: semuanya lolos.

### Task 9: Rekaman di Ringkasan

**Files:**
- Create: `src/pages/app/ringkasan/RekamanRingkas.tsx`
- Modify: `src/pages/app/Ringkasan.tsx`, `src/pages/app/Ringkasan.test.tsx`

**Interfaces:**
- Consumes: `getRecordingSummary`, `labelText`, `timeIn` (Task 8).
- Perilaku:
  - Dimuat sekali saat halaman dibuka.
  - Tidak merender apa pun saat memuat, saat error, atau bila `connected === false`.
  - Bila tersambung: judul "Rekaman", kalimat "{today} kejadian hari ini, {week} dalam 7 hari terakhir", lalu hingga 5 kartu kecil (gambar `thumb` atau kotak "Tanpa foto", nama kamera, jam, label). Tiap kartu adalah tautan ke `/app/playback?kamera={cameraId}&tanggal={date}`, dengan aria `Buka rekaman {kamera} {jam}`.
  - Disisipkan di bawah kalimat jumlah kamera menyala, di atas grid kamera.

- [ ] **Step 1: Tulis tes yang gagal** di `Ringkasan.test.tsx` (mock `getRecordingSummary`):
  - `bagian rekaman tidak tampil bila belum tersambung`;
  - `menampilkan jumlah dan tautan ke playback`;
  - `error ringkasan tidak mengganggu daftar kamera`.
- [ ] **Step 2:** Jalankan `bun run test -- src/pages/app/Ringkasan.test.tsx`. Diharapkan: FAIL.
- [ ] **Step 3:** Implementasikan.
- [ ] **Step 4:** Jalankan lagi dan pastikan suite tetap hijau.

### Task 10: Kelola → Rekaman dan pilihan topik di form kamera

**Files:**
- Create: `src/pages/app/kelola/RekamanTab.tsx`, `src/pages/app/kelola/RekamanTab.test.tsx`
- Modify: `src/pages/app/Kelola.tsx`, `src/pages/app/Kelola.test.tsx`, `src/pages/app/kelola/KameraForm.tsx`, `src/pages/app/kelola/KameraTab.test.tsx`, `src/lib/api.ts`

**Interfaces:**
- Consumes: `adminRecordings` (Task 8); `AdminCamera.telegramTopic: number | null`; `NewCamera.telegramTopic?: number | null`; `CameraUpdate.telegramTopic?: number | null` (Task 3).

**Tab "Rekaman"** (`?tab=rekaman`; navigasi panah tetap berfungsi untuk 3 tab)

Baris status:

| state | Teks |
|---|---|
| disconnected | "Belum disambungkan" |
| scanning | "Memindai riwayat: {count} pesan tercatat, sudah sampai {tanggal oldest}" |
| ready | "Terbaru: {count} pesan tercatat" |
| error | `message` |

Isi lainnya:
- Bila disconnected: petunjuk berbentuk langkah, dengan perintah dalam `<code>` yang bisa dipilih: `docker compose -p pantau exec -it api python -m pantau.telegram login`. Tampilkan `message` bila ada.
- "Grup: {group}" bila ada.
- "Media dari selain bot dilewati: {n}" hanya bila n > 0.
- Tabel topik dengan kolom Topik, Kamera ("Belum dipetakan" bila kosong), dan Pesan.
- Bila ada topik yang belum dipetakan, tampilkan di atas tabel: "{n} topik belum dipetakan. Pilih topiknya di form kamera."
- Tombol "Muat ulang".

**KameraForm:** tambah `<select>` berlabel "Topik Telegram".
- Opsi: "Tidak dihubungkan" (nilai kosong), lalu tiap topik dari `adminRecordings().topics`. Topik yang dipakai kamera lain nonaktif dengan teks "{title} (dipakai {cameraName})".
- Nilai awal = `camera.telegramTopic`.
- Saat daftar topik gagal dimuat atau kosong: select nonaktif dengan hint "Sambungkan Telegram dulu untuk memilih topik." Bila kamera sudah punya topik, tampilkan "Topik {id}" sebagai opsi terpilih.
- Simpan mengirim `telegramTopic` hanya bila nilainya berubah.

- [ ] **Step 1: Tulis tes yang gagal.**
  - `RekamanTab.test.tsx`:
    - `belum disambungkan menampilkan perintah login`;
    - `memindai menampilkan jumlah dan tanggal terlama`;
    - `topik belum dipetakan disebut di atas tabel`;
    - `jumlah media non-bot hanya tampil bila ada`.
  - `Kelola.test.tsx`: `tab Rekaman bisa dipilih dan panah berputar di 3 tab`.
  - `KameraTab.test.tsx`:
    - `form kamera memilih topik dan menyimpan telegramTopic`;
    - `topik yang dipakai kamera lain nonaktif`;
    - `topik tidak bisa dimuat: select nonaktif dengan petunjuk`.
- [ ] **Step 2:** Jalankan tes-tes tersebut. Diharapkan: FAIL.
- [ ] **Step 3:** Implementasikan.
- [ ] **Step 4:** Jalankan `bun run test`, `bun run lint`, `bun run build`. Diharapkan: semuanya lolos.

### Task 11: Verifikasi langsung

**Files:**
- Modify: `docs/pindah-server.md` (sebut `recordings.db`, `recordings-cache`, `telegram.session`, `telegram.json` di volume, lalu catatan bahwa cache boleh tidak ikut dibackup), `README.md` (bagian "Menyambungkan Telegram"), `design.md` (§9: katalog di SQLite, bukan Firestore)

- [ ] **Step 1:** Buat ulang api dan web dengan `docker compose -p pantau up -d --build api web`. Diharapkan: `docker compose -p pantau logs api` menyebut pemindai `disconnected`, tidak ada traceback, dan tidak ada nilai rahasia.
- [ ] **Step 2: Login dilakukan pemilik sendiri.** Pemilik menjalankan `docker compose -p pantau exec -it api python -m pantau.telegram login` di terminal (butuh kode dari HP), lalu memilih grup "CCTV Rumah". Aku menunggu kabar dari pemilik dan tidak mengetik kode apa pun.
- [ ] **Step 3:** Dalam 60 detik, Kelola → Rekaman menampilkan "Memindai riwayat" dengan jumlah yang terus naik. Log hanya berisi jumlah.
- [ ] **Step 4:** Petakan topik di Kelola → Kamera bersama pemilik: Musholla Depan, Musholla Dalam, Rumah Gerbang, dan topik rumah lainnya sesuai pilihan pemilik.
- [ ] **Step 5:** Di Playback dengan akun admin, kejadian hari ini muncul, Putar memutar video, dan seek bekerja. Pastikan Range lewat `curl -I -H "Range: bytes=0-99"` pada URL video → 206.
- [ ] **Step 6:** Periksa akses dengan mode publik (tanpa login) di pintu lokal 8088:
  - kamera rumah tidak ada di pilihan;
  - URL media kamera rumah yang disalin dari sesi admin ditolak setelah `exp` lewat;
  - `/api/recordings?camera=rumah-depan` → 404.
- [ ] **Step 7:** Klik-tembus di lebar 1440 dan 360: Playback, Ringkasan, Kelola → Rekaman. Pastikan tidak ada overflow dan kontras AA terpenuhi.
- [ ] **Step 8:** Perbarui tiga dokumen di atas, lalu jalankan seluruh suite backend dan frontend sekali lagi. Diharapkan: semua hijau.
