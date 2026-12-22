package internalchat

import (
	"context"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/vyctinho77/chathm/backend/internal/platform/sealedtext"
	"github.com/vyctinho77/chathm/backend/internal/platform/secretbox"
)

// O texto do chat interno é guardado cifrado, como o das conversas (veja conversations/bodycrypt.go).
var aadBody = []byte("internal_messages.body")

func (s *Service) sealBody(v string) (string, error) {
	if s.box == nil {
		return v, nil
	}
	return s.box.SealText(v, aadBody)
}

func (s *Service) openBody(v string) string {
	if s.box == nil || !secretbox.IsSealedText(v) {
		return v
	}
	pt, err := s.box.OpenText(v, aadBody)
	if err != nil {
		slog.Error("não foi possível decifrar uma mensagem do chat interno (chave errada ou dado alterado)", "err", err)
		return v
	}
	return pt
}

// BackfillBodies cifra o texto antigo do chat interno, depois da mesma espera da subida usada nas conversas. BODY_BACKFILL=off desliga.
func (s *Service) BackfillBodies(ctx context.Context) {
	if s.box == nil || strings.EqualFold(os.Getenv("BODY_BACKFILL"), "off") {
		return
	}
	select {
	case <-ctx.Done():
		return
	case <-time.After(6*time.Minute + 30*time.Second):
	}
	if n, err := sealedtext.Backfill(ctx, s.db, s.box, "internal_messages", "body", aadBody, 300, 250*time.Millisecond); err != nil && ctx.Err() == nil {
		slog.Error("cifrando o texto antigo do chat interno", "err", err)
	} else if n > 0 {
		slog.Info("texto antigo do chat interno cifrado", "mensagens", n)
	}
}

// BackfillBodiesOnce cifra tudo agora (testes e manutenção).
func (s *Service) BackfillBodiesOnce(ctx context.Context) (int, error) {
	if s.box == nil {
		return 0, nil
	}
	return sealedtext.Backfill(ctx, s.db, s.box, "internal_messages", "body", aadBody, 300, 0)
}
