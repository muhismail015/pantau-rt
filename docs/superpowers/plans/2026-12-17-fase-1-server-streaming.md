# Fase 1: Server Streaming Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stream sub-stream kamera publik bisa dibuka lewat `pantau.<domain>` (HLS) dan alamat lokal (WebRTC), sedangkan kamera privat/terkunci dan main stream ditolak.

**Architecture:** Satu `docker-compose.yml` berisi `web` (nginx: dua pintu masuk, publik dan lokal), `api` (FastAPI: penyimpanan kamera `data/cameras.json`, sinkron ke MediaMTX lewat Control API, hook auth, cek status dan snapshot), `mediamtx`, dan `cloudflared`. Frontend belum ada di fase ini.

**Tech Stack:** Python 3.12 (lokal 3.13 boleh), FastAPI, httpx, pydantic v2, PyAV + Pillow, pytest + respx; MediaMTX 1.x (image `-ffmpeg`); nginx; cloudflared; Docker Compose untuk Dokploy.

**Spec:** `design.md` (terutama §3, §4, §5, §7, §10 fase 1). Baca juga `agent.md`.

## Global Constraints

- URL RTSP (berisi password) hanya ada di `server/.env` dan `data/cameras.json`; tidak pernah di git, log, respons API, atau browser. Setiap URL yang dicetak/di-log lewat `mask_rtsp()`.
- `server/.env`, `server/data/`, `.venv/`, `__pycache__/` masuk `.gitignore`.
- Kamera yang `lockedPrivate` tidak boleh `isPublic`; keduanya `true` adalah data tidak valid.
- Publik hanya boleh membaca path `<id>/sub` dari kamera yang `isPublic && !lockedPrivate`. `<id>/main` ditolak untuk semua di fase 1 (belum ada login).
- Nama path MediaMTX: `<id>/main` dan `<id>/sub`. Sumber `<id>/sub` = `subUrl` atau `mainUrl` kalau `subUrl` kosong.
- Semua path MediaMTX: `sourceOnDemand: true`, `rtspTransport: tcp`.
- Format JSON (file dan API) memakai camelCase: `id, name, mainUrl, subUrl, isPublic, lockedPrivate, lat, lng, order`.
- Interval: cek status 60 detik, snapshot 300 detik, sinkron ulang MediaMTX 300 detik.
- Image Docker x86_64. Rancang untuk i5 gen 6 / RAM 8 GB: tanpa transcode kecuali hasil Task 3 mengharuskan.
- Tunnel Cloudflare hanya ke `web:8080`; Dokploy dan proyek lain tidak ikut.
- Perintah Python dijalankan dari `server/api` dengan `.venv/Scripts/python` (Windows).
- Commit hanya setelah pemilik setuju repo di-`git init` (ditanyakan sebelum eksekusi).

## Review Focus

- MediaMTX restart sementara `api` tetap jalan, path hilang dari memori MediaMTX. Diharapkan: sinkron berkala memasang ulang semua path (tes di Task 5, dicek nyata di Task 8).
- Kamera mati atau password salah. Diharapkan: status `online: false`, loop status/snapshot tetap jalan untuk kamera lain (tes di Task 6).
- `cameras.json` rusak (listrik mati saat menulis). Diharapkan: tulis atomik; kalau tetap rusak, `api` gagal start dengan pesan jelas dan **tidak** seed ulang dari `.env` (seed ulang bisa mengembalikan status publik lama) (tes di Task 1, 2, dan 7).
- Path aneh ke hook auth (`musholla-depan/sub/../main`, `rumah-depan/sub`, `musholla-depan`, `a/b/c`, `%2e%2e`). Diharapkan: ditolak (tes di Task 4).
- Password RTSP berisi `@`, `:`, atau `/`, dan error koneksi yang memuat URL. Diharapkan: host/port terbaca benar, dan password tidak muncul di log (tes di Task 1, 5, dan 6).

---

## File Structure

```
.gitignore                         + server/.env, server/data/, .venv/, __pycache__/
server/
  docker-compose.yml               web, api, mediamtx, cloudflared
  .env.example                     nama variabel, tanpa nilai rahasia
  mediamtx/mediamtx.yml            konfigurasi global MediaMTX (tanpa path kamera)
  web/nginx.conf                   pintu 8080 (publik) dan 8081 (lokal)
  web/Dockerfile                   nginx:alpine + nginx.conf (fase 2 menambah build frontend)
  api/
    Dockerfile
    pyproject.toml
    pantau/__init__.py
    pantau/cameras.py              Camera, CameraPatch, CameraStore, mask_rtsp
    pantau/seed.py                 cameras_from_env, ensure_seeded
    pantau/access.py               AuthRequest, parse_path, is_allowed
    pantau/mediamtx.py             desired_paths, MediaMTXClient, sync_forever
    pantau/status.py               StatusTracker, tcp_reachable, grab_snapshot
    pantau/probe.py                CLI cek codec/sub-stream
    pantau/main.py                 Settings, create_app, routes
    tests/test_cameras.py
    tests/test_seed.py
    tests/test_access.py
    tests/test_mediamtx.py
    tests/test_status.py
    tests/test_probe.py
    tests/test_app.py
docs/kamera-probe.md               hasil cek kamera (tanpa password)
```

---

### Task 1: Model kamera dan penyimpanan `cameras.json`

**Files:**
- Create: `server/api/pyproject.toml`, `server/api/pantau/__init__.py`, `server/api/pantau/cameras.py`, `server/api/tests/test_cameras.py`
- Modify: `.gitignore`

