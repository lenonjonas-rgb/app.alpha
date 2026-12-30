#!/usr/bin/env bash
# =============================================================================
# Backup diário do PostgreSQL (Supabase self-hosted) -> Cloudflare R2
# -----------------------------------------------------------------------------
# - pg_dump compactado (.sql.gz) do banco "postgres" + dump das roles
# - envio para um bucket R2 SEPARADO via rclone (remote configurado por env,
#   sem arquivo rclone.conf com segredo em disco)
# - retenção local de BACKUP_RETENTION_DAYS dias (padrão 7)
#
# Cron (diário às 03:00):
#   0 3 * * * /opt/supabase-infra/scripts/backup-postgres.sh >> /opt/supabase-infra/logs/backup.log 2>&1
# =============================================================================
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INFRA_DIR="${INFRA_DIR:-$(dirname "$SCRIPT_DIR")}"
ENV_FILE="${ENV_FILE:-$INFRA_DIR/.env}"
DB_CONTAINER="${DB_CONTAINER:-supabase-db}"

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
fail() { log "ERRO: $*"; exit 1; }

# Lê uma variável do .env sem executar o arquivo (valores com espaços/aspas
# não quebram o script e nada do .env é avaliado como código).
env_get() {
  local key="$1" line value
  line="$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 || true)"
  value="${line#*=}"
  value="${value%$'\r'}"
  if [[ "$value" =~ ^\'(.*)\'$ || "$value" =~ ^\"(.*)\"$ ]]; then
    value="${BASH_REMATCH[1]}"
  fi
  printf '%s' "$value"
}

[[ -r "$ENV_FILE" ]] || fail "arquivo .env não encontrado em $ENV_FILE"
command -v docker >/dev/null || fail "docker não instalado"
command -v rclone >/dev/null || fail "rclone não instalado"

POSTGRES_PASSWORD="$(env_get POSTGRES_PASSWORD)"
POSTGRES_DB="$(env_get POSTGRES_DB)"; POSTGRES_DB="${POSTGRES_DB:-postgres}"
R2_ACCOUNT_ID="$(env_get R2_ACCOUNT_ID)"
R2_BACKUP_BUCKET="$(env_get R2_BACKUP_BUCKET)"
R2_BACKUP_ACCESS_KEY_ID="$(env_get R2_BACKUP_ACCESS_KEY_ID)"
R2_BACKUP_SECRET_ACCESS_KEY="$(env_get R2_BACKUP_SECRET_ACCESS_KEY)"
R2_BACKUP_PREFIX="$(env_get R2_BACKUP_PREFIX)"; R2_BACKUP_PREFIX="${R2_BACKUP_PREFIX:-postgres}"
BACKUP_DIR="$(env_get BACKUP_DIR)"; BACKUP_DIR="${BACKUP_DIR:-$INFRA_DIR/backups}"
BACKUP_RETENTION_DAYS="$(env_get BACKUP_RETENTION_DAYS)"; BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"

for v in POSTGRES_PASSWORD R2_ACCOUNT_ID R2_BACKUP_BUCKET R2_BACKUP_ACCESS_KEY_ID R2_BACKUP_SECRET_ACCESS_KEY; do
  [[ -n "${!v}" ]] || fail "variável $v vazia no .env"
done
[[ "$BACKUP_RETENTION_DAYS" =~ ^[1-9][0-9]*$ ]] || fail "BACKUP_RETENTION_DAYS deve ser um inteiro >= 1"

mkdir -p "$BACKUP_DIR"

# Impede duas execuções simultâneas
exec 9>"$BACKUP_DIR/.backup.lock"
flock -n 9 || fail "outro backup já está em execução"

docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null | grep -q true \
  || fail "container $DB_CONTAINER não está rodando"

STAMP="$(date -u '+%Y%m%dT%H%M%SZ')"
DUMP_FILE="$BACKUP_DIR/${POSTGRES_DB}_${STAMP}.sql.gz"
ROLES_FILE="$BACKUP_DIR/roles_${STAMP}.sql.gz"

# Remove arquivos parciais se algo falhar no meio
cleanup_partial() { rm -f "$DUMP_FILE.part" "$ROLES_FILE.part"; }
trap cleanup_partial ERR

# supabase_admin é o superusuário da imagem; necessário para ler os schemas
# internos (auth, storage, realtime...). A senha vai por env, nunca no argv.
log "Gerando dump de $POSTGRES_DB..."
docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" "$DB_CONTAINER" \
  pg_dump -h 127.0.0.1 -U supabase_admin -d "$POSTGRES_DB" \
    --no-owner --no-privileges --quote-all-identifiers \
  | gzip -9 > "$DUMP_FILE.part"
mv "$DUMP_FILE.part" "$DUMP_FILE"

log "Gerando dump das roles..."
docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" "$DB_CONTAINER" \
  pg_dumpall -h 127.0.0.1 -U supabase_admin --roles-only --no-role-passwords \
  | gzip -9 > "$ROLES_FILE.part"
mv "$ROLES_FILE.part" "$ROLES_FILE"

gzip -t "$DUMP_FILE" "$ROLES_FILE" || fail "arquivo de backup corrompido"
log "Dump OK: $(du -h "$DUMP_FILE" | cut -f1) ($DUMP_FILE)"

# Remote rclone "r2backup" definido somente por variáveis de ambiente
export RCLONE_CONFIG_R2BACKUP_TYPE=s3
export RCLONE_CONFIG_R2BACKUP_PROVIDER=Cloudflare
export RCLONE_CONFIG_R2BACKUP_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
export RCLONE_CONFIG_R2BACKUP_REGION=auto
export RCLONE_CONFIG_R2BACKUP_ACCESS_KEY_ID="$R2_BACKUP_ACCESS_KEY_ID"
export RCLONE_CONFIG_R2BACKUP_SECRET_ACCESS_KEY="$R2_BACKUP_SECRET_ACCESS_KEY"
# Token restrito ao bucket não pode listar/criar buckets
export RCLONE_CONFIG_R2BACKUP_NO_CHECK_BUCKET=true

REMOTE="r2backup:${R2_BACKUP_BUCKET}/${R2_BACKUP_PREFIX}/$(date -u '+%Y/%m')"
log "Enviando para $REMOTE ..."
rclone copy "$DUMP_FILE" "$REMOTE" --retries 5 --low-level-retries 10 --s3-chunk-size 16M
rclone copy "$ROLES_FILE" "$REMOTE" --retries 5 --low-level-retries 10
log "Upload concluído."

# Retenção local (a retenção remota é feita por regra de ciclo de vida no R2)
log "Removendo backups locais com mais de $BACKUP_RETENTION_DAYS dias..."
find "$BACKUP_DIR" -maxdepth 1 -type f -name '*.sql.gz' -mtime "+$((BACKUP_RETENTION_DAYS - 1))" -print -delete

log "Backup finalizado com sucesso."
