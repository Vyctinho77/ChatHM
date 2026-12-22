-- +goose Up
-- O acesso por login (OAuth) e o aviso por webhook saíram (blueprint v2). As tabelas ficam por ora; só se encerra o que ainda estava vivo.
UPDATE api_tokens SET revoked_at = now() WHERE kind = 'oauth' AND revoked_at IS NULL;
UPDATE oauth_grants SET revoked_at = now() WHERE revoked_at IS NULL;
UPDATE ai_settings SET allow_oauth = false;

-- +goose Down
SELECT 1;