**Interfaces:**
- Produces:
  - `class Camera(BaseModel)`: `id: str` (regex `^[a-z0-9]+(-[a-z0-9]+)*$`), `name: str` (1-60 karakter), `main_url: str` (wajib `rtsp://`), `sub_url: str | None = None`, `is_public: bool = False`, `locked_private: bool = False`, `lat: float | None` (-90..90), `lng: float | None` (-180..180), `order: int = 0`. Alias camelCase (`alias_generator=to_camel`, `populate_by_name=True`). Validator: `is_public and locked_private` adalah `ValueError("kamera terkunci privat tidak boleh publik")`.
  - `Camera.sub_source() -> str`, `Camera.visible_to_public() -> bool`
  - `class CameraPatch(BaseModel)`: semua field `Camera` kecuali `id`, semuanya opsional; hanya field yang dikirim (`model_fields_set`) yang diterapkan.
  - `class CameraStoreError(Exception)`, `class CameraNotFound(CameraStoreError)`
  - `class CameraStore(path: Path)`: `exists: bool` (property), `load() -> None`, `all() -> list[Camera]` (urut `order`, lalu `id`), `get(camera_id: str) -> Camera | None`, `replace_all(cameras: list[Camera]) -> None`, `update(camera_id: str, patch: CameraPatch) -> Camera`. Thread-safe (`threading.Lock`).
  - `mask_rtsp(url: str) -> str`: `rtsp://admin:rahasia@192.168.100.77:554/x` menjadi `rtsp://admin:***@192.168.100.77:554/x`.
  - Format file: `{"version": 1, "cameras": [ ...camelCase... ]}`.

- [ ] **Step 1: Siapkan proyek Python**

`pyproject.toml`: `requires-python = ">=3.12"`; dependencies `fastapi`, `uvicorn[standard]`, `httpx`, `pydantic>=2`, `av`, `pillow`; optional `dev`: `pytest`, `pytest-asyncio`, `respx`. `[tool.pytest.ini_options] asyncio_mode = "auto"`. Tambahkan ke `.gitignore`: `server/.env`, `server/data/`, `.venv/`, `__pycache__/`.

Run: `cd server/api && python -m venv .venv && .venv/Scripts/python -m pip install -e ".[dev]"`
Expected: instalasi sukses.

- [ ] **Step 2: Tulis tes yang gagal**

```python
def test_locked_and_public_is_invalid():
    with pytest.raises(ValidationError):
        Camera(id="rumah-depan", name="Rumah depan", main_url="rtsp://h/x", is_public=True, locked_private=True)

def test_bad_id_rejected():
    for bad in ["Rumah", "rumah_depan", "-a", "a--b", "a/b", ""]:
        with pytest.raises(ValidationError):
            Camera(id=bad, name="x", main_url="rtsp://h/x")

def test_sub_source_falls_back_to_main():
    c = Camera(id="a", name="A", main_url="rtsp://h/main")
    assert c.sub_source() == "rtsp://h/main"

def test_roundtrip_file_is_camelcase(tmp_path):
    s = CameraStore(tmp_path / "cameras.json")
    s.replace_all([Camera(id="a", name="A", main_url="rtsp://u:p@h/x", is_public=True)])
    raw = json.loads((tmp_path / "cameras.json").read_text())
    assert raw["version"] == 1 and raw["cameras"][0]["isPublic"] is True and "mainUrl" in raw["cameras"][0]
    s2 = CameraStore(tmp_path / "cameras.json"); s2.load()
    assert s2.get("a").is_public is True

def test_duplicate_ids_rejected(tmp_path):
    s = CameraStore(tmp_path / "c.json")
    with pytest.raises(CameraStoreError):
        s.replace_all([Camera(id="a", name="A", main_url="rtsp://h/1"), Camera(id="a", name="B", main_url="rtsp://h/2")])

def test_update_cannot_publicize_locked(tmp_path):
    s = CameraStore(tmp_path / "c.json")
    s.replace_all([Camera(id="r", name="R", main_url="rtsp://h/x", locked_private=True)])
    with pytest.raises(CameraStoreError):
        s.update("r", CameraPatch(is_public=True))
    assert s.get("r").is_public is False

def test_update_unknown_raises(tmp_path):
    s = CameraStore(tmp_path / "c.json"); s.replace_all([])
    with pytest.raises(CameraNotFound):
        s.update("x", CameraPatch(name="y"))

def test_corrupt_file_raises_and_is_untouched(tmp_path):
    p = tmp_path / "c.json"; p.write_text('{"version": 1, "cameras": [')
    with pytest.raises(CameraStoreError):
        CameraStore(p).load()
    assert p.read_text() == '{"version": 1, "cameras": ['

def test_write_is_atomic(tmp_path, monkeypatch):
    # os.replace gagal: file lama tetap utuh
    s = CameraStore(tmp_path / "c.json"); s.replace_all([Camera(id="a", name="A", main_url="rtsp://h/x")])
    before = (tmp_path / "c.json").read_text()
    monkeypatch.setattr(os, "replace", lambda *a: (_ for _ in ()).throw(OSError("disk")))
    with pytest.raises(OSError):
        s.replace_all([])
    assert (tmp_path / "c.json").read_text() == before

def test_mask_rtsp_handles_special_password():
    assert mask_rtsp("rtsp://admin:p@ss:w/rd@192.168.100.77:554/cam?x=1") == "rtsp://admin:***@192.168.100.77:554/cam?x=1"
    assert mask_rtsp("rtsp://192.168.100.77/x") == "rtsp://192.168.100.77/x"
```

- [ ] **Step 3: Jalankan, pastikan gagal**

Run: `.venv/Scripts/python -m pytest tests/test_cameras.py -q`
Expected: FAIL (ImportError).

- [ ] **Step 4: Implementasi `pantau/cameras.py`**

