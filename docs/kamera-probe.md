# Hasil cek kamera

Dicek 2026-12-17 dari laptop pengembang (`192.168.100.71`) dengan `python -m pantau.probe` dan decode frame lewat PyAV, RTSP lewat TCP. Tidak ada kredensial di dokumen ini.

| Kamera | IP | Main | Sub-stream |
|---|---|---|---|
| musholla-depan | .77 | H.264 1920x1080 25 fps, sekitar 4,2 Mbps | **Tidak ada lewat URL.** `subtype=1`, `channel=1&subtype=1`, `subtype=2`, `/onvif1`, `/onvif2`, `/stream2`, `/12`, `/h264/ch1/sub/av_stream` semuanya memberi stream 1080p yang sama. Kamera mengabaikan path. |
| musholla-dalam | .100 | **Tidak terjangkau.** Ping "host unreachable", semua port timeout. | belum dicek |
| rumah-depan | .19 | **Tidak terjangkau.** Ping "host unreachable", semua port timeout. | belum dicek |
| rumah-gerbang | .16 | H.264 1920x1080 25 fps, sekitar 5,2 Mbps | `subtype=1` memberi 1080p yang sama (sekitar 5,2 Mbps) |
| rumah-samping | .17 | H.264 1920x1080 20 fps, sekitar 5,5 Mbps | `subtype=1` memberi 1080p yang sama |

## Cek ulang 2026-12-17 (ffprobe di Docker, image MediaMTX 1.22.1)

URL sub-stream diambil dari konfigurasi Frigate pemilik (`subtype=1`, `Channels/102`, `/onvif2`) dan sekarang terisi di `CAM*_SUB`.

| Kamera | Main | Sub |
|---|---|---|
| musholla-depan | H.264 1920x1080 25 fps | H.264 **1920x1080** 25 fps |
| rumah-gerbang | H.264 1920x1080 25 fps | H.264 **1920x1080** 25 fps |
| rumah-samping | H.264 1920x1080 20 fps | H.264 **1920x1080** 20 fps |
| musholla-dalam (.100) | connection refused | connection refused |
| rumah-depan (.19) | connection refused | connection refused |

Dua alat berbeda (PyAV dan ffprobe) sepakat: `subtype=1` di kamera-kamera ini juga 1080p. Nilai `detect: 704x576` di Frigate tidak berarti kamera mengirim 704x576; Frigate mengecilkan frame sendiri sebelum deteksi. Kamera .100 dan .19 mungkin hanya terjangkau dari server, karena Frigate memakainya; cek ulang dari server saat deploy.

## Kesimpulan

- Semua kamera yang terjangkau memakai **H.264**, jadi tidak perlu transcode untuk bisa diputar di browser.
- **Sub-stream kecil belum tersedia.** `CAM*_SUB` sudah diisi URL dari Frigate, tapi di kamera .77, .16, dan .17 isinya tetap 1080p (sekitar 4-5 Mbps per penonton). Dengan upload 150-200 Mbps, itu muat kira-kira 30-40 penonton bersamaan. Ini belum sesuai tujuan "live view ringan" di `design.md` §4.
- **Diputuskan pemilik: opsi 2.** Musholla depan memakai `CAM1_TRANSCODE=true`; hasil terukur 640x360 15 fps sekitar 790 kbps lewat HLS. Opsi yang dipertimbangkan:
  1. Aktifkan atau perkecil sub-stream dari menu web atau aplikasi kamera (port 80 kamera .77 terbuka), lalu cek ulang.
  2. Buat sub-stream kecil (misalnya 640x360) di server dengan ffmpeg, khusus untuk kamera publik. Ini memakai CPU server.
  3. Terima apa adanya.
- Kamera .100 dan .19 perlu dicek pemilik: apakah sedang mati atau IP-nya berubah.
