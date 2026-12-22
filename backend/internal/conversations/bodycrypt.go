package conversations

import (
	"context"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/vyctinho77/chathm/backend/internal/platform/sealedtext"
	"github.com/vyctinho77/chathm/backend/internal/platform/secretbox"
)

// O texto das mensagens (messages.body) é guardado cifrado (AES-256-GCM, chave fora do banco). Quem lê o banco, uma cópia de
// segurança ou o painel do Supabase vê só "chathm-enc1:…". Linhas antigas, ainda sem a marca, continuam legíveis até o
// preenchimento em lote (cmd/encryptbodies) cifrá-las: a migração é gradual e sem parar o sistema.
var aadBody = []byte("messages.body")

// sealBody cifra o texto para gravar. Sem chave configurada (testes de unidade antigos), grava como está.
func (s *Service) sealBody(v string) (string, error) {
	if s.box == nil {
		return v, nil
	}
	return s.box.SealText(v, aadBody)
}

// openBody decifra o texto lido do banco. Falha (chave errada ou dado adulterado) aparece no log, nunca em silêncio.
func (s *Service) openBody(v string) string { return OpenBody(s.box, v) }

// OpenBody é o mesmo para quem lê a tabela de mensagens fora deste pacote (automação, ferramentas de IA).
func OpenBody(box *secretbox.Box, v string) string {
	if box == nil || !secretbox.IsSealedText(v) {
		return v
	}
	pt, err := box.OpenText(v, aadBody)
	if err != nil {
		// Chave errada, dado alterado ou texto antigo de cliente que por acaso começa com a marca: mostra como está (nunca em branco).
		slog.Error("não foi possível decifrar o texto de uma mensagem (chave errada ou dado alterado)", "err", err)
		return v
	}
	return pt
}

// bodyBackfillDelay: espera depois da subida antes de começar a cifrar o histórico. A troca de versão só dá o rollback automático
// nos primeiros minutos; começar depois dele garante que, se a versão nova for desfeita, nenhum texto antigo foi reescrito.
const bodyBackfillDelay = 6 * time.Minute

// BackfillBodies cifra o texto das mensagens antigas (e recifra as da chave antiga quando a chave muda). Idempotente, em lotes
// pequenos e devagar, para não competir com o uso. Desligue com BODY_BACKFILL=off.
func (s *Service) BackfillBodies(ctx context.Context) {
	if s.box == nil || strings.EqualFold(os.Getenv("BODY_BACKFILL"), "off") {
		return
	}
	select {
	case <-ctx.Done():
		return
	case <-time.After(bodyBackfillDelay):
	}
	n, err := sealedtext.Backfill(ctx, s.db, s.box, "messages", "body", aadBody, 300, 250*time.Millisecond)
	if err != nil && ctx.Err() == nil {
		slog.Error("cifrando o texto das mensagens antigas", "err", err, "cifradas", n)
		return
	}
	if n > 0 {
		slog.Info("texto das mensagens antigas cifrado", "mensagens", n)
	}
}

// BackfillBodiesOnce cifra tudo agora, sem a espera da subida (testes e manutenção).
func (s *Service) BackfillBodiesOnce(ctx context.Context) (int, error) {
	if s.box == nil {
		return 0, nil
	}
	return sealedtext.Backfill(ctx, s.db, s.box, "messages", "body", aadBody, 300, 0)
}