Tulis atomik: tulis ke `<path>.tmp` di folder yang sama, `flush` + `os.fsync`, lalu `os.replace`. `mask_rtsp` memisahkan netloc dengan `rpartition("@")` supaya `@` di password aman. Pada `update`, gabungkan data lama + patch, validasi ulang lewat `Camera.model_validate`, ubah `ValidationError` jadi `CameraStoreError`.

- [ ] **Step 5: Jalankan, pastikan lolos**

Run: `.venv/Scripts/python -m pytest tests/test_cameras.py -q`
Expected: semua PASS.

- [ ] **Step 6: Commit**

```bash
git add .gitignore server/api
git commit -m "api: model kamera dan penyimpanan cameras.json"
```

---

### Task 2: Impor awal kamera dari `.env`

**Files:**
- Create: `server/api/pantau/seed.py`, `server/api/tests/test_seed.py`, `server/.env.example`

**Interfaces:**
- Consumes: `Camera`, `CameraStore` (Task 1)
- Produces:
  - `cameras_from_env(env: Mapping[str, str]) -> list[Camera]`: membaca `CAM{n}_ID`, `CAM{n}_NAME`, `CAM{n}_MAIN` (wajib), `CAM{n}_SUB` (opsional), `CAM{n}_PUBLIC`, `CAM{n}_LOCKED` (`true`/`false`, default `false`) untuk n = 1, 2, ... berhenti di `CAM{n}_ID` pertama yang tidak ada. `order = n`. Error: `ValueError` yang menyebut nama variabelnya, tanpa nilai URL.
  - `ensure_seeded(store: CameraStore, env: Mapping[str, str]) -> bool`: kalau file belum ada, isi dari env dan kembalikan `True`; kalau ada, `store.load()` dan kembalikan `False`.

- [ ] **Step 1: Tulis tes yang gagal**

```python
ENV = {"CAM1_ID": "musholla-depan", "CAM1_NAME": "Musholla depan", "CAM1_MAIN": "rtsp://u:p@192.168.100.77:554/a",
       "CAM1_PUBLIC": "true",
       "CAM2_ID": "rumah-depan", "CAM2_NAME": "Rumah depan", "CAM2_MAIN": "rtsp://u:p@192.168.100.19:554/onvif1",
       "CAM2_LOCKED": "true",
       "CAM4_ID": "lompat", "CAM4_NAME": "x", "CAM4_MAIN": "rtsp://h/x"}

def test_reads_consecutive_cameras_only():
    cams = cameras_from_env(ENV)
    assert [c.id for c in cams] == ["musholla-depan", "rumah-depan"]
    assert cams[0].is_public and not cams[0].locked_private and cams[0].order == 1
    assert cams[1].locked_private and not cams[1].is_public

def test_public_and_locked_is_error_naming_variable():
    with pytest.raises(ValueError, match="CAM1"):
        cameras_from_env({**ENV, "CAM1_LOCKED": "true"})

def test_missing_main_is_error():
    env = dict(ENV); del env["CAM1_MAIN"]
    with pytest.raises(ValueError, match="CAM1_MAIN"):
        cameras_from_env(env)

def test_error_message_has_no_password():
    with pytest.raises(ValueError) as e:
        cameras_from_env({"CAM1_ID": "Bad Id", "CAM1_NAME": "x", "CAM1_MAIN": "rtsp://u:SECRETPW@h/x"})
    assert "SECRETPW" not in str(e.value)

def test_seed_only_when_file_missing(tmp_path):
    store = CameraStore(tmp_path / "cameras.json")
    assert ensure_seeded(store, ENV) is True
    store.update("musholla-depan", CameraPatch(is_public=False))
    store2 = CameraStore(tmp_path / "cameras.json")
    assert ensure_seeded(store2, ENV) is False
    assert store2.get("musholla-depan").is_public is False  # env tidak menimpa

def test_corrupt_file_does_not_reseed(tmp_path):
    p = tmp_path / "cameras.json"; p.write_text("{rusak")
    with pytest.raises(CameraStoreError):
        ensure_seeded(CameraStore(p), ENV)
    assert p.read_text() == "{rusak"
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `.venv/Scripts/python -m pytest tests/test_seed.py -q`
Expected: FAIL (ImportError).

- [ ] **Step 3: Implementasi `pantau/seed.py`**

Saat membungkus `ValidationError` dari pydantic, buang `input_value` dari pesan (pakai `e.errors(include_input=False)`) supaya URL tidak bocor.

- [ ] **Step 4: Tulis `server/.env.example`**

Isi: `CAM1_..` sampai `CAM5_..` untuk kelima kamera di `design.md` §4 dengan ID, nama, `PUBLIC`/`LOCKED` sesuai tabel (musholla `CAM_PUBLIC=true`, rumah `CAM_LOCKED=true`), URL berupa `rtsp://USER:PASSWORD@IP:554/...` (tanpa password asli); ditambah `CLOUDFLARE_TUNNEL_TOKEN=`, `LOCAL_PORT=8088`, `WEBRTC_HOSTS=` (IP LAN dan IP NetBird server, dipisah koma). Komentar menjelaskan bahwa `CAM*` hanya dibaca sekali saat `data/cameras.json` belum ada.

Buat juga `server/.env` (di-gitignore) berisi URL RTSP asli dari pemilik, untuk Task 3 dan 8.

- [ ] **Step 5: Jalankan, pastikan lolos**

Run: `.venv/Scripts/python -m pytest -q`
Expected: semua PASS.

- [ ] **Step 6: Commit**

```bash
git add server/api/pantau/seed.py server/api/tests/test_seed.py server/.env.example
git commit -m "api: impor awal kamera dari env"
```

