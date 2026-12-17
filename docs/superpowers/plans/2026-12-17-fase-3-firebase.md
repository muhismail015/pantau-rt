# Fase 3: Login Firebase, Peran, dan Kelola Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keluarga pemilik login dan melihat kamera yang diizinkan (termasuk kamera rumah), admin mengelola kamera dan user dari dashboard, dan publik tetap hanya melihat kamera publik.

**Architecture:** Frontend login lewat Firebase Auth (SDK dimuat lazy), lalu mengirim ID token sebagai `Authorization: Bearer` ke `api`, hls.js, dan WHEP. `api` memverifikasi token (firebase-admin), membaca profil `users/{uid}` di Firestore, dan memakai satu fungsi akses `can_view` untuk daftar kamera, gambar diam (URL bertanda tangan), dan hook MediaMTX. Kamera tetap di `data/cameras.json`. Main stream diblokir nginx di pintu publik.

**Tech Stack:** FastAPI + `firebase-admin>=6.5` (baru); React 19 + `firebase` JS SDK (modul `firebase/app` dan `firebase/auth` saja, baru); sisanya sama dengan fase 2 (hls.js, react-router, vitest, pytest, respx). Hook MediaMTX tidak tahu pintu masuk, jadi `can_view` di hook mengizinkan `main` untuk akun berizin; batas "main hanya lewat lokal" dijaga nginx (Task 5) dan oleh API yang tidak memberi `hlsMain` di pintu publik (Task 2).

**Spec:** `docs/superpowers/specs/2026-12-17-fase-3-firebase-design.md` (utama), `design.md` §5-§8, `agent.md`. Aturan antislop mode **during** (`.claude/skills/antislop*/SKILL.md`) untuk semua UI dan teks.

## Global Constraints

- Commit hanya kalau pemilik meminta (belum). Deploy tetap ditunda; uji lokal dengan Docker compose `-p pantau`.
- Rahasia tidak pernah masuk git, log, respons API, atau browser: `server/.env`, `server/secrets/`, isi `FIREBASE_SERVICE_ACCOUNT_JSON`, URL RTSP utuh (selalu `mask_rtsp`/`scrub_rtsp`). Jangan membuka `server/.env` untuk dibaca.
- Kamera tetap di `data/cameras.json`; Firestore hanya `users/{uid}`: `username`, `role` (`admin`|`user`), `allowedCameraIds`, `disabled`, `createdAt`. Frontend tidak membaca Firestore.
- Email sintetis `<username>@pantau.local`. Username `^[a-z0-9][a-z0-9._-]{2,31}$` (huruf kecil), password minimal 8 karakter.
- Kamera baru selalu privat dan tidak terkunci. Melepas kunci wajib `confirmUnlock: true`. Kamera terkunci tidak bisa dijadikan publik.
- Main stream hanya untuk akun login lewat pintu lokal; nginx pintu publik menolak `^/stream/[^/]+/main/` (403).
- Tanpa kredensial Firebase, api tetap jalan mode publik saja: `firebase: null`, endpoint admin `503`, token apa pun `401`.
- Tes tidak pernah memanggil Firebase sungguhan; verifikasi token, direktori user, dan admin Auth disuntikkan sebagai antarmuka (fake di tes).
- Teks UI Bahasa Indonesia, tanpa em dash, tanpa CTA generik. Label yang dikunci (spec): "Masuk dengan akun", "Username", "Password", "Masuk", "Batal", "Keluar", "Kelola", "Kamera", "User", "Tambah kamera", "Tes koneksi", "Simpan", "Hapus kamera", "Lepas kunci privat", "Buat user", "Nonaktifkan", "Aktifkan", "Hapus user", "Utama", "Sub". Pesan login: "Username atau password salah", "Akun ini dinonaktifkan", "Terlalu banyak percobaan, coba lagi beberapa menit lagi", "Tidak bisa menghubungi server login", "Sesi berakhir, silakan masuk lagi".
- Dashboard tetap ENERGY 1 / RHYTHM 1 / MOTION 1; setiap tampilan data punya keadaan memuat, kosong, error; kontrol bisa dipakai keyboard, fokus terlihat, target 44px, tanpa overflow di 360px.
- SDK Firebase tidak boleh masuk bundle awal halaman publik (dimuat dengan `import()`).

## Review Focus

- Akun dinonaktifkan saat token lamanya (berlaku sampai 1 jam) masih dipegang: API dan hook harus menolak dalam 30 detik (cache profil), bukan menunggu token kedaluwarsa. Tes di Task 1.
- Kamera dihapus padahal masih ada di `allowedCameraIds` user, atau id asing di izin: tidak error, id diabaikan, lalu dibersihkan. Tes di Task 1 dan Task 4.
- Menonton HLS lebih dari 1 jam: hls.js harus meminta token terbaru di setiap permintaan, bukan memakai token saat mulai. Tes di Task 7.
- Admin menghapus, menonaktifkan, atau menurunkan dirinya sendiri atau admin terakhir: `409` dengan pesan, tidak terkunci. Tes di Task 3.
- URL gambar diam bertanda tangan yang kedaluwarsa, diubah, atau dipakai untuk kamera lain: `404`. Tes di Task 2.

---

### Task 1: Identitas viewer, akses, dan hook dengan token

