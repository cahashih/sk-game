#!/usr/bin/env bash
set -euo pipefail

# Idempotent VPS provision & deploy script executed by GitHub Actions.
# Usage: sudo bash deploy-vps.sh <staging|prod>

TARGET_ENV="${1:?Missing target env (staging|prod)}"

if [ "$TARGET_ENV" = "staging" ]; then
  DOMAIN="sk-test.pblaze.ru"
  WEB_DIR="/var/www/sk-game-staging"
  APP_DIR="/opt/sk-game-staging"
  DATA_DIR="/var/lib/sk-game-staging"
  RUNTIME_FILE="/etc/sk-game-staging-runtime.json"
  SERVICE="sk-game-staging"
  PORT="8103"
  ENV_FILE="/etc/sk-game-staging.env"
  DEFAULT_BYPASS="1"
else
  DOMAIN="sk-game.pblaze.ru"
  WEB_DIR="/var/www/sk-game"
  APP_DIR="/opt/sk-game"
  DATA_DIR="/var/lib/sk-game"
  RUNTIME_FILE="/etc/sk-game-runtime.json"
  SERVICE="sk-game"
  PORT="8104"
  ENV_FILE="/etc/sk-game.env"
  DEFAULT_BYPASS="0"
fi

# 1. Ensure Node.js 22 LTS exists
NEED_NODE=0
if ! command -v node >/dev/null 2>&1; then
  NEED_NODE=1
else
  NODE_MAJOR=$(node -v | sed -E 's/^v([0-9]+).*/\1/')
  if [ "${NODE_MAJOR:-0}" -lt 22 ]; then
    NEED_NODE=1
  fi
fi

if [ "$NEED_NODE" = "1" ]; then
  echo "[deploy-vps] Installing Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
fi

# 2. Ensure web, infra & persistent SQLite directories have clean permissions
mkdir -p "$WEB_DIR" "$APP_DIR/infra/nginx" "$APP_DIR/infra/systemd" "$DATA_DIR"
chmod 755 "$WEB_DIR" "$APP_DIR"
chown -R www-data:www-data "$DATA_DIR"
chmod 750 "$DATA_DIR"

# 3. Ensure non-clobbering backend env file exists
if [ ! -f "$ENV_FILE" ]; then
  cat > "$ENV_FILE" <<EOF
# Managed bootstrap defaults (edit secrets directly on VPS; CI never overwrites existing file)
VK_APP_ID=
VK_APP_SECRET=
SESSION_SECRET=
DEV_BYPASS_AUTH=$DEFAULT_BYPASS
EOF
  chmod 640 "$ENV_FILE"
  chown root:www-data "$ENV_FILE"
fi

# 4. Ensure runtime config JSON for VkOnlyGate exists
if [ "$TARGET_ENV" = "staging" ]; then
  cat > "$RUNTIME_FILE" <<'EOF'
{"env":"staging","allowDirectAccess":true,"vkAppId":""}
EOF
  chmod 644 "$RUNTIME_FILE"
elif [ ! -f "$RUNTIME_FILE" ]; then
  cat > "$RUNTIME_FILE" <<'EOF'
{"env":"prod","allowDirectAccess":false,"vkAppId":""}
EOF
  chmod 644 "$RUNTIME_FILE"
fi

# 5. Install systemd unit & restart Node backend service if server.mjs exists
UNIT_SRC="$APP_DIR/infra/systemd/${SERVICE}.service"
UNIT_DST="/etc/systemd/system/${SERVICE}.service"
if [ -f "$UNIT_SRC" ]; then
  if [ ! -f "$UNIT_DST" ] || ! cmp -s "$UNIT_SRC" "$UNIT_DST"; then
    cp "$UNIT_SRC" "$UNIT_DST"
    chmod 644 "$UNIT_DST"
    systemctl daemon-reload
  fi
  systemctl enable "$SERVICE" >/dev/null 2>&1 || true
fi

if [ -f "$APP_DIR/server.mjs" ]; then
  chmod 644 "$APP_DIR/server.mjs"
  systemctl restart "$SERVICE"

  for i in $(seq 1 20); do
    if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
      break
    fi
    sleep 0.5
  done

  if ! curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
    journalctl -u "$SERVICE" -n 30 --no-pager || true
    exit 1
  fi

  node --input-type=module -e "
