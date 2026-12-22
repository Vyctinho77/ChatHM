package conversations

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/vyctinho77/chathm/backend/internal/audit"
	"github.com/vyctinho77/chathm/backend/internal/platform/database"
	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
)

// reopenWindow é o prazo do "Desfazer": depois dele, um novo atendimento começa pela mensagem do cliente ou por Clientes.
const reopenWindow = 2 * time.Minute

// Reopen desfaz um encerramento recente: mesma conversa, mesmo responsável e mesma atribuição. Quem pode: quem
// poderia encerrar para todos. Idempotente se a conversa já estiver aberta. Os adiamentos, apagados ao encerrar, não voltam.
func (s *Service) Reopen(ctx context.Context, v Viewer, convID string) error {
	if !httpx.ValidUUID(convID) {
		return ErrNotFound
	}
	err := database.InTx(ctx, s.db, func(tx pgx.Tx) error {
		var status string
		var assignee *string
		var recent bool
		err := tx.QueryRow(ctx, `
			SELECT c.status, c.assignee_id, coalesce(c.closed_at > now() - $4::interval, false)
			  FROM conversations c LEFT JOIN segments s ON s.id = c.segment_id
			 WHERE c.id = $3 AND `+forViewer+` FOR UPDATE OF c`, v.ID, v.Admin, convID, reopenWindow).Scan(&status, &assignee, &recent)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if !v.CanSupervise() && (assignee == nil || *assignee != v.ID) {
			return ErrForbidden
		}
		if status != "closed" {
			return nil
		}
		if !recent {
			return ErrReopenExpired
		}
		// Encerrar grava o mesmo now() nas duas tabelas: só a atribuição encerrada junto com a conversa volta.
		if _, err := tx.Exec(ctx, `UPDATE conversation_assignments a SET ended_at = NULL, ended_reason = NULL
			  FROM conversations c
			 WHERE c.id = $1 AND a.conversation_id = c.id AND a.ended_reason = 'closed' AND a.ended_at = c.closed_at`, convID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE conversations
			   SET status = CASE WHEN assignee_id IS NULL THEN 'new' ELSE 'in_progress' END, closed_at = NULL
			 WHERE id = $1`, convID); err != nil {
			var pg *pgconn.PgError
			if errors.As(err, &pg) && pg.ConstraintName == "conversations_one_open_per_contact" {
				return ErrReopenNewer // o cliente escreveu nesse meio-tempo
			}
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{ActorID: v.ID, Action: audit.ConversationReopen, TargetType: "conversation", TargetID: convID})
	})
	if err != nil {
		return err
	}
	s.publishState(ctx, convID, nil)
	return nil
}