**Files:**
- Create: `server/api/pantau/identity.py`, `server/api/pantau/firebase.py`, `server/api/tests/fakes.py`, `server/api/tests/test_identity.py`
- Modify: `server/api/pantau/access.py`, `server/api/pantau/main.py` (hook + Settings), `server/api/pyproject.toml` (`firebase-admin>=6.5`), `server/api/tests/test_access.py`, `server/api/tests/test_app.py`

**Interfaces:**
- Produces (`identity.py`):
  - `Role = Literal["admin", "user"]`
  - `@dataclass(frozen=True) class UserProfile: uid: str; username: str; role: Role; allowed_camera_ids: tuple[str, ...]; disabled: bool`
  - `@dataclass(frozen=True) class Viewer: uid: str; username: str; role: Role; allowed_camera_ids: frozenset[str]` dengan properti `is_admin`.
  - `class TokenVerifier(Protocol): def verify(self, token: str) -> str` (mengembalikan uid; melempar `InvalidToken`).
  - `class UserDirectory(Protocol)`: `get(uid) -> UserProfile | None`, `list() -> list[UserProfile]`, `put(profile: UserProfile) -> None`, `delete(uid) -> None`, `remove_camera(camera_id) -> None`.
  - `class AuthFailure(Exception): status: int; message: str`
  - `class Identity`: `__init__(verifier: TokenVerifier | None, directory: UserDirectory | None, profile_ttl_s: float = 30, token_ttl_s: float = 60, clock=time.monotonic)`; `enabled: bool`; `viewer_from_header(authorization: str | None) -> Viewer | None` (None = publik; melempar `AuthFailure(401, ...)` atau `AuthFailure(403, "Akun ini dinonaktifkan")`); `viewer_from_token(token: str) -> Viewer | None` untuk hook (None kalau tidak valid, tanpa exception); `invalidate(uid)`.
- Produces (`access.py`): `can_view(viewer: Viewer | None, camera: Camera, variant: Variant) -> bool`; `AuthRequest` menambah `token: str | None`, `query: str = ""`; `is_allowed(req, store, internal_secret=None, identity: Identity | None = None) -> bool`.
- Produces (`firebase.py`): `@dataclass class FirebaseServices: verifier: TokenVerifier; directory: UserDirectory; accounts: AccountAdmin; web_config: dict[str, str] | None`; `load_firebase(env: Mapping[str, str]) -> FirebaseServices | None` (pakai `FIREBASE_SERVICE_ACCOUNT_JSON` lalu `GOOGLE_APPLICATION_CREDENTIALS`; kalau tidak ada keduanya: `None` + satu `log.warning`). `AccountAdmin` didefinisikan di Task 3; di task ini cukup kelas Firebase-nya dan Protocol-nya di `identity.py`.
- Produces (`tests/fakes.py`): `FakeVerifier(tokens: dict[str, str])`, `FakeDirectory(profiles)`, `FakeAccounts()` (diisi di Task 3).

- [ ] **Step 1: Tulis tes yang gagal** (`test_identity.py`, `test_access.py`)
  - `test_no_header_is_public`: `viewer_from_header(None) is None`.
  - `test_valid_token_gives_viewer`: token `t-ayah` → `Viewer(username="ayah", role="user", allowed_camera_ids={"rumah-depan"})`.
  - `test_bad_token_401`: token asing → `AuthFailure.status == 401`.
  - `test_disabled_profile_403_within_ttl`: profil diubah `disabled=True` di FakeDirectory, jam fake maju 31 detik → `AuthFailure.status == 403` dan pesan "Akun ini dinonaktifkan" (Review Focus 1).
  - `test_identity_disabled_rejects_any_token`: `Identity(None, None)` → header Bearer apa pun → 401; tanpa header → None.
  - `test_can_view_matrix`: publik hanya `sub` kamera publik; user: kamera publik + izinnya, `sub` dan `main`; id asing di izin diabaikan (Review Focus 2); admin semua.
  - `test_hook_token_from_field_and_query`: `AuthRequest("read","rumah-depan/sub", token="t-ayah")` diizinkan; `query="token=t-ayah"` tanpa field token juga diizinkan; token user yang tidak berizin ditolak; `publish` dengan token user ditolak.
  - `test_hook_disabled_user_denied` lewat `/api/mediamtx/auth` di `test_app.py`.
- [ ] **Step 2: Jalankan, pastikan gagal** — Run: `cd server/api && .venv/Scripts/python -m pytest -q tests/test_identity.py tests/test_access.py` — Expected: FAIL (ImportError).
- [ ] **Step 3: Implementasi** `identity.py`, `can_view`, perluasan `is_allowed` (token dari field, cadangan `parse_qs(query)["token"]`), `firebase.py` (`FirebaseVerifier` memakai `auth.verify_id_token(token, check_revoked=False)`; `FirestoreDirectory` koleksi `users`). `create_app` menerima `firebase: FirebaseServices | None = None` dan membuat `Identity`; hook meneruskan `token` dan `query` dari body. Tambah `firebase-admin>=6.5` ke `pyproject.toml` dan pasang di `.venv`.
- [ ] **Step 4: Jalankan semua tes backend** — Run: `.venv/Scripts/python -m pytest -q` — Expected: semua PASS.

---

