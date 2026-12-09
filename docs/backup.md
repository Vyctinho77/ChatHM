# Backup e restauração

Status: **implementado e testado com banco e destino locais; ainda não ligado na produção** (destino: Bunny Storage; faltam as chaves de escrita e a chave age — seção 2).
O teste de restauração na produção real é o que fecha o item "backup" da [maturidade](maturidade.md).

## O que é protegido

| Dado | Onde está | Como é copiado |
|---|---|---|
| Banco (conversas, equipe, sessão do WhatsApp cifrada, tokens…) | Supabase | `pg_dump` (schema `public`, formato custom) **cifrado com age** antes de sair do container; diário |
| Anexos | Volume Docker `attachments` na VPS | cópia **incremental** com rclone; já estão cifrados pelo app (AES-256-GCM). **Nunca apaga no destino** |
| `ENCRYPTION_KEY` | Fora do sistema (gerenciador de senhas) | **Não entra no backup.** Sem ela, a sessão do WhatsApp e os autenticadores restaurados não abrem |

Não é copiado: o cache do Caddy (certificados se refazem sozinhos) nem a imagem do app.

## Como funciona

Container próprio (`deploy/backup/`, projeto `chathm-backup`), separado do app: reiniciar um não afeta o outro.
`backup.sh loop` roda uma vez por dia (`BACKUP_HOUR`, padrão 03:30, fuso de Manaus). Cada execução:
1. `pg_dump` → `age` (texto claro nunca vai ao disco) → recusa dump suspeitamente pequeno;
2. envia o dump, a soma SHA-256 e a lista de extensões do banco (`citext`, `pgcrypto`, `unaccent` e seu schema);
3. **relê o dump no destino e confere a soma** (não confia só no envio);
4. copia anexos novos;
5. retenção: apaga dumps com mais de `RETENTION_DAYS` (30), **sempre mantendo ao menos 7**;
6. grava `last-success.txt` e avisa o monitor (`HEARTBEAT_URL`, ex.: healthchecks.io; chama `/fail` se falhar).

Destino: S3 compatível (hoje o Bunny Storage). Use um bucket **privado**, em conta diferente da VPS e do Supabase.

## 1. Gerar as chaves de cifra (uma vez, na sua máquina)

```bash
age-keygen -o chathm-backup-key.txt
```
O arquivo tem a chave **privada** (guarde no gerenciador de senhas, junto com a `ENCRYPTION_KEY`; **nunca** na VPS) e imprime a **pública** (`age1…`),
que vai em `AGE_RECIPIENT`. Quem invade a VPS ou o bucket só enxerga dados cifrados. Perdeu a chave privada = backups inúteis.

## 2. Ligar na VPS (Hostinger)

1. **Destino S3** (qualquer um serve; o escolhido é o **Bunny Storage**, zona `hmbackup`, São Paulo, com *Compatibilidade com S3* ligada — recurso em pré-visualização pública):
   pegue na zona o endpoint S3, a chave de acesso e a chave secreta (use a de **escrita**, não a "somente leitura"). `BACKUP_BUCKET` = nome da zona.
   Custo: o Bunny cobra mínimo de US$ 1/mês. Opção grátis: Backblaze B2 (10 GB, confira as condições atuais); o R2 da Cloudflare exige ativar e cadastrar cartão.
2. Construa a imagem: projeto com `deploy/hostinger-backup-build.yml` (troque o commit); espere `BUILD_OK`; apague o projeto.
3. Crie o projeto `chathm-backup` com `deploy/docker-compose.hostinger-backup.yml` e, no campo de ambiente:
   `DATABASE_URL` (o mesmo do app), `AGE_RECIPIENT`, `BACKUP_ENDPOINT`, `BACKUP_BUCKET`, `BACKUP_ACCESS_KEY`, `BACKUP_SECRET_KEY`
   e, se quiser alerta, `HEARTBEAT_URL`. Confira o nome do volume dos anexos (`docker volume ls`; normalmente `chathm_attachments`).
4. Rode um backup na hora para validar: `docker compose -p chathm-backup run --rm backup once` e depois olhe `last-success.txt` no bucket.
5. Faça o primeiro **teste de restauração** (próxima seção) e registre a data abaixo.

`pg_dump` precisa ser da versão do servidor ou mais nova: a imagem usa o cliente 17. Se o Supabase subir de versão, atualize o `Dockerfile`.

## 3. Teste de restauração (obrigatório — backup que nunca foi restaurado não conta)

Em qualquer máquina com Docker/`psql`/`rclone`/`age` e a chave **privada**, contra um **banco descartável** (um projeto Supabase de teste ou um Postgres local;
o script **recusa** rodar se a URL for a de produção):

```bash
export AGE_IDENTITY_FILE=chathm-backup-key.txt
export RESTORE_DATABASE_URL='postgres://…/descartavel'
export BACKUP_REMOTE_TYPE=s3 BACKUP_PROVIDER=Other BACKUP_ENDPOINT=… BACKUP_BUCKET=… BACKUP_ACCESS_KEY=… BACKUP_SECRET_KEY=…
sh deploy/backup/restore-test.sh
```
Ele baixa o dump mais recente, confere a soma, decifra, restaura, confere que há tabelas, migração aplicada e usuários, e confere uma amostra de anexos no destino.
Termina com `OK: restauração verificada` (código 0) ou `FALHA` (código ≠ 0). **Repita a cada trimestre e depois de mudar o destino ou a chave.**

### Restauração de verdade (desastre)
1. Banco novo (Supabase) → rode `restore-test.sh` apontando para ele, ou `pg_restore` manual dos passos do script (recriar as extensões listadas no `.ext` e restaurar sem o item `SCHEMA public`).
2. Anexos: `rclone copy DEST:<bucket>/chathm/attachments <volume>/attachments`.
3. Suba o app com a **mesma `ENCRYPTION_KEY`** e o `DATABASE_URL` novo. **Só uma instância** pode usar a sessão do WhatsApp: pare a antiga antes.

## Registro de testes de restauração

| Data | Onde | Resultado |
|---|---|---|
| 09/12/2026 | Postgres 16 local + destino em pasta (migração 50) | OK — verifica o roteiro, **não** a produção |
| _pendente_ | Produção real (Supabase + destino S3) | — |

## Limites conhecidos
- Perda máxima (RPO): até ~24 h do banco; anexos entram no ciclo seguinte. Para menos, rode mais vezes (`backup.sh once` agendado) ou use PITR do Supabase (plano pago, não verificado aqui).
- O S3 do Bunny é pré-visualização pública: o primeiro `backup.sh once` real é o teste de compatibilidade (se o rclone reclamar de endereçamento, tente `RCLONE_CONFIG_DEST_FORCE_PATH_STYLE=true`).
- Não testado aqui: build da imagem Docker (sem daemon no ambiente de desenvolvimento) e o rclone contra um S3 real; os scripts foram exercitados com o backend `local` do rclone.
- Um dump por dia deixa o banco inteiro na memória do destino por 30 dias: confira a política de retenção/LGPD antes de ampliar o prazo.
