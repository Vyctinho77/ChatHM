-- Rodar no projeto chathm-backup (segundo projeto grátis do Supabase). Troque REF_PRODUCAO e SENHA_FORTE.
CREATE EXTENSION IF NOT EXISTS citext SCHEMA public;          -- mesmo tipo usado pelo app (e-mails)
CREATE EXTENSION IF NOT EXISTS postgres_fdw SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE SERVER prod FOREIGN DATA WRAPPER postgres_fdw
  OPTIONS (host 'db.REF_PRODUCAO.supabase.co', port '5432', dbname 'postgres', sslmode 'require', connect_timeout '15', fetch_size '20000');
CREATE USER MAPPING FOR postgres SERVER prod OPTIONS (user 'backup_reader', password 'SENHA_FORTE');
CREATE SCHEMA IF NOT EXISTS fdw_prod;
IMPORT FOREIGN SCHEMA public FROM SERVER prod INTO fdw_prod;
-- Depois: as funções backup.run() e backup.verify() (veja a migração "backup_funcoes" do projeto chathm-backup) e o agendamento:
-- select cron.schedule('chathm-backup-diario', '30 7 * * *', $$SET TRANSACTION ISOLATION LEVEL REPEATABLE READ; SELECT backup.run(5);$$);