### Task 2: API mengikuti viewer (config, daftar kamera, gambar diam, atur titik)

**Files:**
- Create: `server/api/pantau/signing.py`, `server/api/tests/test_signing.py`
- Modify: `server/api/pantau/main.py`, `server/api/tests/test_app.py`

**Interfaces:**
- Consumes: `Identity`, `Viewer`, `can_view` (Task 1).
- Produces (`signing.py`): `sign_snapshot(camera_id: str, secret: str, now: float, ttl_s: int = 900) -> str` (mengembalikan query `exp=<int>&sig=<hex>`); `verify_snapshot(camera_id: str, exp: str, sig: str, secret: str, now: float) -> bool` (HMAC-SHA256 atas `f"{camera_id}:{exp}"`, `hmac.compare_digest`).
- Produces (HTTP):
  - `GET /api/config` → `{entry, map, firebase: {apiKey, authDomain, projectId, appId} | null, viewer: {username, role} | null}`. Error identitas: 401/403 dengan `{"detail": message}`.
  - `GET /api/cameras` → item `{id, name, lat, lng, online, snapshotAt, snapshot: str | null, hls, whep, hlsMain: str | null, whepMain: str | null}` ditambah `isPublic`, `lockedPrivate` hanya untuk admin. `hlsMain`/`whepMain` hanya kalau viewer login dan `entry == "local"`.
  - `GET /api/cameras/{id}/snapshot.jpg?exp=&sig=`: kamera publik tanpa tanda tangan; selain itu wajib tanda tangan valid; gagal → 404.
  - `PATCH /api/cameras/{id}/location`: admin saja (`403` "Atur titik khusus admin"); kamera apa pun yang ada.
  - Settings: `firebase_web: dict | None` dari `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN`, `FIREBASE_WEB_PROJECT_ID`, `FIREBASE_WEB_APP_ID` (semua harus terisi, kalau tidak `None`). `firebase` di config `null` juga kalau `Identity.enabled` salah.

- [ ] **Step 1: Tulis tes yang gagal**
  - `test_sign_roundtrip`, `test_sign_expired`, `test_sign_wrong_camera`, `test_sign_tampered` (Review Focus 5).
  - `test_cameras_user_sees_allowed_private`: Bearer `t-ayah` → `["musholla-depan","rumah-depan"]`; `rumah-depan.snapshot` mengandung `sig=`; publik tetap `["musholla-depan"]`; tidak ada kunci `mainUrl`/`subUrl` di respons mana pun.
  - `test_main_urls_only_local_and_logged_in`: lokal+login → `hlsMain == "/stream/rumah-depan/main/index.m3u8"`; publik+login → `None`; lokal tanpa login → `None`.
  - `test_admin_sees_flags`: admin punya `isPublic`/`lockedPrivate`; user tidak.
  - `test_snapshot_private_needs_signature`: tanpa sig 404; sig valid 200; sig kedaluwarsa 404.
  - `test_location_admin_only`: tanpa login lokal → 403; user → 403; admin lewat pintu publik → 200 untuk `rumah-depan`. Ganti tes fase 2 yang mengharuskan pintu lokal.
  - `test_config_firebase_and_viewer`: env web lengkap + identity aktif → `firebase.apiKey` ada, `viewer == {"username":"ayah","role":"user"}`; tanpa services → `firebase is None`.
  - `test_disabled_token_on_cameras_403`.
- [ ] **Step 2: Jalankan, pastikan gagal** — Expected: FAIL.
- [ ] **Step 3: Implementasi** — dependensi FastAPI `viewer(request) -> Viewer | None` yang mengubah `AuthFailure` jadi `JSONResponse(status, {"detail": message})`; `_camera_view(c, viewer, entry)` menggantikan `_public_camera`. `PANTAU_INTERNAL_SECRET` kosong → kamera non-publik dapat `snapshot: null` (tidak bisa ditandatangani).
- [ ] **Step 4: Jalankan semua tes backend** — Expected: PASS.

---

### Task 3: Kelola user (API, pengaman admin terakhir, CLI admin pertama)

**Files:**
- Create: `server/api/pantau/users.py`, `server/api/tests/test_users.py`
- Modify: `server/api/pantau/identity.py` (Protocol `AccountAdmin`), `server/api/pantau/firebase.py` (`FirebaseAccounts`), `server/api/pantau/main.py` (pasang router), `server/api/tests/fakes.py`

**Interfaces:**
- Consumes: `Identity`, `UserDirectory`, `UserProfile` (Task 1); dependensi `viewer` (Task 2).
- Produces:
  - `class AccountAdmin(Protocol)`: `create(email: str, password: str) -> str` (uid; melempar `AccountExists`), `set_password(uid, password)`, `set_disabled(uid, disabled: bool)`, `delete(uid)`.
  - `email_for(username: str) -> str` → `f"{username}@pantau.local"`; `USERNAME_RE`.
  - `users_router(identity, directory, accounts, store) -> APIRouter` prefix `/api/admin/users`:
    - `GET` → `[{uid, username, role, allowedCameraIds, disabled}]` urut username.
    - `POST {username, password, role, allowedCameraIds}` → 201; username terpakai → 409 "Username sudah dipakai"; validasi → 422 dengan pesan Indonesia.
    - `PATCH /{uid} {password?, role?, allowedCameraIds?, disabled?}`.
    - `DELETE /{uid}` → 204.
    - Pengaman (409): "Admin tidak bisa menonaktifkan atau menghapus akunnya sendiri"; "Harus ada minimal satu admin aktif" (hapus, nonaktifkan, atau turunkan admin aktif terakhir).
    - Id kamera di `allowedCameraIds` harus ada di store (422 "Kamera tidak dikenal: <id>").
    - Setiap perubahan memanggil `identity.invalidate(uid)`.
    - Tanpa Firebase → 503 "Login belum dipasang di server".
  - CLI: `python -m pantau.users create-admin <username>` (password via `getpass`, dua kali; kalau username sudah ada: reset password dan jadikan admin aktif). Keluar kode 1 dengan pesan kalau Firebase tidak terpasang.

