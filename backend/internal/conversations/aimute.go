package conversations

import (
	"context"
	"errors"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/vyctinho77/chathm/backend/internal/audit"
	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
)

// SetAIMuted silencia (ou libera) a IA numa conversa. Vale para todos os agentes e vence qualquer política de presença.
func (s *Service) SetAIMuted(ctx context.Context, v Viewer, id string, muted bool) error {
	if !httpx.ValidUUID(id) {
		return ErrNotFound
	}
	var ok bool
	err := s.db.QueryRow(ctx, `SELECT true FROM conversations c LEFT JOIN segments s ON s.id = c.segment_id WHERE c.id = $3 AND `+forViewer, v.ID, v.Admin, id).Scan(&ok)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if muted {
		_, err = s.db.Exec(ctx, `UPDATE conversations SET ai_muted_at = coalesce(ai_muted_at, now()), ai_muted_by = coalesce(ai_muted_by, $2) WHERE id = $1`, id, v.ID)
	} else {
		_, err = s.db.Exec(ctx, `UPDATE conversations SET ai_muted_at = NULL, ai_muted_by = NULL WHERE id = $1`, id)
	}
	if err != nil {
		return err
	}
	action := "conversation.ai_unmute"
	if muted {
		action = "conversation.ai_mute"
	}
	return audit.Record(ctx, s.db, audit.Entry{ActorID: v.ID, Action: action, TargetType: "conversation", TargetID: id})
}

// auditDocument registra que a pessoa abriu ou baixou um documento. Só o id do anexo e o tipo: nunca o nome nem o conteúdo.
func (s *Service) auditDocument(ctx context.Context, v Viewer, attachmentID, mimeType string) {
	if err := audit.Record(ctx, s.db, audit.Entry{ActorID: v.ID, Action: audit.AttachmentDownload, TargetType: "attachment", TargetID: attachmentID, Metadata: map[string]any{"mime": mimeType}}); err != nil {
		slog.ErrorContext(ctx, "gravando auditoria de documento", "err", err)
	}
}
