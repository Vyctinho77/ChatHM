# Cópia diária dos anexos do ChatHM para um bucket S3 (Backblaze B2). Só rclone.
FROM alpine:3.21
RUN apk add --no-cache rclone ca-certificates tzdata curl coreutils
COPY anexos.sh /usr/local/bin/anexos.sh
RUN chmod +x /usr/local/bin/anexos.sh
ENTRYPOINT ["/usr/local/bin/anexos.sh"]
CMD ["loop"]
