-- +goose Up
-- Fase 5 do blueprint v2: saem a aprovação humana dos envios da IA, o modo sombra das raias e a biblioteca de PDFs.
-- Nada que dependia de aprovação passa a sair sozinho: o que esperava é cancelado e os assuntos que exigiam aprovação são desligados.
UPDATE automation_sends SET status = 'cancelled', status_detail = 'A aprovação humana foi removida do ChatHM.', updated_at = now()
 WHERE status = 'pending_approval';
UPDATE automation_sends SET status = 'cancelled', status_detail = 'A biblioteca de PDFs foi removida.', updated_at = now()
 WHERE status IN ('approved', 'sending') AND document_id IS NOT NULL;
UPDATE automation_categories SET enabled = false WHERE enabled AND level < 3;
UPDATE automation_categories SET level = 3;
-- Raias em sombra nunca enviaram: ficam desligadas até alguém ligar de propósito (agora valem de verdade).
UPDATE ai_lanes SET enabled = false WHERE mode = 'shadow';
UPDATE ai_lanes SET mode = 'live';

-- +goose Down
SELECT 1;
