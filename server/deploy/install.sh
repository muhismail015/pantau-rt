#!/usr/bin/env bash
# Pasang (atau perbarui) pengecek deploy Pantau RT di server Dokploy.
#   curl -fsSLO https://raw.githubusercontent.com/muhismail015/pantau-rt/main/server/deploy/install.sh
#   sudo bash install.sh
# Menjalankan ulang hanya memperbarui skrip; konfigurasi /etc/pantau-deploy.env yang sudah ada dibiarkan.
set -euo pipefail

REPO="${PANTAU_REPO:-muhismail015/pantau-rt}"
BASE="https://raw.githubusercontent.com/$REPO/main/server/deploy"
RUN_AS="${PANTAU_DEPLOY_USER:-dokploy}"
ENV_FILE=/etc/pantau-deploy.env

if [ "$(id -u)" -ne 0 ]; then echo "Jalankan dengan sudo: sudo bash install.sh"; exit 1; fi
if ! command -v python3 >/dev/null; then echo "python3 belum terpasang. Pasang dulu: sudo apt install -y python3"; exit 1; fi
if ! id "$RUN_AS" >/dev/null 2>&1; then echo "User $RUN_AS tidak ada di server ini"; exit 1; fi

echo "Mengunduh skrip dari $REPO ..."
mkdir -p /opt/pantau-deploy
curl -fsSL "$BASE/pantau_deploy_poll.py" -o /opt/pantau-deploy/pantau_deploy_poll.py
curl -fsSL "$BASE/pantau-deploy.service" -o /etc/systemd/system/pantau-deploy.service
curl -fsSL "$BASE/pantau-deploy.timer" -o /etc/systemd/system/pantau-deploy.timer
if [ "$RUN_AS" != dokploy ]; then
  sed -i "s/^User=.*/User=$RUN_AS/" /etc/systemd/system/pantau-deploy.service
fi

if [ ! -f "$ENV_FILE" ]; then
  echo
  echo "Ambil dua nilai dari Dokploy:"
  echo "  - Compose ID: bagian URL setelah /services/compose/ (bukan ID setelah /project/)"
  echo "  - API key: menu akun > Profile > API/CLI > Generate"
  read -rp "Compose ID: " compose_id </dev/tty
  read -rsp "API key (tidak tampil saat diketik): " api_key </dev/tty
  echo
  if [ -z "$compose_id" ] || [ -z "$api_key" ]; then echo "Compose ID dan API key wajib diisi"; exit 1; fi
  (
    umask 077
    printf '%s\n' \
      "PANTAU_REPO=$REPO" \
      "PANTAU_BRANCH=main" \
      "PANTAU_WORKFLOW=ci-cd.yml" \
      "DOKPLOY_URL=http://localhost:3000" \
      "DOKPLOY_API_KEY=$api_key" \
      "DOKPLOY_COMPOSE_ID=$compose_id" \
      "GITHUB_TOKEN=" \
      "PANTAU_URL=https://pantau.mismail.my.id" > "$ENV_FILE"
  )
  echo "Konfigurasi disimpan di $ENV_FILE (hanya bisa dibaca root)."
else
  echo "Konfigurasi lama di $ENV_FILE dipakai."
fi

systemctl daemon-reload
systemctl enable --now pantau-deploy.timer >/dev/null
systemctl start pantau-deploy.service || true

echo
echo "Hasil pengecekan pertama:"
journalctl -t pantau-deploy -n 3 --no-pager -o cat
echo
echo "Selesai. Pengecek berjalan tiap 90 detik. Lihat log: journalctl -u pantau-deploy -f"
