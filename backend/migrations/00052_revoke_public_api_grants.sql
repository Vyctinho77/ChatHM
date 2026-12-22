-- +goose Up
-- Defesa em profundidade no Supabase: o app fala com o banco por conexão própria, nunca pela API REST (PostgREST), que usa os papéis
-- anon e authenticated. Hoje só o RLS (ligado, sem política) impede essa API de ler as tabelas; aqui tiramos também as permissões,
-- para que um erro futuro de RLS ou de política não exponha nada. Em PostgreSQL puro (CI, desenvolvimento) os papéis não existem e nada muda.
-- +goose StatementBegin
DO $$
DECLARE
    r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM %I', r);
            EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
            EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
            -- Objetos criados daqui em diante, por quem roda as migrações, já nascem sem acesso.
            EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM %I', r);
            EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
            EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
        END IF;
    END LOOP;
END
$$;
-- +goose StatementEnd

-- +goose Down
-- Sem volta de propósito: devolver as permissões reabriria a API pública às tabelas.
SELECT 1;
