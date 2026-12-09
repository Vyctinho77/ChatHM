#!/bin/sh
# Backup do ChatHM: banco (pg_dump cifrado com age) + anexos (cópia incremental) para um destino S3 compatível.
#   backup.sh once   -> faz um backup agora e sai (0 = ok, diferente de 0 = falhou)
#   backup.sh loop   -> faz um por dia, às BACKUP_HOUR (padrão 03:30, fuso TZ), para sempre
# Nada aqui apaga anexos do destino: o app só acrescenta arquivos, e uma cópia que nunca apaga protege também de exclusão por engano.
set -eu

: "${DATABASE_URL:?defina DATABASE_URL}"
: "${AGE_RECIPIENT:?defina AGE_RECIPIENT (chave PÚBLICA age; a privada fica fora do servidor)}"
: "${BACKUP_REMOTE_TYPE:?defina BACKUP_REMOTE_TYPE (s3)}"
BACKUP_BUCKET="${BACKUP_BUCKET:?defina BACKUP_BUCKET}"
BACKUP_PREFIX="${BACKUP_PREFIX:-chathm}"
ATTACHMENTS_DIR="${ATTACHMENTS_DIR:-/data/attachments}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
MIN_KEEP="${MIN_KEEP:-7}"
BACKUP_HOUR="${BACKUP_HOUR:-03:30}"
MIN_DUMP_BYTES="${MIN_DUMP_BYTES:-2048}"

# Configuração do rclone por variáveis (RCLONE_CONFIG_DEST_*), sem arquivo no disco.
export RCLONE_CONFIG="${RCLONE_CONFIG:-/dev/null}"
export RCLONE_CONFIG_DEST_TYPE="$BACKUP_REMOTE_TYPE"
[ -n "${BACKUP_ENDPOINT:-}" ]   && export RCLONE_CONFIG_DEST_ENDPOINT="$BACKUP_ENDPOINT"
[ -n "${BACKUP_PROVIDER:-}" ]   && export RCLONE_CONFIG_DEST_PROVIDER="$BACKUP_PROVIDER"
[ -n "${BACKUP_REGION:-}" ]     && export RCLONE_CONFIG_DEST_REGION="$BACKUP_REGION"
export RCLONE_CONFIG_DEST_ACCESS_KEY_ID="${BACKUP_ACCESS_KEY:?defina BACKUP_ACCESS_KEY}"
export RCLONE_CONFIG_DEST_SECRET_ACCESS_KEY="${BACKUP_SECRET_KEY:?defina BACKUP_SECRET_KEY}"
export RCLONE_CONFIG_DEST_NO_CHECK_BUCKET=true
DEST="DEST:${BACKUP_BUCKET}/${BACKUP_PREFIX}"

log() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) backup: $*"; }

ping_hc() { # $1 = "" (ok) | /fail ; aviso opcional a um monitor (ex.: healthchecks.io)
  [ -n "${HEARTBEAT_URL:-}" ] && curl -fsS -m 10 --retry 2 "${HEARTBEAT_URL}$1" >/dev/null 2>&1 || true
}

