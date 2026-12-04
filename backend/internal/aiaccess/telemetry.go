package aiaccess

import (
	"context"
	"errors"
	"time"

	"github.com/vyctinho77/chathm/backend/internal/agenda"
	"github.com/vyctinho77/chathm/backend/internal/conversations"
	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
)

// Telemetria das chamadas do agente (blueprint v2, fase 0): o que a auditoria guarda, sem conteúdo de mensagem.
//   - agente, provedor e raia em toda chamada (quem fez, não só o prefixo do token);
//   - motivo do erro em uma palavra (nunca o texto do erro, que poderia carregar dado do cliente);
//   - as esperas sem resposta do polling (GET /mcp/replies) viram UMA linha por janela, em vez de uma por chamada (eram 92% do log).

// idleFlushEvery: de quanto em quanto tempo as esperas sem resposta de um token viram uma linha na auditoria.
const idleFlushEvery = 10 * time.Minute

type idleAgg struct {
	count int
	since time.Time
}

// idleTick conta uma espera sem resposta e diz se é hora de gravar o resumo (e quantas houve, desde quando).
func (s *Service) idleTick(tokenID string, now time.Time) (flush bool, n int, since time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.idle == nil {
		s.idle = map[string]*idleAgg{}
	}
	a := s.idle[tokenID]
	if a == nil {
		a = &idleAgg{since: now}
		s.idle[tokenID] = a
	}
	a.count++
	if now.Sub(a.since) < idleFlushEvery {
		return false, 0, time.Time{}
	}
	n, since = a.count, a.since
	delete(s.idle, tokenID)
	return true, n, since
}

// RecordIdlePoll registra uma espera sem resposta: só grava o resumo da janela (http_replies_idle).
func (s *Service) RecordIdlePoll(ctx context.Context, p Principal) {
	now := time.Now()
	if flush, n, since := s.idleTick(p.TokenID, now); flush {
		s.Record(ctx, p, "http_replies_idle", map[string]any{"polls": n, "seconds": int(now.Sub(since).Seconds())}, true)
	}
}

// RecordErr grava uma chamada que falhou, com o motivo em uma palavra.
func (s *Service) RecordErr(ctx context.Context, p Principal, tool string, meta map[string]any, err error) {
	if err == nil {
		s.Record(ctx, p, tool, meta, true)
		return
	}
	if meta == nil {
		meta = map[string]any{}
	}
	meta["error"] = errCode(err)
	s.Record(ctx, p, tool, meta, false)
}

// errCode: a classe do erro (não o texto). Só para medir; quem precisa do motivo completo lê o log do servidor.
func errCode(err error) string {
	var fe httpx.FieldErrors
	var taken *conversations.TakenError
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, context.Canceled):
		return "canceled"
	case errors.As(err, &fe):
		return "invalid"
	case errors.As(err, &taken):
		return "taken"
	case errors.Is(err, conversations.ErrNotFound), errors.Is(err, agenda.ErrNotFound):
		return "not_found"
	case errors.Is(err, conversations.ErrForbidden):
		return "forbidden"
	case errors.Is(err, conversations.ErrClosed):
		return "closed"
	}
	return "internal"
}