---

### Task 3: Cek codec dan sub-stream kamera asli

**Files:**
- Create: `server/api/pantau/probe.py`, `server/api/tests/test_probe.py`, `docs/kamera-probe.md`

**Interfaces:**
- Consumes: `cameras_from_env` (Task 2), `mask_rtsp` (Task 1)
- Produces:
  - `guess_sub_urls(main_url: str) -> list[str]`: `subtype=0` jadi `subtype=1`; `/Streaming/Channels/101` jadi `102`; `/onvif1` jadi `/onvif2`; selain itu `[]`.
  - `probe_url(url: str, timeout_s: float = 8.0) -> ProbeResult` dengan `@dataclass ProbeResult(ok: bool, codec: str | None, width: int | None, height: int | None, fps: float | None, error: str | None)`. Memakai PyAV, `options={"rtsp_transport": "tcp", "timeout": "<mikrodetik>"}`. `error` tidak boleh memuat password.
  - CLI: `python -m pantau.probe --env ../.env` mencetak tabel per kamera: main, sub dari env (kalau ada), dan setiap tebakan sub.

- [ ] **Step 1: Tulis tes yang gagal**

```python
def test_guess_dahua():
    assert guess_sub_urls("rtsp://u:p@h:554/cam/realmonitor?channel=0&subtype=0") == ["rtsp://u:p@h:554/cam/realmonitor?channel=0&subtype=1"]
def test_guess_hikvision():
    assert guess_sub_urls("rtsp://u:p@h:554/Streaming/Channels/101") == ["rtsp://u:p@h:554/Streaming/Channels/102"]
def test_guess_onvif():
    assert guess_sub_urls("rtsp://u:p@h:554/onvif1") == ["rtsp://u:p@h:554/onvif2"]
def test_guess_unknown():
    assert guess_sub_urls("rtsp://h/live") == []
def test_probe_unreachable_hides_password():
    r = probe_url("rtsp://admin:SECRETPW@127.0.0.1:1/x", timeout_s=2)
    assert r.ok is False and "SECRETPW" not in (r.error or "")
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `.venv/Scripts/python -m pytest tests/test_probe.py -q`
Expected: FAIL (ImportError).

- [ ] **Step 3: Implementasi `pantau/probe.py`**

`--env` dibaca sebagai file `KEY=VALUE` sederhana (abaikan baris kosong dan `#`). Semua URL di output lewat `mask_rtsp`.

- [ ] **Step 4: Jalankan tes, pastikan lolos**

Run: `.venv/Scripts/python -m pytest tests/test_probe.py -q`
Expected: PASS.

- [ ] **Step 5: Jalankan ke kamera asli**

Run: `.venv/Scripts/python -m pantau.probe --env ../.env`
Expected: tabel lima kamera. Koneksi AP lambat boleh membuat beberapa percobaan timeout; ulangi kamera yang gagal sekali.

- [ ] **Step 6: Catat hasil di `docs/kamera-probe.md`**

Per kamera: codec dan resolusi main, URL sub yang berhasil (pola saja, tanpa kredensial), dan codec dan resolusi sub. Isi `CAM{n}_SUB` di `server/.env` dengan URL sub yang berhasil.

- [ ] **Step 7: Gerbang keputusan**

Kalau **semua** stream yang dipakai (sub, dan main untuk nanti) H.264: lanjut ke Task 4. Kalau ada H.265: **berhenti dan tanya pemilik**: setel kamera itu ke H.264 dari menu webnya (disarankan), atau tambah transcode ffmpeg untuk kamera itu (task tambahan, berat di i5 gen 6). Jangan lanjut sebelum dijawab.

- [ ] **Step 8: Commit**

```bash
git add server/api/pantau/probe.py server/api/tests/test_probe.py docs/kamera-probe.md
git commit -m "api: alat cek codec kamera dan hasilnya"
```

---

### Task 4: Hook auth (keputusan akses)

**Files:**
- Create: `server/api/pantau/access.py`, `server/api/tests/test_access.py`

**Interfaces:**
- Consumes: `CameraStore` (Task 1)
- Produces:
  - `@dataclass(frozen=True) class AuthRequest: action: str; path: str; token: str | None = None`
  - `parse_path(path: str) -> tuple[str, Literal["main", "sub"]] | None`: tepat dua segmen, `id` lolos regex kamera, varian `main`/`sub`; selain itu `None` (termasuk `..`, `%`, slash ekstra, slash di depan/belakang).
  - `is_allowed(req: AuthRequest, store: CameraStore) -> bool`: `True` hanya jika `action == "read"`, path valid, varian `sub`, kamera ada dan `visible_to_public()`. Parameter `token` belum dipakai (fase 3).

- [ ] **Step 1: Tulis tes yang gagal**