run_once() {
  ts="$(date -u +%Y%m%d-%H%M%S)"
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  dump="$work/chathm-$ts.dump.age"

  log "dump do banco"
  # Formato custom (comprimido, restaura por partes). Só o schema public: o resto é do Supabase.
  # O dump segue direto para a cifra: texto claro nunca vai ao disco.
  pg_dump --format=custom --schema=public --no-owner --no-privileges "$DATABASE_URL" \
    | age -r "$AGE_RECIPIENT" > "$dump"
  size=$(wc -c < "$dump")
  if [ "$size" -lt "$MIN_DUMP_BYTES" ]; then
    log "ERRO: dump com $size bytes (mínimo $MIN_DUMP_BYTES); abortando"; return 1
  fi
  ( cd "$work" && sha256sum "chathm-$ts.dump.age" > "chathm-$ts.dump.age.sha256" )
  # O dump não leva as extensões (citext, pgcrypto, unaccent) nem diz em que schema estão; guardamos isso ao lado para a restauração.
  psql "$DATABASE_URL" -At -c "select extname||' '||extnamespace::regnamespace::text from pg_extension where extname<>'plpgsql' order by 1" \
    > "$work/chathm-$ts.dump.age.ext"

  log "enviando dump ($size bytes)"
  rclone copyto "$dump" "$DEST/db/chathm-$ts.dump.age" --s3-no-head
  rclone copyto "$dump.sha256" "$DEST/db/chathm-$ts.dump.age.sha256" --s3-no-head
  rclone copyto "$dump.ext" "$DEST/db/chathm-$ts.dump.age.ext" --s3-no-head
  # Confere o que chegou ao destino (tamanho e soma), não só o que saiu daqui.
  remote_sum=$(rclone cat "$DEST/db/chathm-$ts.dump.age" | sha256sum | cut -d' ' -f1)
  local_sum=$(cut -d' ' -f1 "$dump.sha256")
  if [ "$remote_sum" != "$local_sum" ]; then
    log "ERRO: soma do dump no destino difere da local"; return 1
  fi

  if [ -d "$ATTACHMENTS_DIR" ]; then
    log "copiando anexos (incremental, sem apagar no destino)"
    # Já vêm cifrados pelo app (AES-256-GCM). `copy` só envia o que é novo ou mudou.
    rclone copy "$ATTACHMENTS_DIR" "$DEST/attachments" --transfers 4 --checkers 8 --s3-no-head
  else
    log "AVISO: $ATTACHMENTS_DIR não existe; anexos não copiados"
  fi

  log "aplicando retenção (${RETENTION_DAYS} dias, mantendo ao menos ${MIN_KEEP} dumps)"
  prune_old_dumps

  # Marca de sucesso legível por quem for conferir (data e tamanho).
  printf '%s dump=%s bytes=%s\n' "$ts" "chathm-$ts.dump.age" "$size" > "$work/last-success.txt"
  rclone copyto "$work/last-success.txt" "$DEST/last-success.txt" --s3-no-head
  log "ok"
}

prune_old_dumps() {
  total=$(rclone lsf "$DEST/db" --files-only | grep -c '\.dump\.age$' || true)
  [ "$total" -le "$MIN_KEEP" ] && return 0
  # Candidatos: mais velhos que o prazo; nunca apaga se restaria menos que MIN_KEEP.
  old=$(rclone lsf "$DEST/db" --files-only --min-age "${RETENTION_DAYS}d" | grep '\.dump\.age$' | sort || true)
  [ -z "$old" ] && return 0
  can_delete=$((total - MIN_KEEP))
  echo "$old" | head -n "$can_delete" | while read -r f; do
    rclone deletefile "$DEST/db/$f" --s3-no-head
    rclone deletefile "$DEST/db/$f.sha256" --s3-no-head 2>/dev/null || true
    rclone deletefile "$DEST/db/$f.ext" --s3-no-head 2>/dev/null || true
    log "removido $f"
  done
}

seconds_until() { # HH:MM -> segundos até a próxima ocorrência
  now=$(date +%s)
  target=$(date -d "$(date +%Y-%m-%d) $1" +%s)
  [ "$target" -le "$now" ] && target=$((target + 86400))
  echo $((target - now))
}

case "${1:-loop}" in
  once)
    if run_once; then ping_hc ""; else ping_hc "/fail"; exit 1; fi ;;
  loop)
    log "agendado diariamente às $BACKUP_HOUR (${TZ:-UTC})"
    while :; do
      sleep "$(seconds_until "$BACKUP_HOUR")"
      # Subshell: uma falha não derruba o laço; o monitor externo avisa.
      if ( run_once ); then ping_hc ""; else log "FALHOU"; ping_hc "/fail"; fi
    done ;;
  *) echo "uso: backup.sh once|loop" >&2; exit 2 ;;
esac