- [ ] **Step 1: Tulis tes yang gagal** (`test_users.py` memakai FakeDirectory/FakeAccounts lewat `create_app(..., firebase=FirebaseServices(...))`)
  - `test_non_admin_403`, `test_no_token_401`, `test_firebase_missing_503`.
  - `test_create_user_and_login_works`: POST lalu token baru untuk uid itu di FakeVerifier → `/api/cameras` berisi kamera izinnya.
  - `test_duplicate_username_409`, `test_bad_username_422`, `test_short_password_422`, `test_unknown_camera_422`.
  - `test_cannot_disable_or_delete_self_409`, `test_last_admin_cannot_be_demoted_409` (Review Focus 4).
  - `test_disable_takes_effect_immediately`: PATCH `disabled: true` → token user itu langsung 403 di `/api/cameras` (invalidate, tanpa menunggu TTL).
  - `test_cli_create_admin` memanggil fungsi `create_admin(username, password, directory, accounts)` langsung.
- [ ] **Step 2: Jalankan, pastikan gagal** — Expected: FAIL.
- [ ] **Step 3: Implementasi** `users.py`, `FirebaseAccounts` (`firebase_admin.auth.create_user/update_user/delete_user`, `EmailAlreadyExistsError` → `AccountExists`), `FakeAccounts`.
- [ ] **Step 4: Jalankan semua tes backend** — Expected: PASS.

---

### Task 4: Kelola kamera (API tambah/ubah/hapus/tes, sinkron langsung)

**Files:**
- Create: `server/api/pantau/admin_cameras.py`, `server/api/tests/test_admin_cameras.py`
- Modify: `server/api/pantau/cameras.py` (`CameraStore.add`, `CameraStore.delete`, `slugify_id`), `server/api/pantau/mediamtx.py` (`sync_forever` menerima `wake: asyncio.Event | None`), `server/api/pantau/main.py`, `server/api/tests/test_cameras.py`, `server/api/tests/test_mediamtx.py`

**Interfaces:**
- Consumes: dependensi `viewer` (Task 2), `UserDirectory.remove_camera` (Task 1), `probe_url` dan `mask_rtsp` (fase 1).
- Produces:
  - `slugify_id(name: str, taken: set[str]) -> str` (huruf kecil, non-alfanumerik jadi `-`, rapikan; bentrok → `-2`, `-3`; kosong → `kamera`).
  - `CameraStore.add(camera: Camera) -> Camera` (`order` = maks + 1); `CameraStore.delete(camera_id) -> None` (`CameraNotFound`).
  - `admin_cameras_router(store, status, directory, wake: asyncio.Event, probe=probe_url) -> APIRouter` prefix `/api/admin/cameras`:
    - `GET` → `[{id, name, mainUrl: masked, subUrl: masked | null, isPublic, lockedPrivate, transcodeSub, lat, lng, online}]`.
    - `POST {name, mainUrl, subUrl?, transcodeSub?}` → 201, privat dan tidak terkunci.
    - `PATCH /{id} {name?, mainUrl?, subUrl?: str | null, transcodeSub?, isPublic?, lockedPrivate?, confirmUnlock?}`: string kosong = tidak diubah; `subUrl: null` = hapus; melepas kunci tanpa `confirmUnlock: true` → 409 "Konfirmasi dulu untuk melepas kunci privat"; publik saat terkunci → 409 "Lepas kunci privat dulu".
    - `DELETE /{id}` → 204: hapus dari store, hapus `snapshots/<id>.jpg`, `directory.remove_camera(id)` (kalau Firebase terpasang).
    - `POST /test {mainUrl} | {id}` → `{reachable, codec, width, height, playable, message}`; `playable = codec in {"h264"}`; jalan di thread dengan batas 10 detik; `message` lewat `scrub_rtsp`.
    - Setiap perubahan memanggil `wake.set()`; `sync_forever` bangun lebih awal kalau `wake` diset.
  - Respons tidak pernah memuat URL RTSP utuh.