```python
@pytest.fixture
def store(tmp_path):
    s = CameraStore(tmp_path / "c.json")
    s.replace_all([
        Camera(id="musholla-depan", name="M", main_url="rtsp://h/1", is_public=True),
        Camera(id="musholla-dalam", name="D", main_url="rtsp://h/2", is_public=False),
        Camera(id="rumah-depan", name="R", main_url="rtsp://h/3", locked_private=True),
    ])
    return s

def test_public_sub_allowed(store):
    assert is_allowed(AuthRequest("read", "musholla-depan/sub"), store)

@pytest.mark.parametrize("action,path", [
    ("read", "musholla-depan/main"),
    ("read", "musholla-dalam/sub"),
    ("read", "rumah-depan/sub"),
    ("read", "tidak-ada/sub"),
    ("publish", "musholla-depan/sub"),
    ("playback", "musholla-depan/sub"),
    ("api", ""),
    ("read", "musholla-depan"),
    ("read", "musholla-depan/sub/extra"),
    ("read", "musholla-depan/sub/../main"),
    ("read", "/musholla-depan/sub"),
    ("read", "musholla-depan/sub/"),
    ("read", "%2e%2e/sub"),
    ("read", "MUSHOLLA-DEPAN/sub"),
])
def test_denied(store, action, path):
    assert not is_allowed(AuthRequest(action, path), store)

def test_follows_store_changes(store):
    store.update("musholla-depan", CameraPatch(is_public=False))
    assert not is_allowed(AuthRequest("read", "musholla-depan/sub"), store)
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `.venv/Scripts/python -m pytest tests/test_access.py -q`
Expected: FAIL (ImportError).

- [ ] **Step 3: Implementasi `pantau/access.py`**

- [ ] **Step 4: Jalankan, pastikan lolos**

Run: `.venv/Scripts/python -m pytest tests/test_access.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/api/pantau/access.py server/api/tests/test_access.py
git commit -m "api: keputusan akses stream publik"
```

---

### Task 5: Sinkron kamera ke MediaMTX

**Files:**
- Create: `server/api/pantau/mediamtx.py`, `server/api/tests/test_mediamtx.py`

**Interfaces:**
- Consumes: `Camera`, `CameraStore`, `mask_rtsp` (Task 1)
- Produces:
  - `desired_paths(cameras: list[Camera]) -> dict[str, str]`: `{"<id>/main": main_url, "<id>/sub": sub_source()}`
  - `PATH_DEFAULTS = {"sourceOnDemand": True, "sourceOnDemandStartTimeout": "10s", "sourceOnDemandCloseAfter": "10s", "rtspTransport": "tcp"}`
  - `@dataclass SyncResult: upserted: int; deleted: int`
  - `class MediaMTXClient(base_url: str, http: httpx.AsyncClient | None = None)`:
    - `async list_paths() -> list[str]`: `GET /v3/config/paths/list?itemsPerPage=1000`, ambil `items[].name`
    - `async replace_path(name: str, source: str) -> None`: `POST /v3/config/paths/replace/{name}` dengan body `{"source": source, **PATH_DEFAULTS}`; kalau 404, `POST /v3/config/paths/add/{name}` dengan body yang sama
    - `async delete_path(name: str) -> None`: `DELETE /v3/config/paths/delete/{name}`; 404 diabaikan
    - `async sync(cameras: list[Camera]) -> SyncResult`: replace semua yang diinginkan; hapus path yang ada tapi tidak diinginkan, kecuali `all` dan `all_others`
  - `async sync_forever(client: MediaMTXClient, store: CameraStore, interval_s: float, stop: asyncio.Event) -> None`: sinkron segera, lalu tiap `interval_s`; kalau gagal, coba lagi dengan jeda 2, 4, 8 ... maksimal 30 detik; log memakai `mask_rtsp`; tidak pernah melempar exception keluar.

- [ ] **Step 1: Tulis tes yang gagal** (pakai `respx`)

```python
BASE = "http://mediamtx:9997"
CAMS = [Camera(id="a", name="A", main_url="rtsp://u:SECRETPW@h/main", sub_url="rtsp://u:SECRETPW@h/sub"),
        Camera(id="b", name="B", main_url="rtsp://h/b")]

def test_desired_paths():
    assert desired_paths(CAMS) == {"a/main": "rtsp://u:SECRETPW@h/main", "a/sub": "rtsp://u:SECRETPW@h/sub",
                                   "b/main": "rtsp://h/b", "b/sub": "rtsp://h/b"}

@respx.mock
async def test_sync_replaces_and_deletes_stale():
    respx.get(f"{BASE}/v3/config/paths/list").respond(json={"items": [{"name": "a/main"}, {"name": "old/sub"}, {"name": "all_others"}]})
    rep = respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(200)
    dele = respx.delete(f"{BASE}/v3/config/paths/delete/old/sub").respond(200)
    res = await MediaMTXClient(BASE).sync(CAMS)
    assert res == SyncResult(upserted=4, deleted=1)
    assert dele.called and rep.call_count == 4
    body = json.loads(rep.calls[0].request.content)
    assert body["sourceOnDemand"] is True and body["rtspTransport"] == "tcp"

@respx.mock
async def test_replace_falls_back_to_add_on_404():
    respx.post(f"{BASE}/v3/config/paths/replace/b/sub").respond(404)
    add = respx.post(f"{BASE}/v3/config/paths/add/b/sub").respond(200)
    await MediaMTXClient(BASE).replace_path("b/sub", "rtsp://h/b")
    assert add.called

@respx.mock
async def test_restart_recovery_readds_everything():
    respx.get(f"{BASE}/v3/config/paths/list").respond(json={"items": []})
    respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(404)
    add = respx.post(url__regex=rf"{BASE}/v3/config/paths/add/.*").respond(200)
    await MediaMTXClient(BASE).sync(CAMS)
    assert add.call_count == 4

@respx.mock
async def test_sync_forever_survives_errors_and_hides_password(tmp_path, caplog):
    store = CameraStore(tmp_path / "c.json"); store.replace_all(CAMS)
    respx.get(f"{BASE}/v3/config/paths/list").mock(side_effect=[httpx.ConnectError("rtsp://u:SECRETPW@h/main down"),
                                                                httpx.Response(200, json={"items": []})])
    respx.post(url__regex=rf"{BASE}/v3/config/paths/replace/.*").respond(200)
    stop = asyncio.Event()
    task = asyncio.create_task(sync_forever(MediaMTXClient(BASE), store, interval_s=3600, stop=stop))
    await asyncio.sleep(2.5)   # gagal sekali, retry setelah 2 detik
    stop.set(); await task
    assert respx.calls.call_count >= 2
    assert "SECRETPW" not in caplog.text
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `.venv/Scripts/python -m pytest tests/test_mediamtx.py -q`
Expected: FAIL (ImportError).

