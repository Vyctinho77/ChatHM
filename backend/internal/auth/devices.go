package auth

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"github.com/vyctinho77/chathm/backend/internal/audit"
	"github.com/vyctinho77/chathm/backend/internal/platform/database"
	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
)

// DeviceView é uma sessão aberta da própria pessoa (um navegador/aparelho), para a tela "Meus aparelhos".
type DeviceView struct {
	ID         string    `json:"id"`
	CreatedAt  time.Time `json:"createdAt"`
	LastSeenAt time.Time `json:"lastSeenAt"`
	IP         string    `json:"ip"`
	UserAgent  string    `json:"userAgent"`
	Current    bool      `json:"current"`
}

// Devices lista as sessões ativas da pessoa (não revogadas, não vencidas, dentro da inatividade permitida), da mais recente para a mais antiga.
func (s *Service) Devices(ctx context.Context, sess *Session) ([]DeviceView, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id::text, created_at, last_seen_at, coalesce(host(ip), ''), user_agent
		  FROM sessions
		 WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
		   AND last_seen_at > now() - make_interval(secs => $2)
		 ORDER BY last_seen_at DESC`, sess.UserID, s.cfg.IdleTimeout.Seconds())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []DeviceView{}
	for rows.Next() {
		var d DeviceView
		if err := rows.Scan(&d.ID, &d.CreatedAt, &d.LastSeenAt, &d.IP, &d.UserAgent); err != nil {
			return nil, err
		}
		d.Current = d.ID == sess.ID
		out = append(out, d)
	}
	return out, rows.Err()
}

var ErrDeviceNotFound = errors.New("auth: aparelho não encontrado")

// RevokeDevice encerra uma sessão da própria pessoa (nunca a de outra: id alheio responde como inexistente).
func (s *Service) RevokeDevice(ctx context.Context, sess *Session, id string, c Client) error {
	if !httpx.ValidUUID(id) {
		return ErrDeviceNotFound
	}
	return database.InTx(ctx, s.db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`, id, sess.UserID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrDeviceNotFound
		}
		return audit.Record(ctx, tx, audit.Entry{ActorID: sess.UserID, Action: audit.SessionRevoke, TargetType: "session", TargetID: id, IP: c.IP})
	})
}

// RevokeOtherDevices encerra todas as sessões da pessoa, menos a atual, e devolve quantas encerrou.
func (s *Service) RevokeOtherDevices(ctx context.Context, sess *Session, c Client) (int, error) {
	n := 0
	err := database.InTx(ctx, s.db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND id <> $2`, sess.UserID, sess.ID)
		if err != nil {
			return err
		}
		n = int(tag.RowsAffected())
		return audit.Record(ctx, tx, audit.Entry{ActorID: sess.UserID, Action: audit.SessionRevokeOthers, TargetType: "user", TargetID: sess.UserID, IP: c.IP, Metadata: map[string]any{"count": n}})
	})
	return n, err
}

func (s *Service) deviceRoutes(r chi.Router) {
	r.Get("/auth/devices", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Devices(r.Context(), MustFromContext(r.Context()))
		if err != nil {
			httpx.Internal(w, r, err)
			return
		}
		httpx.JSON(w, http.StatusOK, map[string]any{"devices": list})
	})
	r.Delete("/auth/devices/{id}", func(w http.ResponseWriter, r *http.Request) {
		sess := MustFromContext(r.Context())
		switch err := s.RevokeDevice(r.Context(), sess, chi.URLParam(r, "id"), ClientFrom(r)); {
		case errors.Is(err, ErrDeviceNotFound):
			httpx.Error(w, http.StatusNotFound, "not_found", "Aparelho não encontrado.")
		case err != nil:
			httpx.Internal(w, r, err)
		default:
			if chi.URLParam(r, "id") == sess.ID {
				s.clearCookie(w) // encerrou o próprio aparelho
			}
			httpx.NoContent(w)
		}
	})
	r.Post("/auth/devices/revoke-others", func(w http.ResponseWriter, r *http.Request) {
		n, err := s.RevokeOtherDevices(r.Context(), MustFromContext(r.Context()), ClientFrom(r))
		if err != nil {
			httpx.Internal(w, r, err)
			return
		}
		httpx.JSON(w, http.StatusOK, map[string]int{"revoked": n})
	})
}
