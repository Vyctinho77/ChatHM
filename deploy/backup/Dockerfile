# Imagem do backup do ChatHM: pg_dump (cliente 17), age (cifra), rclone (envio a qualquer S3 compatível).
FROM alpine:3.21
RUN apk add --no-cache postgresql17-client age rclone ca-certificates tzdata curl coreutils
COPY backup.sh restore-test.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/restore-test.sh
ENTRYPOINT ["/usr/local/bin/backup.sh"]
CMD ["loop"]