- [ ] **Step 3: Implementasi `pantau/mediamtx.py`**

Path dengan slash dikirim apa adanya di URL (`/v3/config/paths/replace/a/sub`); MediaMTX membaca sisa path sebagai nama. Sebelum di-log, pesan exception disaring dengan `mask_rtsp` (regex `rtsp://[^\s]+`).

- [ ] **Step 4: Jalankan, pastikan lolos**

Run: `.venv/Scripts/python -m pytest tests/test_mediamtx.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/api/pantau/mediamtx.py server/api/tests/test_mediamtx.py
git commit -m "api: sinkron path kamera ke MediaMTX Control API"
```

---

### Task 6: Status online dan snapshot

**Files:**
- Create: `server/api/pantau/status.py`, `server/api/tests/test_status.py`

**Interfaces:**
- Consumes: `CameraStore`, `mask_rtsp` (Task 1)
- Produces:
  - `rtsp_host_port(url: str) -> tuple[str, int]`: port default 554; password berisi `@` aman
  - `async tcp_reachable(host: str, port: int, timeout_s: float = 3.0) -> bool`
  - `grab_snapshot(url: str, dest: Path, timeout_s: float = 8.0) -> None`: PyAV, frame video pertama, simpan JPEG kualitas 70 lewat file sementara lalu `os.replace`; melempar exception kalau gagal
  - `@dataclass CameraStatus: online: bool | None = None; checked_at: datetime | None = None; snapshot_at: datetime | None = None`
  - `class StatusTracker(store: CameraStore, snapshot_dir: Path, reach=tcp_reachable, grab=grab_snapshot)`:
    - `get(camera_id: str) -> CameraStatus` (default `CameraStatus()` kalau belum dicek)
    - `snapshot_path(camera_id: str) -> Path` (`snapshot_dir / f"{camera_id}.jpg"`)
    - `async check_all() -> None`: cek semua kamera bersamaan dari host/port `main_url`
    - `async snapshot_all() -> None`: hanya kamera `online is True`; `grab(sub_source(), path)` dijalankan lewat `asyncio.to_thread`, satu per satu; error per kamera di-log (pesan lewat `mask_rtsp`), lanjut ke kamera berikutnya
    - `async run(probe_interval_s: float, snapshot_interval_s: float, stop: asyncio.Event) -> None`

- [ ] **Step 1: Tulis tes yang gagal** (fungsi `reach`/`grab` palsu disuntikkan)

```python
def test_host_port_parsing():
    assert rtsp_host_port("rtsp://admin:p@ss@192.168.100.77:554/x") == ("192.168.100.77", 554)
    assert rtsp_host_port("rtsp://192.168.100.19/onvif1") == ("192.168.100.19", 554)

async def test_offline_camera_does_not_stop_others(tmp_path, caplog):
    store = CameraStore(tmp_path / "c.json")
    store.replace_all([Camera(id="a", name="A", main_url="rtsp://u:SECRETPW@10.0.0.1/x"),
                       Camera(id="b", name="B", main_url="rtsp://10.0.0.2/x")])
    async def reach(host, port): return host == "10.0.0.1"
    grabbed = []
    def grab(url, dest):
        grabbed.append(url)
        raise RuntimeError(f"gagal {url}")
    t = StatusTracker(store, tmp_path / "snap", reach=reach, grab=grab)
    await t.check_all()
    assert t.get("a").online is True and t.get("b").online is False
    await t.snapshot_all()
    assert len(grabbed) == 1               # b offline, tidak dicoba
    assert t.get("a").snapshot_at is None  # gagal, tidak diisi
    assert "SECRETPW" not in caplog.text

async def test_unchecked_is_unknown(tmp_path):
    store = CameraStore(tmp_path / "c.json"); store.replace_all([])
    assert StatusTracker(store, tmp_path).get("x").online is None
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `.venv/Scripts/python -m pytest tests/test_status.py -q`
Expected: FAIL (ImportError).

- [ ] **Step 3: Implementasi `pantau/status.py`**

- [ ] **Step 4: Jalankan, pastikan lolos**

Run: `.venv/Scripts/python -m pytest tests/test_status.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/api/pantau/status.py server/api/tests/test_status.py
git commit -m "api: cek status kamera dan snapshot berkala"
```

---

### Task 7: Aplikasi FastAPI dan endpoint

**Files:**
- Create: `server/api/pantau/main.py`, `server/api/tests/test_app.py`

**Interfaces:**
- Consumes: semua di atas
- Produces:
  - `@dataclass Settings`: `data_dir: Path = Path("/data")`, `mediamtx_api_url: str = "http://mediamtx:9997"`, `probe_interval_s: float = 60`, `snapshot_interval_s: float = 300`, `sync_interval_s: float = 300`; `Settings.from_env(env)` membaca `PANTAU_DATA_DIR`, `PANTAU_MEDIAMTX_API`.
  - `create_app(settings: Settings, env: Mapping[str, str] | None = None, mediamtx: MediaMTXClient | None = None, reach=None, grab=None, start_background: bool = True) -> FastAPI`. Lifespan: `ensure_seeded(store, env or os.environ)` (gagal berarti app gagal start), lalu kalau `start_background`, jalankan `sync_forever` dan `StatusTracker.run` sebagai task, yang dihentikan saat shutdown.
  - `app = create_app(Settings.from_env(os.environ))` di level modul untuk uvicorn (`pantau.main:app`); dibuat lazy supaya impor di tes tidak menyentuh `/data`.
  - Endpoint:
    - `GET /api/health` mengembalikan `{"ok": true}`
    - `GET /api/cameras` mengembalikan list kamera yang `visible_to_public()`, urut `order`: `{"id", "name", "lat", "lng", "online", "snapshotAt", "hls": "/stream/<id>/sub/index.m3u8", "whep": "/webrtc/<id>/sub/whep"}`. Tidak ada field URL RTSP sama sekali.
    - `GET /api/cameras/{id}/snapshot.jpg`: 404 kalau kamera tidak publik atau snapshot belum ada; `Cache-Control: no-cache`
    - `POST /api/mediamtx/auth`: body JSON MediaMTX (`action`, `path`, `token` opsional, field lain diabaikan) diubah ke `AuthRequest`; jawab 200 kalau `is_allowed`, selain itu 401

- [ ] **Step 1: Tulis tes yang gagal**

```python
@pytest.fixture
def client(tmp_path):
    env = {"CAM1_ID": "musholla-depan", "CAM1_NAME": "Musholla depan", "CAM1_MAIN": "rtsp://u:SECRETPW@h/1", "CAM1_PUBLIC": "true",
           "CAM2_ID": "rumah-depan", "CAM2_NAME": "Rumah depan", "CAM2_MAIN": "rtsp://u:SECRETPW@h/2", "CAM2_LOCKED": "true"}
    app = create_app(Settings(data_dir=tmp_path), env=env, start_background=False)
    with TestClient(app) as c:
        yield c

