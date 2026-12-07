-- +goose Up
-- Silêncio da IA numa conversa (botão da equipe): sempre vence qualquer política de presença.
ALTER TABLE conversations
  ADD COLUMN ai_muted_at timestamptz,
  ADD COLUMN ai_muted_by uuid REFERENCES users(id) ON DELETE SET NULL;
-- Política de presença por agente: 'respect' (a IA não escreve com atendente na conversa) ou 'coexist'.
-- Tokens que já existem seguem como eram (coexist); os novos nascem em 'respect'.
ALTER TABLE api_tokens ADD COLUMN presence text NOT NULL DEFAULT 'coexist' CHECK (presence IN ('respect', 'coexist'));

-- +goose Down
ALTER TABLE api_tokens DROP COLUMN presence;
ALTER TABLE conversations DROP COLUMN ai_muted_by, DROP COLUMN ai_muted_at;