- [ ] **Step 1: Tulis tes yang gagal**
  - `test_slugify_id` (`"Teras Belakang"` → `teras-belakang`; bentrok → `teras-belakang-2`; `"!!!"` → `kamera`).
  - `test_add_and_delete_store`.
  - `test_create_camera_private_and_masked`: respons tanpa password (`"SECRETPW" not in r.text`), `isPublic is False`.
  - `test_patch_empty_url_unchanged_and_null_clears_sub`.
  - `test_unlock_requires_confirm_409`, `test_public_while_locked_409`.
  - `test_delete_removes_from_users_and_snapshot` (Review Focus 2).
  - `test_test_connection_reports_codec` memakai probe fake (h264 → playable; hevc → playable False; gagal → reachable False, message tanpa password).
  - `test_changes_wake_sync` (`wake.is_set()` setelah POST/PATCH/DELETE).
  - `test_non_admin_403` dan tanpa login 401.
  - `test_sync_forever_wakes_early` di `test_mediamtx.py`.
- [ ] **Step 2: Jalankan, pastikan gagal** — Expected: FAIL.
- [ ] **Step 3: Implementasi.**
- [ ] **Step 4: Jalankan semua tes backend** — Expected: PASS.

---

### Task 5: nginx, compose, env, dan aturan Firestore

**Files:**
- Modify: `server/web/nginx.conf`, `server/docker-compose.yml`, `server/.env.example`, `.gitignore`
- Create: `server/firestore.rules`, `docs/firebase-setup.md`

**Nilai yang dikunci:**
- nginx kedua server: `location = /api/mediamtx/auth { return 404; }`. Server 8080: `location ~ ^/stream/[^/]+/main/ { return 403; }` sebelum `location /stream/`.
- nginx kedua server meneruskan header `Authorization` ke api dan mediamtx (default nginx sudah meneruskan; pastikan tidak ada `proxy_set_header Authorization ""`).
- compose `api`: env `GOOGLE_APPLICATION_CREDENTIALS: /run/secrets/firebase.json` hanya kalau file ada. Karena compose tidak bisa bersyarat, pakai volume `./secrets:/run/secrets:ro` (folder `server/secrets/` dibuat dengan `.gitkeep` yang di-commit nanti, isinya di-ignore) dan `firebase.py` mengabaikan path yang tidak ada.
- `.env.example` menambah: `FIREBASE_WEB_API_KEY=`, `FIREBASE_WEB_AUTH_DOMAIN=`, `FIREBASE_WEB_PROJECT_ID=`, `FIREBASE_WEB_APP_ID=`, `FIREBASE_SERVICE_ACCOUNT_JSON=` (komentar: isi JSON satu baris, dipakai di Dokploy), `GOOGLE_APPLICATION_CREDENTIALS=/run/secrets/firebase.json`.
- `.gitignore`: `server/secrets/*` dan `!server/secrets/.gitkeep`.
- `firestore.rules`: `rules_version = '2'; service cloud.firestore { match /databases/{db}/documents { match /{doc=**} { allow read, write: if false; } } }`.
- `docs/firebase-setup.md`: langkah pemilik dari spec (bagian "Langkah pemilik"), dengan perintah `docker compose -p pantau exec api python -m pantau.users create-admin <username>`.

- [ ] **Step 1: Tulis file.**
- [ ] **Step 2: Build dan cek** — Run: `cd server && docker compose -p pantau up -d --build web api mediamtx` lalu `docker compose -p pantau exec -T web nginx -t` — Expected: sukses.
- [ ] **Step 3: Cek rute** — dari dalam `web`: `wget -S -qO- http://127.0.0.1:8080/stream/musholla-depan/main/index.m3u8` → `403`; `/api/mediamtx/auth` di 8080 dan 8081 → `404`; `curl http://127.0.0.1:8088/api/config` → `"firebase":null` (belum ada kredensial) dan `"viewer":null`; kamera publik tetap bisa diputar lewat `/stream/musholla-depan/sub/`.

---

### Task 6: Frontend inti login (auth lazy, klien API dengan token)

**Files:**
- Create: `src/lib/auth.ts`, `src/lib/auth.test.ts`, `src/lib/useSession.ts`
- Modify: `package.json` (`firebase`), `src/lib/api.ts`, `src/lib/api.test.ts`, `src/lib/useApi.ts`

**Interfaces:**
- Produces (`auth.ts`):
  - `type FirebaseWebConfig = { apiKey: string; authDomain: string; projectId: string; appId: string }`
  - `type SessionUser = { uid: string; username: string }`
  - `type LoginErrorCode = 'wrong-credentials' | 'disabled' | 'too-many' | 'network'`; `class LoginError extends Error { code: LoginErrorCode }`
  - `configureAuth(config: FirebaseWebConfig | null): void`
  - `signIn(username: string, password: string): Promise<SessionUser>` (lazy `import('firebase/auth')`, email `${username.trim().toLowerCase()}@pantau.local`, peta kode Firebase: `auth/invalid-credential`/`auth/wrong-password`/`auth/user-not-found`/`auth/invalid-email` → `wrong-credentials`, `auth/user-disabled` → `disabled`, `auth/too-many-requests` → `too-many`, `auth/network-request-failed` → `network`). Mengisi `localStorage["pantau.session"]="1"`.
  - `signOut(): Promise<void>` (hapus tanda sesi).
  - `getToken(forceRefresh?: boolean): Promise<string | null>` (null kalau tidak login; tidak memuat SDK kalau tanda sesi tidak ada).
  - `hasSessionHint(): boolean`
  - `onSessionChange(cb: (u: SessionUser | null) => void): () => void`
