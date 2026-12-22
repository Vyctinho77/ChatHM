package conversations

import (
	"context"
	"log/slog"
	"math"
	"sync"
	"time"
)

// Reparo automático da mídia, como o WhatsApp faz no celular: uma mensagem recente que ficou SEM arquivo e sem referência para
// baixar de novo (a falha aconteceu antes de a referência ser guardada) é pedida ao WhatsApp outra vez. O pedido é um histórico
// curto (só os dias que faltam); quando ele chega, cada mensagem já existente ganha a referência (registerDupRef), o importador baixa
// o arquivo e, se o servidor do WhatsApp já o apagou, pede ao celular que o reenvie. Substitui o clique em "Buscar histórico".

const (
	repairCheckEvery = 10 * time.Minute   // de quanto em quanto tempo procura mídia sem arquivo
	repairMinGap     = 6 * time.Hour      // intervalo mínimo entre dois pedidos automáticos
	repairMaxAge     = 7 * 24 * time.Hour // mídia mais antiga que isto não é pedida sozinha
	repairSettle     = 10 * time.Minute   // espera a tentativa normal terminar antes de considerar a mídia perdida
	repairMaxTries   = 2                  // pedidos por mensagem; depois disso desiste
)

type repairState struct {
	mu          sync.Mutex
	lastCheck   time.Time
	lastRequest time.Time
	request     func(ctx context.Context, days int) error // nil = usa o WhatsApp conectado
}

// SetHistoryRequester troca quem pede o histórico ao WhatsApp (testes).
func (s *Service) SetHistoryRequester(f func(ctx context.Context, days int) error) {
	s.repair.mu.Lock()
	s.repair.request = f
	s.repair.mu.Unlock()
}

func (s *Service) historyRequester() func(ctx context.Context, days int) error {
	if s.repair.request != nil {
		return s.repair.request
	}
	r, ok := s.sender.(interface {
		RequestHistory(context.Context, int) error
	})
	if !ok {
		return nil
	}
	return r.RequestHistory
}

// RepairMediaOnce procura mídia recente sem arquivo e, se houver, pede ao WhatsApp os dias que faltam. Devolve quantos dias pediu
// (0 = nada a pedir, cedo demais, ou WhatsApp fora do ar). force ignora os intervalos (testes e rodada manual).
func (s *Service) RepairMediaOnce(ctx context.Context, force bool) int {
	s.repair.mu.Lock()
	defer s.repair.mu.Unlock()
	now := time.Now()
	if !force && (now.Sub(s.repair.lastCheck) < repairCheckEvery || now.Sub(s.repair.lastRequest) < repairMinGap) {
		return 0
	}
	s.repair.lastCheck = now
	req := s.historyRequester()
	if req == nil || s.box == nil || s.sender == nil || !s.sender.Connected() {
		return 0
	}
	var oldest *time.Time
	var n int
	err := s.db.QueryRow(ctx, `
		SELECT min(m.sent_at), count(*) FROM messages m
		 WHERE m.kind IN ('audio', 'image', 'document', 'sticker', 'video') AND m.deleted_at IS NULL
		   AND m.sent_at > now() - $1::interval AND m.sent_at < now() - $2::interval
		   AND m.payload->>'mediaState' = 'failed' AND coalesce(m.payload->>'historical', '') <> 'true'
		   AND coalesce((m.payload->>'repairTries')::int, 0) < $3
		   AND NOT EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)
		   AND NOT EXISTS (SELECT 1 FROM media_refs r WHERE r.message_id = m.id)`,
		repairMaxAge.String(), repairSettle.String(), repairMaxTries).Scan(&oldest, &n)
	if err != nil || n == 0 || oldest == nil {
		return 0
	}
	days := int(math.Ceil(now.Sub(*oldest).Hours()/24)) + 1 // um dia de folga: o pedido conta a partir de agora
	if days > int(repairMaxAge.Hours()/24)+1 {
		days = int(repairMaxAge.Hours()/24) + 1
	}
	cctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err := req(cctx, days); err != nil {
		slog.Warn("reparo de mídia: pedido ao WhatsApp não concluído", "err", err)
		return 0
	}
	s.repair.lastRequest = now
	_, _ = s.db.Exec(ctx, `
		UPDATE messages m SET payload = m.payload || jsonb_build_object('repairTries', coalesce((m.payload->>'repairTries')::int, 0) + 1)
		 WHERE m.kind IN ('audio', 'image', 'document', 'sticker', 'video') AND m.deleted_at IS NULL
		   AND m.sent_at > now() - $1::interval AND m.sent_at < now() - $2::interval
		   AND m.payload->>'mediaState' = 'failed' AND coalesce(m.payload->>'historical', '') <> 'true'
		   AND coalesce((m.payload->>'repairTries')::int, 0) < $3
		   AND NOT EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)
		   AND NOT EXISTS (SELECT 1 FROM media_refs r WHERE r.message_id = m.id)`,
		repairMaxAge.String(), repairSettle.String(), repairMaxTries)
	slog.Info("reparo de mídia: histórico pedido ao WhatsApp", "mensagens", n, "dias", days)
	return days
}
