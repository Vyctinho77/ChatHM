-- +goose Up
-- Trilha de auditoria encadeada: cada linha guarda o hash da anterior (prev_hash) e o próprio (hash). Alterar ou apagar uma linha
-- antiga quebra a cadeia dali em diante e a verificação aponta onde. Quem sela é um processo do app, em ordem de id, para não prender
-- a gravação da auditoria (as linhas são seladas cerca de 2 minutos depois de gravadas). Linhas anteriores a esta migração ficam sem selo.
ALTER TABLE audit_logs ADD COLUMN prev_hash bytea, ADD COLUMN hash bytea;
CREATE INDEX audit_logs_unsealed_idx ON audit_logs (id) WHERE hash IS NULL;

-- +goose Down
DROP INDEX IF EXISTS audit_logs_unsealed_idx;
ALTER TABLE audit_logs DROP COLUMN IF EXISTS hash, DROP COLUMN IF EXISTS prev_hash;