- Produces (`api.ts`):
  - `Camera` menambah `snapshot: string | null; hlsMain: string | null; whepMain: string | null; isPublic?: boolean; lockedPrivate?: boolean`. `snapshotUrl(c)` mengembalikan `c.snapshot`.
  - `AppConfig` menambah `firebase: FirebaseWebConfig | null; viewer: { username: string; role: 'admin' | 'user' } | null`.
  - `request` menambah header `Authorization: Bearer <token>` kalau `getToken()` ada; 401 → `getToken(true)` lalu ulang sekali; masih 401 → `signOut()`, kirim event `pantau:session-expired` di `window`, lempar `ApiError(401, "Sesi berakhir, silakan masuk lagi")`.
  - Fungsi admin: `adminListCameras()`, `adminCreateCamera(body)`, `adminUpdateCamera(id, body)`, `adminDeleteCamera(id)`, `adminTestCamera(body)`, `adminListUsers()`, `adminCreateUser(body)`, `adminUpdateUser(uid, body)`, `adminDeleteUser(uid)` dengan tipe `AdminCamera`, `AdminUser`, `TestResult` sesuai bentuk JSON Task 3-4.
- Produces (`useSession.ts`): `useSession(): { state: 'loading' | 'ready'; user: SessionUser | null }`.

- [ ] **Step 1: Tulis tes yang gagal** (mock `firebase/auth` dan `firebase/app` dengan `vi.mock`)
  - `signIn` memetakan setiap kode error ke `LoginError.code`; berhasil mengisi tanda sesi dan memakai email `ayah@pantau.local` dari input `" Ayah "`.
  - `getToken` tanpa tanda sesi mengembalikan null dan tidak memanggil `import('firebase/auth')` (spy pada mock factory).
  - `request` menambah header Bearer; 401 lalu sukses setelah refresh memanggil `getToken(true)` sekali; 401 dua kali memanggil `signOut` dan event `pantau:session-expired`.
- [ ] **Step 2: Jalankan, pastikan gagal** — Run: `bun run test src/lib` — Expected: FAIL.
- [ ] **Step 3: Implementasi**; `bun add firebase`.
- [ ] **Step 4: Jalankan** `bun run test`, `bun run lint`, `bun run build` — Expected: PASS; build: chunk awal (`index-*.js`) tidak berisi string `firebase` (`grep -L firebase dist/assets/index-*.js` mencetak nama file).

---

### Task 7: Pemutar dengan token dan main stream

**Files:**
- Modify: `src/lib/players.ts`, `src/lib/players.test.ts`, `src/components/CameraPlayer.tsx`, `src/components/CameraPlayer.test.tsx`, `src/pages/app/Live.tsx`, `src/pages/app/Live.test.tsx`

**Interfaces:**
- Consumes: `getToken` (Task 6), `Camera.hlsMain/whepMain` (Task 6).
- Produces:
  - `PlayOptions` menambah `getToken?: () => Promise<string | null>`.
  - `startHls`: hls.js `xhrSetup(xhr)` memasang `Authorization: Bearer` dari token terbaru di setiap permintaan (ambil token sebelum `loadSource`, perbarui token yang dipakai `xhrSetup` lewat `getToken()` tiap 4 menit selama berjalan). Pemutar bawaan memakai `url + "?token=" + encodeURIComponent(token)`.
  - `startWhep`: header `Authorization: Bearer` pada POST dan DELETE.
  - `startPlayer(entry, cam, video, opts, impl)` tidak berubah bentuk; `CameraPlayer` menambah prop `quality?: 'sub' | 'main'` (default `sub`) yang memilih `hls/whep` atau `hlsMain/whepMain`.
  - Dialog Live: kalau `camera.hlsMain` ada, tampilkan pilihan "Utama" dan "Sub" (`role="radiogroup"`, default "Utama"); ganti kualitas memulai ulang pemutar.

- [ ] **Step 1: Tulis tes yang gagal**
  - `xhrSetup` memakai token terbaru: token fake berubah dari `a` ke `b` setelah tick refresh → permintaan berikutnya memakai `Bearer b` (Review Focus 3; mock modul `hls.js` dengan kelas fake yang menyimpan config).
  - Pemutar bawaan (Hls.isSupported false) memakai `?token=`.
  - WHEP POST membawa header Bearer.
  - `CameraPlayer quality="main"` memanggil `startPlayer` dengan kamera yang `hls` = `hlsMain`.
  - Live: kamera dengan `hlsMain` menampilkan radio "Utama" terpilih; tanpa `hlsMain` tidak ada pilihan.
- [ ] **Step 2: Jalankan, pastikan gagal.**
- [ ] **Step 3: Implementasi.**
- [ ] **Step 4: Jalankan** `bun run test` dan `bun run lint` — Expected: PASS.

---

### Task 8: Form login di halaman awal dan kerangka dashboard sadar sesi

**Files:**
- Modify: `src/pages/Landing.tsx`, `src/pages/Landing.test.tsx`, `src/pages/app/AppShell.tsx`, `src/pages/app/AppShell.test.tsx`, `src/pages/app/Peta.tsx`, `src/pages/app/Peta.test.tsx`, `src/main.tsx`
- Create: `src/pages/app/AdminOnly.tsx`

