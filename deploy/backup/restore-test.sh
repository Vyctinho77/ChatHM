#!/bin/sh
# Teste de restauração: baixa o dump mais recente, decifra e restaura num banco DESCARTÁVEL, depois confere o conteúdo.
# Nunca roda contra o banco de produção. Uso (na VPS ou em qualquer máquina com a chave PRIVADA age):
#   AGE_IDENTITY_FILE=/caminho/chave-privada.txt RESTORE_DATABASE_URL=postgres://.../scratch restore-test.sh
set -eu

: "${AGE_IDENTITY_FILE:?defina AGE_IDENTITY_FILE (chave PRIVADA age, guardada fora do servidor)}"
: "${RESTORE_DATABASE_URL:?defina RESTORE_DATABASE_URL (banco descartável)}"
: "${BACKUP_REMOTE_TYPE:?}"; BACKUP_BUCKET="${BACKUP_BUCKET:?}"
BACKUP_PREFIX="${BACKUP_PREFIX:-chathm}"
SAMPLE="${ATTACHMENT_SAMPLE:-20}"

if [ -n "${DATABASE_URL:-}" ] && [ "$DATABASE_URL" = "$RESTORE_DATABASE_URL" ]; then
  echo "RECUSADO: RESTORE_DATABASE_URL é o banco de produção." >&2; exit 2
fi

export RCLONE_CONFIG="${RCLONE_CONFIG:-/dev/null}"
export RCLONE_CONFIG_DEST_TYPE="$BACKUP_REMOTE_TYPE"
[ -n "${BACKUP_ENDPOINT:-}" ] && export RCLONE_CONFIG_DEST_ENDPOINT="$BACKUP_ENDPOINT"
[ -n "${BACKUP_PROVIDER:-}" ] && export RCLONE_CONFIG_DEST_PROVIDER="$BACKUP_PROVIDER"
[ -n "${BACKUP_REGION:-}" ]   && export RCLONE_CONFIG_DEST_REGION="$BACKUP_REGION"
export RCLONE_CONFIG_DEST_ACCESS_KEY_ID="${BACKUP_ACCESS_KEY:?}"
export RCLONE_CONFIG_DEST_SECRET_ACCESS_KEY="${BACKUP_SECRET_KEY:?}"
export RCLONE_CONFIG_DEST_NO_CHECK_BUCKET=true
DEST="DEST:${BACKUP_BUCKET}/${BACKUP_PREFIX}"

export PGOPTIONS="-c client_min_messages=warning"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
log() { echo "$(date -u +%H:%M:%S) restore-test: $*"; }

latest=$(rclone lsf "$DEST/db" --files-only | grep '\.dump\.age$' | sort | tail -n 1)
[ -n "$latest" ] || { log "FALHA: nenhum dump no destino"; exit 1; }
log "dump mais recente: $latest"

rclone copyto "$DEST/db/$latest" "$work/dump.age"
rclone copyto "$DEST/db/$latest.sha256" "$work/dump.sha256"
rclone copyto "$DEST/db/$latest.ext" "$work/dump.ext"
[ "$(sha256sum "$work/dump.age" | cut -d' ' -f1)" = "$(cut -d' ' -f1 "$work/dump.sha256")" ] \
  || { log "FALHA: soma do arquivo baixado não confere"; exit 1; }

age -d -i "$AGE_IDENTITY_FILE" -o "$work/dump" "$work/dump.age"
log "decifrado; restaurando em banco descartável"

# Limpa o descartável (só o schema public) e restaura.
# Banco descartável limpo: recria public e as extensões (o dump não as leva) no mesmo schema de origem; depois restaura
# sem o item "CREATE SCHEMA public" do dump, que já existe.
psql "$RESTORE_DATABASE_URL" -v ON_ERROR_STOP=1 -q -c 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'
while read -r ext ns; do
  [ -n "$ext" ] || continue
  psql "$RESTORE_DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "CREATE SCHEMA IF NOT EXISTS \"$ns\"; CREATE EXTENSION IF NOT EXISTS \"$ext\" SCHEMA \"$ns\";"
done < "$work/dump.ext"
pg_restore -l "$work/dump" | grep -v ' SCHEMA - public' > "$work/dump.list"
pg_restore --no-owner --no-privileges --exit-on-error -L "$work/dump.list" -d "$RESTORE_DATABASE_URL" "$work/dump"

q() { psql "$RESTORE_DATABASE_URL" -At -v ON_ERROR_STOP=1 -c "$1"; }
tables=$(q "select count(*) from information_schema.tables where table_schema='public'")
migr=$(q "select coalesce(max(version_id),0) from goose_db_version where is_applied")
users=$(q "select count(*) from users")
msgs=$(q "select count(*) from messages")
log "tabelas=$tables migração=$migr usuários=$users mensagens=$msgs"
[ "$tables" -gt 10 ] && [ "$migr" -gt 0 ] && [ "$users" -gt 0 ] || { log "FALHA: conteúdo restaurado não parece um ChatHM"; exit 1; }

# Amostra de anexos: confere se os arquivos existem no destino (tamanho > 0).
log "conferindo amostra de $SAMPLE anexos no destino"
miss=0; n=0
for f in $(rclone lsf "$DEST/attachments" -R --files-only 2>/dev/null | shuf -n "$SAMPLE"); do
  n=$((n+1))
  sz=$(rclone size "$DEST/attachments/$f" --json | sed -n 's/.*"bytes":\([0-9]*\).*/\1/p')
  [ "${sz:-0}" -gt 0 ] || { miss=$((miss+1)); log "ausente/vazio: $f"; }
done
[ "$miss" -eq 0 ] || { log "FALHA: $miss de $n anexos da amostra ausentes"; exit 1; }

log "OK: restauração verificada em $(date -u +%Y-%m-%dT%H:%M:%SZ)"
