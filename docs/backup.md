# Backup e restauração

Status (09/12/2026): **banco** com backup diário ligado, dentro do próprio Supabase, sem custo. **Anexos**: cópia diária para o Backblaze B2 **ligada na VPS** (primeira cópia completa conferida: 5.209 arquivos, 419 MiB); falta só o `restore-test` (seção "Anexos").

## Como funciona
Um segundo projeto gratuito do Supabase, **`chathm-backup`** (mesma organização, região `sa-east-1`), **puxa** os dados do projeto `ChatHM`:
- No `ChatHM` existe o usuário `backup_reader`: só leitura (`default_transaction_read_only`), `BYPASSRLS` (as 74 tabelas têm RLS), `SELECT` nas tabelas atuais e futuras.
- No `chathm-backup`, `postgres_fdw` enxerga o schema `public` de produção e o `pg_cron` roda **todo dia às 07:30 UTC (03:30 em Manaus)**
  `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ; SELECT backup.run(5);`.
- `backup.run(5)` cria o schema datado `snap_AAAAMMDD_HHMM` com uma cópia de **todas as tabelas** (todas do mesmo instante, pelo REPEATABLE READ), compara
  a contagem de cada tabela com a produção e **falha** se alguma diferir ou se houver menos de 10 tabelas. Mantém os **5 últimos** snapshots (apaga os mais antigos antes de copiar).
- Cada execução fica em `backup.runs` (início, fim, tabelas, linhas, bytes, status, erro).
- Tabelas novas de migrações futuras entram sozinhas (o schema é reimportado a cada execução).

Tamanho hoje: ~45 MB por snapshot (118 mil linhas, 74 tabelas, migração 50); 5 snapshots ≈ 230 MB do limite de 500 MB do plano grátis.

## Conferir que está funcionando (rotina semanal, 30 s)
No SQL Editor do projeto `chathm-backup`:
```sql
select * from backup.verify();                       -- ok = true; idade < 36 h; migração, usuários e mensagens > 0
select id, status, snapshot, finished_at, detail from backup.runs order by id desc limit 7;
select pg_size_pretty(pg_database_size(current_database()));   -- mantenha abaixo de ~400 MB
```
Se `ok = false`, `status = 'falhou'` ou a idade passar de 36 h, o backup parou: leia `detail`. Causas prováveis: senha do `backup_reader` trocada, projeto pausado
(projetos grátis pausam após 1 semana sem atividade — **o cron do `chathm-backup` conta como atividade?** Não confirmado; confira `verify()` depois da primeira semana), ou limite de espaço.

## Ensaio de restauração (feito em 09/12/2026: **OK**)
`backup.restore_test()` (no `chathm-backup`) recria, num schema `restore_test`, a **estrutura real da produção** lida do catálogo (colunas, tipos, defaults, chaves primárias, únicas, CHECK, índices),
carrega nela os dados do snapshot, aplica as **chaves estrangeiras depois da carga** (valida cada linha) e compara contagem e md5 do conteúdo de cada tabela entre o snapshot e o restaurado. Não toca na produção.

Resultado do primeiro ensaio (snapshot `snap_20261209_1329`): **74 tabelas, 118.709 linhas, 0 falhas, 10,5 s**. Além disso, `backup.run()` confere, a cada execução, cada tabela por um **resumo calculado na produção** (contagem e somas por coluna, empurrados pelo `postgres_fdw` para lá no mesmo instante; só uma linha volta pela rede), então um snapshot só entra como `ok` se o resumo for igual ao da origem. (Antes a conferência relia a tabela inteira da produção, o que dobrava o tráfego do backup no Supabase.)

Para repetir (trimestralmente e depois de mudar o esquema do banco): a ferramenta de SQL pode estourar o tempo; rode pelo agendador e leia o log:
```sql
select cron.schedule('restore-test-unico', '* * * * *',
  $$insert into backup.restore_log(etapa, resultado) select etapa, resultado from backup.restore_test(); select cron.unschedule('restore-test-unico');$$);
-- 1–2 minutos depois:
select quando, etapa, resultado from backup.restore_log order by id desc limit 10;   -- procure "RESULTADO: OK"
```

