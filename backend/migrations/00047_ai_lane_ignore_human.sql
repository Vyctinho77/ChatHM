-- +goose Up
-- Raia da IA: o administrador pode deixar a IA escrever mesmo quando uma pessoa já é a responsável pela conversa (ou respondeu há pouco).
-- Desligado por padrão: nada muda para as raias que já existem. Passagem pendente para humano, conversa encerrada e adiada continuam valendo.
ALTER TABLE ai_lanes ADD COLUMN ignore_human boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE ai_lanes DROP COLUMN ignore_human;
