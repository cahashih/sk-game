#!/usr/bin/env bash
set -euo pipefail

# Idempotent VPS provision & deploy script executed by GitHub Actions.
# Usage: sudo bash deploy-vps.sh <staging|prod>

TARGET_ENV="${1:?Missing target env (staging|prod)}"

if [ "$TARGET_ENV" = "staging" ]; then
  DOMAIN="sk-test.pblaze.ru"
  WEB_DIR="/var/www/sk-game-staging"
  APP_DIR="/opt/sk-game-staging"
  RUNTIME_FILE="/etc/sk-game-staging-runtime.json"
else
  DOMAIN="sk-game.pblaze.ru"
  WEB_DIR="/var/www/sk-game"
  APP_DIR="/opt/sk-game"
  RUNTIME_FILE="/etc/sk-game-runtime.json"
fi

# 1. Ensure web & infra directories have clean permissions
mkdir -p "$WEB_DIR" "$APP_DIR/infra/nginx"
chmod 755 "$WEB_DIR" "$APP_DIR"

# 2. Ensure runtime config JSON for VkOnlyGate exists
# Staging always allows direct Authelia-authenticated access; prod defaults to VK-only
# and preserves an existing /etc/sk-game-runtime.json (so manual vkAppId persists).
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

# 3. Sync shared security/CSP header snippet
NGINX_RELOAD=0
HEADER_SRC="$APP_DIR/infra/nginx/sk-game-headers.conf"
HEADER_DST="/etc/nginx/snippets/sk-game-headers.conf"
if [ ! -f "$HEADER_DST" ] || ! cmp -s "$HEADER_SRC" "$HEADER_DST"; then
  cp "$HEADER_SRC" "$HEADER_DST"
  chmod 644 "$HEADER_DST"
  NGINX_RELOAD=1
fi

# 4. Issue Let's Encrypt certificate via ACME webroot if missing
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

# 5. Install HTTPS Nginx virtual host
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