const http = await import('node:http');
const crypto = await import('node:crypto');
const res = await fetch('http://127.0.0.1:${PORT}/api/health');
const health = await res.json();
if (!health.ok) throw new Error('Health failed: ' + JSON.stringify(health));
await new Promise((resolve, reject) => {
  const key = crypto.randomBytes(16).toString('base64');
  const req = http.request({
    hostname: '127.0.0.1',
    port: ${PORT},
    path: '/ws',
    headers: {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Key': key,
      'Sec-WebSocket-Version': '13'
    }
  });
  req.on('upgrade', (_r, socket) => { socket.destroy(); resolve(); });
  req.on('error', reject);
  req.setTimeout(3000, () => { req.destroy(new Error('WS timeout')); });
  req.end();
});
console.log('[deploy-vps] Local HTTP & WS upgrade OK on port ${PORT}');
"
fi

# 6. Sync shared rate-limit & security/CSP header snippets
NGINX_RELOAD=0
RATE_SRC="$APP_DIR/infra/nginx/sk-game-ratelimit.conf"
RATE_DST="/etc/nginx/conf.d/sk-game-ratelimit.conf"
if [ -f "$RATE_SRC" ] && { [ ! -f "$RATE_DST" ] || ! cmp -s "$RATE_SRC" "$RATE_DST"; }; then
  cp "$RATE_SRC" "$RATE_DST"
  chmod 644 "$RATE_DST"
  NGINX_RELOAD=1
fi

HEADER_SRC="$APP_DIR/infra/nginx/sk-game-headers.conf"
HEADER_DST="/etc/nginx/snippets/sk-game-headers.conf"
if [ ! -f "$HEADER_DST" ] || ! cmp -s "$HEADER_SRC" "$HEADER_DST"; then
  cp "$HEADER_SRC" "$HEADER_DST"
  chmod 644 "$HEADER_DST"
  NGINX_RELOAD=1
fi

# 7. Issue Let's Encrypt certificate via ACME webroot if missing
SITE_AVAIL="/etc/nginx/sites-available/$DOMAIN"
SITE_ENABLED="/etc/nginx/sites-enabled/$DOMAIN"
CERT_PEM="/etc/letsencrypt/live/${DOMAIN}/fullchain.pem"

if [ ! -f "$CERT_PEM" ]; then
  echo "[deploy-vps] Issuing SSL certificate for $DOMAIN..."
  mkdir -p "$WEB_DIR/.well-known/acme-challenge"
  chmod 755 "$WEB_DIR" "$WEB_DIR/.well-known" "$WEB_DIR/.well-known/acme-challenge"
  cat > "$SITE_AVAIL" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;
    root $WEB_DIR;

    location ^~ /.well-known/acme-challenge/ {
        try_files \$uri =404;
    }

    location / {
        return 200 'Provisioning SSL...';
    }
}
EOF
  ln -sf "$SITE_AVAIL" "$SITE_ENABLED"
  nginx -t
  systemctl reload nginx
  certbot certonly --webroot -w "$WEB_DIR" -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --keep-until-expiring
  NGINX_RELOAD=1
fi

# 8. Install HTTPS Nginx virtual host
SITE_SRC="$APP_DIR/infra/nginx/${DOMAIN}.conf"
if [ ! -f "$SITE_AVAIL" ] || ! cmp -s "$SITE_SRC" "$SITE_AVAIL"; then
  cp "$SITE_SRC" "$SITE_AVAIL"
  chmod 644 "$SITE_AVAIL"
  NGINX_RELOAD=1
fi
if [ ! -L "$SITE_ENABLED" ]; then
  ln -sf "$SITE_AVAIL" "$SITE_ENABLED"
  NGINX_RELOAD=1
fi

if [ "$NGINX_RELOAD" = "1" ]; then
  nginx -t
  systemctl reload nginx
fi

echo "[deploy-vps] Completed deploy for $TARGET_ENV ($DOMAIN)!"
