-- Rodar no projeto ChatHM (produção). Cria o usuário SÓ DE LEITURA que o projeto chathm-backup usa para puxar os dados.
-- Troque SENHA_FORTE (openssl rand -hex 24) e use a mesma no setup-backup.sql. Não versione a senha.
CREATE ROLE backup_reader LOGIN PASSWORD 'SENHA_FORTE' NOSUPERUSER NOCREATEDB NOCREATEROLE;
ALTER ROLE backup_reader BYPASSRLS;                       -- as 74 tabelas têm RLS ligado, sem políticas
ALTER ROLE backup_reader SET default_transaction_read_only = on;
GRANT USAGE ON SCHEMA public TO backup_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO backup_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT ON TABLES TO backup_reader;   -- tabelas de migrações futuras
