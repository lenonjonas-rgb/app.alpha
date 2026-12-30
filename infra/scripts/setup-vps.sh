#!/usr/bin/env bash
# =============================================================================
# Preparação inicial da VPS — Ubuntu 22.04 / 24.04 LTS
# -----------------------------------------------------------------------------
# Instala: Docker Engine + Compose plugin (repositório oficial), UFW, Fail2ban,
#          rclone (versão oficial, com provider Cloudflare R2) e atualizações
#          automáticas de segurança.
# Cria:    /opt/supabase-infra/{volumes,backups,logs,scripts,sql}
# Baixa:   os arquivos oficiais docker/volumes do Supabase no commit fixado.
#
# Uso (como root, a partir da pasta infra/ do repositório):
#   sudo bash scripts/setup-vps.sh
# =============================================================================
set -Eeuo pipefail

INFRA_DIR="${INFRA_DIR:-/opt/supabase-infra}"
# Commit oficial supabase/supabase usado como referência no docker-compose.yml
SUPABASE_REF="${SUPABASE_REF:-9a003b4ac08434d9b2cdce9d024ebf3785f653ca}"
SSH_PORT="${SSH_PORT:-22}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
fail() { printf '\033[1;31mERRO: %s\033[0m\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || fail "execute como root (sudo)."
. /etc/os-release
[[ "${ID:-}" == "ubuntu" ]] || fail "script feito para Ubuntu (detectado: ${ID:-?})."
case "${VERSION_ID:-}" in
  22.04|24.04) ;;
  *) echo "Aviso: Ubuntu ${VERSION_ID:-?} não testado (suportados: 22.04, 24.04)." ;;
esac

export DEBIAN_FRONTEND=noninteractive

# -----------------------------------------------------------------------------
log "Atualizando pacotes do sistema"
apt-get update -y
apt-get upgrade -y
apt-get install -y ca-certificates curl gnupg git unzip ufw fail2ban \
  python3-systemd unattended-upgrades

# -----------------------------------------------------------------------------
log "Instalando Docker Engine + Docker Compose plugin (repositório oficial)"
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker
docker compose version

# -----------------------------------------------------------------------------
log "Instalando rclone (instalador oficial; a versão do apt é antiga demais para R2)"
if ! command -v rclone >/dev/null 2>&1; then
  curl -fsSL https://rclone.org/install.sh | bash
fi
rclone version | head -n 1

# -----------------------------------------------------------------------------
log "Configurando firewall UFW (somente SSH, HTTP e HTTPS)"
# ATENÇÃO: portas publicadas pelo Docker ("ports:") ignoram o UFW. Por isso o
# docker-compose.yml só publica as portas do Caddy (80/443).
ufw default deny incoming
ufw default allow outgoing
ufw allow "${SSH_PORT}/tcp" comment 'SSH'
ufw allow 80/tcp comment 'HTTP (ACME + redirect)'
ufw allow 443/tcp comment 'HTTPS'
ufw allow 443/udp comment 'HTTP/3'
ufw --force enable
ufw status verbose

# -----------------------------------------------------------------------------
log "Configurando Fail2ban (proteção do SSH)"
cat > /etc/fail2ban/jail.local <<EOF
[DEFAULT]
bantime  = 1h
findtime = 10m
maxretry = 5
backend  = systemd
banaction = ufw

[sshd]
enabled = true
port    = ${SSH_PORT}
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

# -----------------------------------------------------------------------------
log "Ativando atualizações automáticas de segurança"
dpkg-reconfigure -f noninteractive unattended-upgrades

# -----------------------------------------------------------------------------
log "Criando estrutura em $INFRA_DIR"
install -d -m 0750 "$INFRA_DIR" "$INFRA_DIR/volumes" "$INFRA_DIR/scripts" "$INFRA_DIR/sql"
install -d -m 0700 "$INFRA_DIR/backups" "$INFRA_DIR/logs"

# Copia os arquivos deste repositório (infra/) se o script não roda de lá
if [[ "$SRC_DIR" != "$INFRA_DIR" ]]; then
  for f in docker-compose.yml Caddyfile .env.example README.md; do
    [[ -f "$SRC_DIR/$f" ]] && install -m 0640 "$SRC_DIR/$f" "$INFRA_DIR/$f"
  done
  install -m 0750 "$SRC_DIR"/scripts/*.sh "$INFRA_DIR/scripts/"
  install -m 0640 "$SRC_DIR"/sql/*.sql "$INFRA_DIR/sql/"
fi
chmod 0750 "$INFRA_DIR"/scripts/*.sh

# -----------------------------------------------------------------------------
log "Baixando docker/volumes oficiais do Supabase (commit $SUPABASE_REF)"
TMP_REPO="$(mktemp -d)"
trap 'rm -rf "$TMP_REPO"' EXIT
git -C "$TMP_REPO" init -q
git -C "$TMP_REPO" remote add origin https://github.com/supabase/supabase.git
git -C "$TMP_REPO" sparse-checkout set --no-cone /docker/volumes/
git -C "$TMP_REPO" fetch -q --depth 1 --filter=blob:none origin "$SUPABASE_REF"
git -C "$TMP_REPO" checkout -q FETCH_HEAD

for d in api db realtime functions; do
  # Copia/atualiza apenas os arquivos oficiais. Não apaga nada existente:
  # volumes/db/data (dados do banco) e as funções do projeto em
  # volumes/functions (manage-users, travel-route...) são preservados.
  install -d "$INFRA_DIR/volumes/$d"
  cp -a "$TMP_REPO/docker/volumes/$d/." "$INFRA_DIR/volumes/$d/"
done
install -d -m 0700 "$INFRA_DIR/volumes/db/data"

# -----------------------------------------------------------------------------
log "Preparando .env"
if [[ ! -f "$INFRA_DIR/.env" ]]; then
  cp "$INFRA_DIR/.env.example" "$INFRA_DIR/.env"
  echo "Criado $INFRA_DIR/.env a partir do exemplo — PREENCHA antes de subir a stack."
fi
chown root:root "$INFRA_DIR/.env"
chmod 600 "$INFRA_DIR/.env"

log "Concluído. Próximos passos: veja $INFRA_DIR/README.md (seção 4)."
