# Backup e restauração

Status: **banco com backup diário ligado** (09/12/2026), dentro do próprio Supabase, sem custo. **Anexos ainda sem cópia** (veja "Limites").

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

Resultado do primeiro ensaio (snapshot `snap_20261209_1329`): **74 tabelas, 118.709 linhas, 0 falhas, 10,5 s**. Além disso, `backup.run()` agora confere, a cada execução, o **md5 do conteúdo de cada tabela contra a produção**
(mesmo instante), então um snapshot só entra como `ok` se for idêntico à origem.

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

## Limites
- **Anexos não têm cópia.** Ficam no volume `attachments` da VPS. Para cobri-los de graça, o caminho é mover o armazenamento para o Supabase Storage (1 GB grátis, S3 compatível, `STORAGE_DRIVER=s3`),
  o que muda a configuração de produção — decisão separada. Os anexos já são cifrados pelo app; sem `ENCRYPTION_KEY` não abrem.
- **Mesma conta.** Os dois projetos estão na mesma organização Supabase: protege de erro lógico, de exclusão de dados e de falha de um projeto; **não** protege de perder a conta.
  Para isso, de tempos em tempos baixe um dump (`pg_dump` do `chathm-backup`) e guarde fora.
- **Sem cifra extra.** O `chathm-backup` guarda os dados do escritório como a produção guarda (a sessão do WhatsApp e os autenticadores continuam cifrados pelo app). Trate o acesso a ele como o da produção (LGPD).
- **RPO de até 24 h.** Para menos, rode `select backup.run(5)` antes de uma mudança grande (num `BEGIN ISOLATION LEVEL REPEATABLE READ; … COMMIT;`).
- **Credencial.** A senha do `backup_reader` foi gerada nesta sessão e usada em chamadas de ferramenta; para trocá-la: `ALTER ROLE backup_reader PASSWORD '…'` no `ChatHM` e `ALTER USER MAPPING FOR postgres SERVER prod OPTIONS (SET password '…')` no `chathm-backup`.

## Histórico
Antes foi feito um backup por container na VPS (dump cifrado com age para um S3, com `restore-test.sh`), testado localmente e **removido** em 09/12/2026 (commits `8593d8c` a `5df0c4d`):
todo destino externo testado cobra (R2 exige cartão; Bunny, mínimo de US$ 1/mês).

Arquivos de apoio: `deploy/supabase-backup/` (SQL de preparação dos dois projetos e as funções do backup; sem senhas).