def test_cameras_lists_only_public_without_urls(client):
    r = client.get("/api/cameras")
    assert r.status_code == 200
    assert [c["id"] for c in r.json()] == ["musholla-depan"]
    assert r.json()[0]["hls"] == "/stream/musholla-depan/sub/index.m3u8"
    assert "SECRETPW" not in r.text and "rtsp" not in r.text

def test_auth_hook(client):
    ok = client.post("/api/mediamtx/auth", json={"action": "read", "path": "musholla-depan/sub", "protocol": "hls", "ip": "1.2.3.4", "user": "", "password": ""})
    assert ok.status_code == 200
    for path in ["musholla-depan/main", "rumah-depan/sub"]:
        assert client.post("/api/mediamtx/auth", json={"action": "read", "path": path}).status_code == 401
    assert client.post("/api/mediamtx/auth", json={"action": "publish", "path": "musholla-depan/sub"}).status_code == 401

def test_auth_hook_rejects_garbage(client):
    assert client.post("/api/mediamtx/auth", content=b"not json").status_code in (401, 422)

def test_snapshot_private_is_404(client):
    assert client.get("/api/cameras/rumah-depan/snapshot.jpg").status_code == 404
    assert client.get("/api/cameras/musholla-depan/snapshot.jpg").status_code == 404  # belum ada

def test_startup_fails_on_corrupt_store(tmp_path):
    (tmp_path / "cameras.json").write_text("{rusak")
    with pytest.raises(Exception):
        with TestClient(create_app(Settings(data_dir=tmp_path), env={}, start_background=False)):
            pass
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `.venv/Scripts/python -m pytest tests/test_app.py -q`
Expected: FAIL (ImportError).

- [ ] **Step 3: Implementasi `pantau/main.py`**

- [ ] **Step 4: Jalankan seluruh tes**

Run: `.venv/Scripts/python -m pytest -q`
Expected: semua PASS.

- [ ] **Step 5: Commit**

```bash
git add server/api/pantau/main.py server/api/tests/test_app.py
git commit -m "api: endpoint kamera publik, snapshot, dan hook auth MediaMTX"
```

---

### Task 8: Konfigurasi MediaMTX, nginx, Docker, dan uji coba lokal

**Files:**
- Create: `server/mediamtx/mediamtx.yml`, `server/web/nginx.conf`, `server/web/Dockerfile`, `server/api/Dockerfile`, `server/docker-compose.yml`

**Interfaces:**
- Consumes: `pantau.main:app` (Task 7), path `<id>/main|sub`, endpoint `/api/mediamtx/auth`

Nilai yang dikunci:
- `mediamtx.yml`: `api: yes`, `apiAddress: :9997`; `hls: yes`, `hlsAddress: :8888`, `hlsVariant: fmp4`, `hlsSegmentDuration: 1s`, `hlsAlwaysRemux: no`; `webrtc: yes`, `webrtcAddress: :8889`, `webrtcLocalUDPAddress: :8189` (IP yang diiklankan dari env `MTX_WEBRTCADDITIONALHOSTS`); `rtsp: yes` hanya di jaringan internal (tidak dipublish); `rtmp: no`, `srt: no`; `authMethod: http`, `authHTTPAddress: http://api:8000/api/mediamtx/auth`, `authHTTPExclude: [{action: api}, {action: metrics}, {action: pprof}]`; `paths:` kosong (diisi oleh `api`).
- `nginx.conf`:
  - `listen 8080` (publik): `/api/` ke `api:8000`; `/stream/` ke `mediamtx:8888/` (prefix dibuang, query diteruskan, `proxy_buffering off`); `/webrtc/` jawab 404; `/` jawab 404 sampai fase 2. Setiap proxy: `proxy_set_header X-Pantau-Entry public;`
  - `listen 8081` (lokal): sama, tapi `/webrtc/` ke `mediamtx:8889/` dan `X-Pantau-Entry local;`