**Interfaces:**
- Consumes: `signIn`, `signOut`, `LoginError`, `configureAuth`, `hasSessionHint` (Task 6); `AppConfig.viewer/firebase` (Task 6).
- Produces:
  - Landing: `getConfig()` dimuat saat halaman dibuka (gagal → tombol tetap aktif tapi submit menampilkan "Tidak bisa menghubungi server login"). `firebase === null` → tombol "Masuk dengan akun" nonaktif + "Belum tersedia" (perilaku fase 2). Kalau ada: klik membuka form di tempat (fokus ke "Username"), submit memanggil `signIn` lalu `navigate('/app')`; tombol "Masuk" menampilkan "Memeriksa..." dan nonaktif selama proses; error tampil `role="alert"` dengan teks dari Global Constraints; "Batal" menutup form dan mengembalikan fokus ke tombol pemicu.
  - AppShell: label header `viewer.username` (+ " (admin)") atau "Mode publik"; "Keluar" = tombol yang memanggil `signOut()` lalu `navigate('/')` saat login, tetap tautan `/` saat publik; nav menambah "Kelola" (`/app/kelola`, ikon `GearSix`) hanya untuk admin; event `pantau:session-expired` → navigasi ke `/` dengan `state: { notice: 'Sesi berakhir, silakan masuk lagi' }` yang ditampilkan Landing (`role="status"`).
  - `AdminOnly({children})`: selain admin menampilkan `StateMessage kind="empty" title="Halaman ini khusus admin"`.
  - Rute `/app/kelola` lazy (`Kelola`, Task 9) dibungkus `AdminOnly`.
  - Peta: tombol "Atur titik" hanya kalau `config.viewer?.role === 'admin'` (ganti syarat `entry === 'local'`).

- [ ] **Step 1: Tulis tes yang gagal**
  - Landing: `firebase: null` → tombol nonaktif + "Belum tersedia"; ada config → klik membuka form, label "Username"/"Password" terhubung ke input; `signIn` reject `LoginError('wrong-credentials')` → alert "Username atau password salah"; sukses → navigasi `/app`; "Batal" mengembalikan fokus.
  - AppShell: viewer admin → nav empat tautan termasuk `/app/kelola` dan label "ibu (admin)"; viewer user → tiga tautan dan label "ayah"; klik "Keluar" saat login memanggil `signOut`.
  - Peta: viewer admin (pintu publik) → tombol "Atur titik" ada; publik lokal tanpa login → tidak ada.
- [ ] **Step 2: Jalankan, pastikan gagal.**
- [ ] **Step 3: Implementasi.**
- [ ] **Step 4: Jalankan** `bun run test` dan `bun run lint` — Expected: PASS.

---

### Task 9: Halaman Kelola, tab Kamera

**Files:**
- Create: `src/pages/app/Kelola.tsx`, `src/pages/app/kelola/KameraTab.tsx`, `src/pages/app/kelola/KameraForm.tsx`, `src/pages/app/kelola/ConfirmDialog.tsx`, `src/pages/app/kelola/KameraTab.test.tsx`

**Interfaces:**
- Consumes: fungsi admin kamera dan tipe `AdminCamera`, `TestResult` (Task 6).
- Produces:
  - `Kelola`: judul "Kelola", tab "Kamera" dan "User" (`role="tablist"`, panah kiri/kanan berpindah tab, tab aktif di query `?tab=kamera|user`).
  - `ConfirmDialog({title, body, confirmLabel, tone: 'danger' | 'normal', onConfirm, onClose})` memakai `<dialog>` seperti Live (fokus ke tombol batal, Escape menutup, fokus kembali).
  - KameraTab: daftar kamera (nama, status menyala/mati/belum dicek, "Publik"/"Privat", ikon kunci dengan teks, "Transcode"); "Tambah kamera" membuka `KameraForm` (mode tambah); "Ubah" membuka form ubah; saklar publik (`role="switch"`, nonaktif saat terkunci dengan teks "Lepas kunci privat dulu"); "Lepas kunci privat" lewat `ConfirmDialog` menyebut nama kamera, mengirim `confirmUnlock: true`; "Kunci privat" langsung; "Hapus kamera" lewat `ConfirmDialog` tone danger dengan teks "Kamera ini juga hilang dari izin semua user."
  - KameraForm: "Nama", "URL utama" (wajib saat tambah; saat ubah placeholder = URL tersamar dan kosong berarti tidak diubah), "URL sub (opsional)", centang "Hapus URL sub" (mode ubah, hanya kalau ada URL sub), centang "Buat sub-stream 640x360 di server", tombol "Tes koneksi" (menampilkan `codec`, `width`x`height`, dan "Bisa diputar browser" atau "Codec ini tidak bisa diputar browser, pakai H.264 di pengaturan kamera"), "Simpan", "Batal". Error server tampil di atas tombol (`role="alert"`).
  - Setelah simpan/hapus: daftar dimuat ulang.

- [ ] **Step 1: Tulis tes yang gagal** (mock `../../lib/api`)
  - daftar memuat, kosong ("Belum ada kamera."), dan error dengan "Coba lagi".
  - tambah: isi form → `adminCreateCamera({name, mainUrl, subUrl: undefined, transcodeSub: false})`.
  - ubah dengan URL kosong tidak mengirim `mainUrl`; centang "Hapus URL sub" mengirim `subUrl: null`.
  - saklar publik nonaktif saat terkunci; lepas kunci membuka dialog dan mengirim `{lockedPrivate: false, confirmUnlock: true}`.
  - hapus lewat dialog memanggil `adminDeleteCamera(id)`.
  - Tes koneksi menampilkan "Bisa diputar browser" untuk h264.