### Restauração de verdade (desastre)
1. Banco novo (projeto Supabase novo ou Postgres): `go run ./cmd/migrate up` (cria tabelas, índices, gatilhos, sequências). Esvazie as tabelas com dados de semente (`TRUNCATE ... CASCADE` nas que as migrações populam: `ai_settings`, `automation_*`, `ai_lanes`, `ai_webhook`, `internal_rooms`, `whatsapp_connections`).
2. Copie cada tabela do snapshot escolhido (`snap_…`) para o `public` novo (por `postgres_fdw` do banco novo para o `chathm-backup`, ou `pg_dump --data-only --schema=snap_X`), com `OVERRIDING SYSTEM VALUE` nas 2 tabelas de identidade.
3. **Acerte as sequências** (5 no total: 3 `bigserial` e 2 de identidade): `select setval(pg_get_serial_sequence('tabela','coluna'), max(coluna)) from tabela`.
4. Suba o app com a **mesma `ENCRYPTION_KEY`** e o novo `DATABASE_URL`. **Só uma instância** pode usar a sessão do WhatsApp: pare a antiga antes.
5. Anexos: veja abaixo.

O que o ensaio **não** cobre: gatilhos (`updated_at`), valores das sequências e a subida do app contra o banco restaurado; o passo 1 (migrações) é coberto pelo CI (sobe/desce/sobe), e os passos 3 e 4 seguem o roteiro acima sem ensaio.

## Anexos (B2, grátis até 10 GB)
**Tamanho em 09/12/2026:** 3.554 arquivos, 375 MB, crescendo ~375 MB/mês (≈ 55 MB/semana): os 10 GB grátis duram **cerca de 2 anos**. Os arquivos já são cifrados pelo app (AES-256-GCM) no volume `attachments` da VPS e vão ao bucket **como estão**;
o bucket também tem cifra do lado do B2 (SSE-B2).

**Como funciona** (`deploy/backup-anexos/`, container `chathm-anexos-backup`, só rclone): todo dia às 03:50 (Manaus) copia o que é novo do volume (montado **somente leitura** em `/data`; os arquivos ficam em `/data/attachments`, como no app) para o bucket privado, depois **confere que todo arquivo local existe no bucket com o mesmo tamanho**.
Recusa rodar se o volume não existir ou estiver vazio. **Nunca apaga no bucket.** Avisa (`HEARTBEAT_URL`, opcional) se falhar ou se o bucket passar de 9 GB.
`anexos.sh restore-test` baixa uma amostra do bucket e compara byte a byte com os arquivos locais.

**Estado (09/12/2026):** projeto `chathm-anexos-backup` rodando na VPS (container `restart: unless-stopped`, imagem construída do commit `4b0923be`). A primeira cópia levou ~25 min
(0,3 a 0,5 MB/s) e a segunda execução confirmou **5.209 arquivos locais = 5.209 no bucket, mesmo tamanho** (440 MB). O app (`chathm`) não foi tocado.

**Lição do B2 grátis (cota Classe B):** a primeira versão do script consultava cada arquivo (HeadObject) e estourou a cota diária de 2.500 transações de leitura; o B2 passou a responder 403 para leituras até a meia-noite UTC
(os envios, Classe A, continuam grátis). O script agora **não faz HEAD nem download** (`--size-only --s3-no-head --s3-no-head-object`): só envia e lista. Só o `restore-test` baixa (`SAMPLE`=20 arquivos por execução).

**Pendente:** o `restore-test` na VPS (`docker compose -p chathm-anexos-backup run --rm anexos restore-test`), que só funciona depois que a cota reinicia (00:00 UTC = 20:00 em Manaus); registre aqui o resultado.

