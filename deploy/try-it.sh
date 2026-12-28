#!/bin/sh
# Runs the whole platform locally, the way it runs in production (HTTPS, Docker images), in demo mode:
#   ./deploy/try-it.sh          then open https://localhost:8443/en/login and pick a demo clinic
#   ./deploy/try-it.sh down     to stop it and delete its data
# Needs Docker. The first run builds the images (a few minutes).
set -eu
cd "$(dirname "$0")"

compose() {
  docker compose -f docker-compose.prod.yml -f docker-compose.localtest.yml --env-file localtest.env "$@"
}

if [ "${1:-}" = "down" ]; then
  compose down -v
  exit 0
fi

# Throwaway secrets for this laptop only (git ignores localtest.env).
if [ ! -f localtest.env ]; then
  {
    echo "DOMAIN=localhost"
    echo "TAG=local"
    echo "IMAGE_OWNER=local"
    echo "SMTP_HOST=mailpit"
    for name in POSTGRES_PASSWORD JWT_SECRET MANAGE_SECRET; do
      echo "$name=$(openssl rand -hex 32)"
    done
  } > localtest.env
fi

compose up -d --build --wait --wait-timeout 600
cat <<EOF

Mawid is running.
  App (demo logins on the login page): https://localhost:8443/en/login   (or /ar/login)
  Emails it sends:                     http://localhost:8026
The certificate is Caddy's local one, so the browser asks once to trust it.
Stop and delete everything: ./deploy/try-it.sh down
EOF
