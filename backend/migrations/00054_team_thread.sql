-- +goose Up
-- Conversa da equipe dentro de cada atendimento: mensagens só entre atendentes, ligadas a uma conversa de cliente.
-- Nada daqui passa pelo WhatsApp, pelo MCP nem pela IA, e quem enxerga é quem já enxerga a conversa.
CREATE TABLE conversation_team_messages (
    id              uuid PRIMARY KEY,
    seq             bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    author_id       uuid NOT NULL REFERENCES users (id),
    body            text NOT NULL DEFAULT '' CHECK (char_length(body) <= 16000),
    quoted_id       uuid REFERENCES conversation_team_messages (id) ON DELETE SET NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    edited_at       timestamptz,
    deleted_at      timestamptz,
    deleted_by      uuid REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX conversation_team_messages_conv_seq_idx ON conversation_team_messages (conversation_id, seq DESC);

CREATE TABLE conversation_team_mentions (
    message_id uuid NOT NULL REFERENCES conversation_team_messages (id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    PRIMARY KEY (message_id, user_id)
);
CREATE INDEX conversation_team_mentions_user_idx ON conversation_team_mentions (user_id);

-- Até onde cada pessoa leu a conversa da equipe de cada atendimento (base do selo de não lidas).
CREATE TABLE conversation_team_reads (
    conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    last_read_seq   bigint NOT NULL DEFAULT 0,
    updated_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (conversation_id, user_id)
);

-- +goose StatementBegin
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['conversation_team_messages', 'conversation_team_mentions', 'conversation_team_reads'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC', t);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON TABLE %I FROM anon', t);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('REVOKE ALL ON TABLE %I FROM authenticated', t);
        END IF;
    END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP TABLE conversation_team_reads;
DROP TABLE conversation_team_mentions;
DROP TABLE conversation_team_messages;
