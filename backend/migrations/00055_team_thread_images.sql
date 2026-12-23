-- +goose Up
-- Imagens na conversa da equipe de cada atendimento. O arquivo fica no mesmo armazenamento privado e cifrado dos demais anexos.
CREATE TABLE conversation_team_attachments (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id  uuid NOT NULL UNIQUE REFERENCES conversation_team_messages (id) ON DELETE CASCADE,
    storage_key text NOT NULL UNIQUE,
    mime_type   text NOT NULL,
    size_bytes  bigint NOT NULL CHECK (size_bytes >= 0),
    width       integer NOT NULL DEFAULT 0,
    height      integer NOT NULL DEFAULT 0,
    sha256      text NOT NULL,
    file_name   text NOT NULL DEFAULT '',
    scan_status text NOT NULL CHECK (scan_status IN ('clean', 'skipped')),
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Só o backend acessa.
-- +goose StatementBegin
DO $$
BEGIN
    ALTER TABLE conversation_team_attachments ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE conversation_team_attachments FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE conversation_team_attachments FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE conversation_team_attachments FROM authenticated;
    END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP TABLE conversation_team_attachments;