- `docker-compose.yml`: `web` (port host `${LOCAL_PORT:-8088}:8081`), `api` (volume bernama `pantau-data:/data`, `env_file: .env`), `mediamtx` (image `bluenviron/mediamtx:<versi 1.x terbaru>-ffmpeg` dipatok tepat, port host `8189:8189/udp`, `MTX_WEBRTCADDITIONALHOSTS=${WEBRTC_HOSTS}`), `cloudflared` (`cloudflare/cloudflared:<versi dipatok>`, `command: tunnel --no-autoupdate run`, `TUNNEL_TOKEN=${CLOUDFLARE_TUNNEL_TOKEN}`). Semua `restart: unless-stopped`. Tidak ada port lain yang dipublish ke host.
- `api/Dockerfile`: `python:3.12-slim`, `pip install .`, `CMD uvicorn pantau.main:app --host 0.0.0.0 --port 8000`, user non-root.

- [ ] **Step 1: Tulis kelima file di atas**

- [ ] **Step 2: Unduh MediaMTX Windows untuk uji coba**

Unduh rilis `mediamtx_<versi yang sama>_windows_amd64.zip` dari GitHub bluenviron/mediamtx ke folder baru di scratchpad, lalu ekstrak di sana. Buat salinan `mediamtx.yml` untuk uji coba dengan `authHTTPAddress: http://127.0.0.1:8000/api/mediamtx/auth`.

- [ ] **Step 3: Jalankan MediaMTX dan api secara lokal**

Run (dua proses latar belakang): `mediamtx.exe <salinan-yml>` dan `cd server/api && PANTAU_DATA_DIR=<scratchpad>/data PANTAU_MEDIAMTX_API=http://127.0.0.1:9997 .venv/Scripts/python -m uvicorn pantau.main:app --port 8000` dengan variabel `CAM*` dari `server/.env`.
Expected: log api "sync ok" dengan jumlah path 10; `curl http://127.0.0.1:9997/v3/config/paths/list` memuat `musholla-depan/sub`.

- [ ] **Step 4: Cek akses stream**

Run: `curl -s -o NUL -w "%{http_code}" http://127.0.0.1:8888/musholla-depan/sub/index.m3u8` (boleh diulang sekali karena sumber on-demand butuh waktu)
Expected: `200`, dan `python -c "import av; c=av.open('http://127.0.0.1:8888/musholla-depan/sub/index.m3u8'); print(next(c.decode(video=0)).width)"` mencetak lebar video.
Run: kode HTTP untuk `rumah-depan/sub/index.m3u8` dan `musholla-depan/main/index.m3u8`.
Expected: `401` untuk keduanya.

- [ ] **Step 5: Cek pemulihan setelah MediaMTX restart**

Matikan dan jalankan ulang `mediamtx.exe`; tunggu sampai log api menunjukkan sinkron ulang (retry ≤ 30 detik, atau sinkron berkala). Ulangi Step 4 untuk path publik.
Expected: `200` lagi tanpa restart api.

- [ ] **Step 6: Cek tidak ada password di log**

Run: cari string password dari `server/.env` di output kedua proses.
Expected: tidak ditemukan.

- [ ] **Step 7: Hentikan proses uji coba (hanya yang dijalankan di task ini) dan commit**

```bash
git add server/mediamtx server/web server/api/Dockerfile server/docker-compose.yml
git commit -m "server: konfigurasi MediaMTX, nginx, dan docker compose"
```

---

### Task 9: Deploy ke Dokploy dan Cloudflare Tunnel (bersama pemilik)

**Files:** tidak ada file baru; hasil dicatat di `docs/kamera-probe.md` bagian "Deploy".

Langkah ini butuh akses pemilik ke Dokploy dan Cloudflare. Agen menyiapkan instruksi dan memverifikasi; pemilik yang mengklik.

- [ ] **Step 1: Buat tunnel di Cloudflare Zero Trust** (pemilik)

Networks > Tunnels > Create (cloudflared). Salin token ke `CLOUDFLARE_TUNNEL_TOKEN`. Public hostname: `pantau.<domain>` ke `http://web:8080`. Tidak ada hostname lain.

- [ ] **Step 2: Buat proyek Compose di Dokploy** (pemilik)

Sumber: repo ini (atau unggah folder `server/`), compose file `server/docker-compose.yml`. Isi Environment dengan isi `server/.env` (termasuk `WEBRTC_HOSTS` = IP LAN server dan IP NetBird server). Jangan pasang domain Dokploy/Traefik untuk proyek ini; akses publik hanya lewat tunnel.

- [ ] **Step 3: Verifikasi dari internet** (HP dengan data seluler)

Expected: `https://pantau.<domain>/api/health` jawab `{"ok":true}`; `https://pantau.<domain>/api/cameras` hanya memuat kamera musholla yang publik, tanpa `rtsp`; `https://pantau.<domain>/stream/musholla-depan/sub/index.m3u8` jawab 200 (bisa diputar di VLC); `.../stream/rumah-depan/sub/index.m3u8` dan `.../stream/musholla-depan/main/index.m3u8` jawab 401; `.../webrtc/...` jawab 404.

- [ ] **Step 4: Verifikasi dari LAN/NetBird**

Expected: `http://<ip-server>:8088/api/health` jawab `{"ok":true}`; `http://<ip-server>:8088/webrtc/musholla-depan/sub/whep` merespons (405 untuk GET berarti endpoint ada).

- [ ] **Step 5: Verifikasi panel Dokploy tidak terbuka**

Expected: `https://pantau.<domain>` dengan path lain (`/`, `/dashboard`) jawab 404 dari nginx Pantau, bukan halaman Dokploy.

- [ ] **Step 6: Catat hasil dan commit**

```bash
git add docs/kamera-probe.md
git commit -m "docs: hasil deploy fase 1"
```
