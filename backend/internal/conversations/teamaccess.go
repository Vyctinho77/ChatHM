package conversations

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
	"github.com/vyctinho77/chathm/backend/internal/realtime"
)

// CanView confere se a pessoa enxerga a conversa (a mesma regra da lista), sem montar a conversa inteira.
// Devolve ErrNotFound quando não enxerga, sem revelar se ela existe.
func (s *Service) CanView(ctx context.Context, v Viewer, id string) error {
	if !httpx.ValidUUID(id) {
		return ErrNotFound
	}
	var ok bool
	err := s.db.QueryRow(ctx, `
		SELECT true FROM conversations c LEFT JOIN segments s ON s.id = c.segment_id
		 WHERE c.id = $3::uuid AND `+forViewer, v.ID, v.Admin, id).Scan(&ok)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

// VisibleUserIDs devolve quem enxerga a conversa agora (para avisos em tempo real e menções).
func (s *Service) VisibleUserIDs(ctx context.Context, convID string) (map[string]struct{}, error) {
	set, err := s.visibleUsers(ctx, s.db, convID)
	return set, err
}

// VisibleFilter é o filtro de tempo real de quem enxerga a conversa agora.
func (s *Service) VisibleFilter(ctx context.Context, convID string) (realtime.Filter, error) {
	set, err := s.visibleUsers(ctx, s.db, convID)
	if err != nil {
		return nil, err
	}
	return set.filter(), nil
}

// VisibleSQL expõe a regra de visibilidade (aliases c e s) para consultas de outros módulos.
func VisibleSQL(user, admin string) string { return visibleExpr(user, admin) }
