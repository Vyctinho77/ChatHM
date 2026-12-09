#!/bin/sh
# Copia os anexos (já cifrados pelo app com AES-256-GCM) para um bucket S3 privado. O banco tem backup à parte (Supabase, veja docs/backup.md).
#   anexos.sh once     -> copia agora e confere (0 = ok)
#   anexos.sh loop     -> uma vez por dia, às BACKUP_HOUR
#   anexos.sh restore-test -> baixa uma amostra do bucket e compara com os arquivos locais
# ATENÇÃO (B2 grátis): HeadObject e download contam como transações "Classe B" (cota diária de 2.500; estourou na 1ª cópia, com 5.206 HEADs x 3 tentativas, e o B2 passou a responder 403
# até a meia-noite UTC). Por isso a cópia usa --size-only e --s3-no-head*: só envia (Classe A, grátis) e lista (Classe C). Só o restore-test baixa (SAMPLE arquivos, poucos).
# NUNCA apaga no bucket: o app só acrescenta arquivos (chave = UUID), e uma cópia que não apaga também protege de exclusão por engano.
set -eu

ATTACHMENTS_DIR="${ATTACHMENTS_DIR:-/data/attachments}"
BACKUP_BUCKET="${BACKUP_BUCKET:?defina BACKUP_BUCKET}"
BACKUP_PREFIX="${BACKUP_PREFIX:-anexos}"
BACKUP_HOUR="${BACKUP_HOUR:-03:50}"
MAX_BUCKET_GB="${MAX_BUCKET_GB:-9}"          # B2 grátis = 10 GB; avisa antes de estourar
SAMPLE="${SAMPLE:-20}"

export RCLONE_CONFIG="${RCLONE_CONFIG:-/dev/null}"
export RCLONE_CONFIG_DEST_TYPE=s3
export RCLONE_CONFIG_DEST_PROVIDER="${BACKUP_PROVIDER:-Other}"
export RCLONE_CONFIG_DEST_ENDPOINT="${BACKUP_ENDPOINT:?defina BACKUP_ENDPOINT}"
export RCLONE_CONFIG_DEST_ACCESS_KEY_ID="${BACKUP_ACCESS_KEY:?defina BACKUP_ACCESS_KEY}"
export RCLONE_CONFIG_DEST_SECRET_ACCESS_KEY="${BACKUP_SECRET_KEY:?defina BACKUP_SECRET_KEY}"
export RCLONE_CONFIG_DEST_NO_CHECK_BUCKET=true
DEST="DEST:${BACKUP_BUCKET}/${BACKUP_PREFIX}"

log() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) anexos: $*"; }
ping_hc() { [ -n "${HEARTBEAT_URL:-}" ] && curl -fsS -m 10 --retry 2 "${HEARTBEAT_URL}$1" >/dev/null 2>&1 || true; }

run_once() {
  [ -d "$ATTACHMENTS_DIR" ] || { log "ERRO: $ATTACHMENTS_DIR não existe (volume não montado?)"; return 1; }
  local_n=$(find "$ATTACHMENTS_DIR" -type f | wc -l)
  [ "$local_n" -gt 0 ] || { log "ERRO: nenhum arquivo local; recusando (volume vazio não é backup)"; return 1; }
  log "copiando $local_n arquivos locais (só os novos sobem)"
  # --size-only e --s3-no-head*: o B2 respondeu 403 ao HeadObject (usado para ler a data de modificação) no VPS; os arquivos do app nunca mudam, então comparar por nome+tamanho basta.
  FLAGS="--size-only --s3-no-head --s3-no-head-object --transfers 4 --checkers 8 --retries 3"
  rc=0; rclone copy "$ATTACHMENTS_DIR" "$DEST" $FLAGS --stats-one-line -v >/tmp/copy.log 2>&1 || rc=$?
  tail -n 3 /tmp/copy.log
  [ "$rc" -eq 0 ] || { log "ERRO: rclone copy terminou com código $rc"; return 1; }
  # Segunda passada rápida: pega arquivos que o app gravou durante a primeira (a cópia inicial leva minutos).
  rclone copy "$ATTACHMENTS_DIR" "$DEST" $FLAGS >/dev/null 2>&1 || true
  # Confere: todo arquivo local existe no bucket com o mesmo tamanho (não confia só no "copy").
  if rclone check "$ATTACHMENTS_DIR" "$DEST" --one-way --size-only 2>&1 | tail -n 3 | grep -q " 0 differences found"; then
    :
  else
    log "ERRO: arquivos locais ausentes ou com tamanho diferente no bucket"; rclone check "$ATTACHMENTS_DIR" "$DEST" --one-way --size-only 2>&1 | tail -n 8; return 1
  fi
  bytes=$(rclone size "$DEST" --json | sed -n 's/.*"bytes":\([0-9]*\).*/\1/p')
  gb=$(( ${bytes:-0} / 1073741824 ))
  printf '%s local=%s bucket_bytes=%s\n' "$(date -u +%FT%TZ)" "$local_n" "$bytes" > /tmp/ultimo-sucesso.txt
  rclone copyto /tmp/ultimo-sucesso.txt "DEST:${BACKUP_BUCKET}/${BACKUP_PREFIX}-ultimo-sucesso.txt" --ignore-times --s3-no-head --s3-no-head-object
  if [ "$gb" -ge "$MAX_BUCKET_GB" ]; then log "AVISO: bucket com ${gb} GB (limite grátis ~10 GB)"; return 2; fi
  log "ok: $local_n arquivos conferidos; bucket com ${bytes} bytes"
}

restore_test() { # baixa amostra e compara byte a byte com o local
  work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
  files=$(rclone lsf "$DEST" -R --files-only | shuf -n "$SAMPLE")
  [ -n "$files" ] || { log "FALHA: bucket vazio"; return 1; }
  bad=0; n=0
  for f in $files; do
    n=$((n+1)); rclone copyto "$DEST/$f" "$work/f" --s3-no-head-object 2>/dev/null || { log "não baixou: $f"; bad=$((bad+1)); continue; }
    if [ -f "$ATTACHMENTS_DIR/$f" ]; then cmp -s "$work/f" "$ATTACHMENTS_DIR/$f" || { log "DIFERE: $f"; bad=$((bad+1)); }; fi
  done
  [ "$bad" -eq 0 ] && log "restore-test OK: $n arquivos baixados e idênticos" || { log "restore-test FALHOU: $bad de $n"; return 1; }
}

seconds_until() { now=$(date +%s); target=$(date -d "$(date +%Y-%m-%d) $1" +%s); [ "$target" -le "$now" ] && target=$((target + 86400)); echo $((target - now)); }

case "${1:-loop}" in
  once) rc=0; run_once || rc=$?; if [ "$rc" -eq 0 ]; then ping_hc ""; else ping_hc "/fail"; fi; exit "$rc" ;;
  restore-test) restore_test ;;
  loop)
    log "agendado diariamente às $BACKUP_HOUR (${TZ:-UTC})"
    while :; do
      sleep "$(seconds_until "$BACKUP_HOUR")"
      rc=0; ( run_once ) || rc=$?
      if [ "$rc" -eq 0 ]; then ping_hc ""; else log "FALHOU/AVISO (código $rc)"; ping_hc "/fail"; fi
    done ;;
  *) echo "uso: anexos.sh once|loop|restore-test" >&2; exit 2 ;;
esac