- [ ] **Step 2: Jalankan, pastikan gagal.**
- [ ] **Step 3: Implementasi** (copy mengikuti antislop-copywriting; tanpa ikon dekoratif).
- [ ] **Step 4: Jalankan** `bun run test` dan `bun run lint` — Expected: PASS.

---

### Task 10: Halaman Kelola, tab User

**Files:**
- Create: `src/pages/app/kelola/UserTab.tsx`, `src/pages/app/kelola/UserForm.tsx`, `src/pages/app/kelola/UserTab.test.tsx`
- Modify: `src/pages/app/Kelola.tsx`

**Interfaces:**
- Consumes: `adminListUsers/adminCreateUser/adminUpdateUser/adminDeleteUser`, `adminListCameras` (Task 6), `ConfirmDialog` (Task 9), `config.viewer` (untuk menandai "Anda").
- Produces:
  - UserTab: daftar (username, "Admin"/"User", "Aktif"/"Nonaktif", jumlah kamera atau "Semua kamera" untuk admin, tanda "(Anda)" pada akun sendiri); "Buat user"; "Ubah"; "Nonaktifkan"/"Aktifkan"; "Hapus user" lewat `ConfirmDialog` danger. Tombol nonaktifkan/hapus tidak tampil untuk akun sendiri.
  - UserForm: "Username" (hanya saat buat; petunjuk "huruf kecil, angka, titik, garis bawah, atau strip; 3 sampai 32 karakter"), "Password" (saat buat wajib; saat ubah label "Password baru (kosongkan kalau tidak diganti)"), "Peran" (radio "User"/"Admin"), daftar centang kamera (saat Admin: diganti teks "Admin melihat semua kamera"), "Simpan", "Batal". Error server (409/422) tampil `role="alert"` apa adanya.

- [ ] **Step 1: Tulis tes yang gagal**
  - buat user mengirim `{username:'ayah', password:'rahasia123', role:'user', allowedCameraIds:['rumah-depan']}`.
  - peran Admin menyembunyikan centang dan menampilkan "Admin melihat semua kamera".
  - akun sendiri tidak punya tombol "Nonaktifkan"/"Hapus user".
  - 409 dari server tampil sebagai alert.
  - ubah dengan password kosong tidak mengirim `password`.
- [ ] **Step 2: Jalankan, pastikan gagal.**
- [ ] **Step 3: Implementasi.**
- [ ] **Step 4: Jalankan** `bun run test`, `bun run lint`, `bun run build` — Expected: PASS.

---

### Task 11: GERBANG PEMILIK, integrasi Firebase sungguhan, dan verifikasi

**Files:** tidak ada file produk (kecuali perbaikan yang ditemukan); hasil di laporan akhir.

- [ ] **Step 1: GERBANG PEMILIK** — minta pemilik menjalankan `docs/firebase-setup.md` langkah 1-4 (project Firebase, Auth Email/Password, Firestore `asia-southeast2`, web config ke `server/.env`, service account ke `server/secrets/firebase-service-account.json`, rules). **Jangan membaca isi file kredensial.** Lanjut setelah pemilik bilang selesai.
- [ ] **Step 2: Jalankan stack** — `cd server && docker compose -p pantau up -d --build` (tanpa cloudflared kalau token kosong: `web api mediamtx`) — Expected: log api tanpa peringatan "Firebase tidak terpasang"; `/api/config` memuat `firebase.projectId`.
- [ ] **Step 3: Admin pertama** — pemilik menjalankan `docker compose -p pantau exec api python -m pantau.users create-admin <username>` (password diketik pemilik sendiri).
- [ ] **Step 4: Klik semua kontrol** dengan agent-browser di `http://127.0.0.1:8088` (1440 dan 360): login salah (alert), login admin, label header, Kelola: tambah kamera uji dengan URL tidak terjangkau (Tes koneksi → tidak terjangkau), ubah, publik/privat, kunci/lepas kunci (dialog), hapus; buat user uji dengan izin `rumah-depan`, logout, login sebagai user uji: Ringkasan berisi kamera publik + rumah-depan, Live memutar rumah-depan (sub), dialog "Utama" memutar main; nonaktifkan user uji dari akun admin di tab lain → user uji kehilangan akses dalam 30 detik; hapus user uji. Pemilik memberi password akun uji lewat pesan atau mengetiknya sendiri; jangan menyimpan password di file.
- [ ] **Step 5: Cek keamanan** — tanpa login: `/stream/rumah-depan/sub/index.m3u8` → 401; token user tanpa izin `rumah-depan` → 401; lewat 8080 `/stream/<id>/main/` → 403; `grep -r "SECRETPW\|rtsp://" ` pada respons `/api/admin/cameras` tidak ada password; `dist/assets/index-*.js` tidak berisi `firebase`.
- [ ] **Step 6: Delivery Gate antislop** lengkap (empat blok) untuk halaman login dan Kelola, kontras pasangan baru dengan `contrast-check.py`, keyboard (tab Kelola, dialog konfirmasi, form).