| Data | O quê | Resultado |
|---|---|---|
| 09/12/2026 | Cópia completa + conferência de nome e tamanho (5.209 arquivos) | OK |
| _pendente_ | `restore-test` (amostra baixada e comparada byte a byte) | — |

**Ligar na VPS (Hostinger):**
1. Gere uma chave de aplicação **nova**, restrita ao bucket (a que apareceu no chat deve ser apagada; veja abaixo).
2. Construa a imagem: projeto com `deploy/hostinger-backup-anexos-build.yml` (troque o commit); espere `BUILD_OK`; apague o projeto.
3. Crie o projeto `chathm-anexos-backup` com `deploy/docker-compose.hostinger-backup-anexos.yml` e, no campo de ambiente: `BACKUP_ENDPOINT` (`https://s3.us-east-005.backblazeb2.com`), `BACKUP_BUCKET` (`Chathm`),
   `BACKUP_ACCESS_KEY` (keyID), `BACKUP_SECRET_KEY` (applicationKey). Confira o nome do volume (`docker volume ls`; normalmente `chathm_attachments`).
4. Para validar antes de deixar agendado, suba temporariamente com `command: ["once"]` e `restart: "no"` e leia os logs (foi o que se fez); depois recrie o projeto com o compose do repositório.

**Restaurar os anexos:** `rclone copy DEST:<bucket>/anexos <volume>/attachments` (com o endpoint e a chave acima). As chaves dos arquivos (UUID) não mudam; o app precisa da mesma `ENCRYPTION_KEY` para abri-los.

**Atenção:** a primeira cópia sobe ~375 MB (alguns minutos); o `once` do passo 4 faz isso. Quando o bucket passar de **9 GB** o aviso dispara: decidir entre pagar centavos por mês ou uma política de retenção.

## Limites
- **Anexos:** veja a seção "Anexos" (cópia para o B2; o Supabase Storage grátis, 1 GB, encheria em ~2 meses).
- **Mesma conta.** Os dois projetos estão na mesma organização Supabase: protege de erro lógico, de exclusão de dados e de falha de um projeto; **não** protege de perder a conta.
  Para isso, de tempos em tempos baixe um dump (`pg_dump` do `chathm-backup`) e guarde fora.
- **Sem cifra extra.** O `chathm-backup` guarda os dados do escritório como a produção guarda (a sessão do WhatsApp e os autenticadores continuam cifrados pelo app). Trate o acesso a ele como o da produção (LGPD).
- **RPO de até 24 h.** Para menos, rode `select backup.run(5)` antes de uma mudança grande (num `BEGIN ISOLATION LEVEL REPEATABLE READ; … COMMIT;`).
- **Chave do B2 exposta.** A chave de aplicação criada em 09/12/2026 (`keyName: Claude`) foi colada no chat, usada nos testes e **está hoje no campo de ambiente do projeto `chathm-anexos-backup`**. Troque: crie outra chave restrita ao bucket, atualize `BACKUP_ACCESS_KEY` e `BACKUP_SECRET_KEY` no projeto (Hostinger → Docker → chathm-anexos-backup → ambiente → recriar) e depois apague a antiga no painel do Backblaze.
- **Credencial.** A senha do `backup_reader` foi gerada nesta sessão e usada em chamadas de ferramenta; para trocá-la: `ALTER ROLE backup_reader PASSWORD '…'` no `ChatHM` e `ALTER USER MAPPING FOR postgres SERVER prod OPTIONS (SET password '…')` no `chathm-backup`.

## Histórico
Antes foi feito um backup por container na VPS (dump cifrado com age para um S3, com `restore-test.sh`), testado localmente e **removido** em 09/12/2026 (commits `8593d8c` a `5df0c4d`):
todo destino externo testado cobra (R2 exige cartão; Bunny, mínimo de US$ 1/mês).

Arquivos de apoio: `deploy/supabase-backup/` (SQL de preparação dos dois projetos e as funções do backup; sem senhas).
