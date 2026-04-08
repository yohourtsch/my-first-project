#!/usr/bin/env bash
set -euo pipefail

APP_NAME="linglong-site"
APP_DIR="/var/www/${APP_NAME}"
ENV_FILE="/etc/${APP_NAME}.env"
SERVICE_FILE="/etc/systemd/system/${APP_NAME}.service"
NGINX_CONF="/etc/nginx/conf.d/${APP_NAME}.conf"
IP_ADDR="47.88.85.66"
DOMAIN="${DOMAIN:-linglongjinshu.com}"
WWW_DOMAIN="${WWW_DOMAIN:-}"
LETSENCRYPT_EMAIL="${LETSENCRYPT_EMAIL:-}"

SMTP_HOST="${SMTP_HOST:-smtp.gmail.com}"
SMTP_PORT="${SMTP_PORT:-465}"
SMTP_SECURE="${SMTP_SECURE:-true}"
SMTP_USER="${SMTP_USER:-yehongzhe618@gmail.com}"
SMTP_FROM_NAME="${SMTP_FROM_NAME:-Linglong Website Inquiry}"
SMTP_FROM_EMAIL="${SMTP_FROM_EMAIL:-yehongzhe618@gmail.com}"
CONTACT_TARGET_EMAIL="${CONTACT_TARGET_EMAIL:-yehongzhe618@gmail.com}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "ERROR: please run as root"
  exit 1
fi

if [[ -z "${LETSENCRYPT_EMAIL}" ]]; then
  LETSENCRYPT_EMAIL="${SMTP_USER}"
fi

echo "[1/11] Installing system packages..."
dnf -y update
dnf -y install curl nginx gcc-c++ make python3 policycoreutils-python-utils firewalld certbot python3-certbot-nginx

echo "[2/11] Installing Node.js 20..."
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed 's/^v//' | cut -d. -f1)"
else
  NODE_MAJOR="0"
fi
if [[ "${NODE_MAJOR}" -lt 20 ]]; then
  curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
  dnf -y install nodejs
fi
node -v
npm -v

echo "[3/11] Checking project files..."
mkdir -p "${APP_DIR}"
if [[ ! -f "${APP_DIR}/package.json" ]]; then
  echo "ERROR: ${APP_DIR}/package.json not found."
  echo "Please upload your project files to ${APP_DIR} first."
  exit 1
fi

echo "[4/11] Installing npm dependencies..."
cd "${APP_DIR}"
if [[ -f package-lock.json ]]; then
  npm ci --omit=dev
else
  npm install --omit=dev
fi

echo "[5/11] Preparing writable folders..."
mkdir -p data uploads assets/certs/pages
chown -R nginx:nginx "${APP_DIR}"
chmod -R u+rwX,g+rwX "${APP_DIR}/data" "${APP_DIR}/uploads"

echo "[6/11] Writing environment file..."
if [[ -z "${SMTP_PASS:-}" ]]; then
  read -rsp "Enter Gmail SMTP app password: " SMTP_PASS
  echo
fi
if [[ -z "${SMTP_PASS}" ]]; then
  echo "ERROR: SMTP_PASS is required."
  exit 1
fi

cat > "${ENV_FILE}" <<EOF
PORT=3000
NODE_ENV=production
SMTP_HOST=${SMTP_HOST}
SMTP_PORT=${SMTP_PORT}
SMTP_SECURE=${SMTP_SECURE}
SMTP_USER=${SMTP_USER}
SMTP_PASS=${SMTP_PASS}
SMTP_FROM_NAME=${SMTP_FROM_NAME}
SMTP_FROM_EMAIL=${SMTP_FROM_EMAIL}
CONTACT_TARGET_EMAIL=${CONTACT_TARGET_EMAIL}
EOF
chmod 600 "${ENV_FILE}"
chown root:root "${ENV_FILE}"

echo "[7/11] Creating systemd service..."
cat > "${SERVICE_FILE}" <<EOF
[Unit]
Description=Linglong Site
After=network.target

[Service]
Type=simple
User=nginx
Group=nginx
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=/usr/bin/node ${APP_DIR}/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now "${APP_NAME}"

echo "[8/11] Configuring Nginx..."
if [[ -f /etc/nginx/conf.d/default.conf ]]; then
  mv -f /etc/nginx/conf.d/default.conf /etc/nginx/conf.d/default.conf.bak
fi

SERVER_NAMES="${DOMAIN}"
if [[ -n "${WWW_DOMAIN}" && "${WWW_DOMAIN}" != "${DOMAIN}" ]]; then
  SERVER_NAMES="${SERVER_NAMES} ${WWW_DOMAIN}"
fi

cat > "${NGINX_CONF}" <<EOF
server {
    listen 80;
    server_name ${SERVER_NAMES};

    client_max_body_size 20m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF

nginx -t
systemctl enable --now nginx
systemctl reload nginx

echo "[9/11] SELinux / firewall tuning..."
if command -v getenforce >/dev/null 2>&1 && [[ "$(getenforce)" == "Enforcing" ]]; then
  setsebool -P httpd_can_network_connect 1 || true
fi

if systemctl is-active firewalld >/dev/null 2>&1; then
  firewall-cmd --permanent --add-service=http || true
  firewall-cmd --permanent --add-service=https || true
  firewall-cmd --permanent --add-service=ssh || true
  firewall-cmd --reload || true
fi

echo "[10/11] Enabling HTTPS certificate..."
if [[ -z "${LETSENCRYPT_EMAIL}" ]]; then
  echo "ERROR: LETSENCRYPT_EMAIL is required for certificate registration."
  echo "Example:"
  echo "  LETSENCRYPT_EMAIL=ops@${DOMAIN} bash ${0}"
  exit 1
fi

CERTBOT_DOMAINS=(-d "${DOMAIN}")
if [[ -n "${WWW_DOMAIN}" && "${WWW_DOMAIN}" != "${DOMAIN}" ]]; then
  CERTBOT_DOMAINS+=(-d "${WWW_DOMAIN}")
fi

certbot --nginx \
  --non-interactive \
  --agree-tos \
  --redirect \
  --keep-until-expiring \
  --email "${LETSENCRYPT_EMAIL}" \
  "${CERTBOT_DOMAINS[@]}"

echo "[11/11] Health check..."
for i in {1..20}; do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null; then
    break
  fi
  sleep 1
done

echo "================================================="
echo "Deploy completed."
echo "Site URL: https://${DOMAIN}"
echo "Service status: systemctl status ${APP_NAME} --no-pager"
echo "Service logs:   journalctl -u ${APP_NAME} -n 100 --no-pager"
echo "Cert renew test: certbot renew --dry-run"
echo "================================================="
