package conversations

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vyctinho77/chathm/backend/internal/platform/database"
	"github.com/vyctinho77/chathm/backend/internal/transcribe"
)

// Transcrição das mensagens de voz recebidas. Roda em segundo plano, um áudio por vez, e nunca atrasa a mensagem: ela aparece na hora e o
// texto chega depois (o app é avisado por tempo real). O estado fica no payload: transcriptState = pending | done | empty | failed | toolong.

func (s *Service) startTranscription(msgID, convID string, audio []byte, durationSec int) {
	if s.transcriber == nil {
		return
	}
	if durationSec > s.transcriber.MaxSeconds() {
		s.setTranscript(context.Background(), msgID, convID, "toolong", "")
		return
	}
	s.setTranscript(context.Background(), msgID, convID, "pending", "")
	go s.transcribeNow(msgID, convID, audio, durationSec)
}

func (s *Service) transcribeNow(msgID, convID string, audio []byte, durationSec int) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute) // inclui a espera na fila
	defer cancel()
	text, err := s.transcriber.Transcribe(ctx, audio, durationSec)
	switch {
	case errors.Is(err, transcribe.ErrTooLong):
		s.setTranscript(ctx, msgID, convID, "toolong", "")
	case err != nil:
		slog.Warn("transcrição falhou", "message", msgID, "err", err)
		s.setTranscript(ctx, msgID, convID, "failed", "")
	case text == "":
		s.setTranscript(ctx, msgID, convID, "empty", "")
	default:
		s.setTranscript(ctx, msgID, convID, "done", text)
	}
}

// setTranscript grava o estado e o texto. Não avisa as telas: a equipe não vê a transcrição (só os agentes de IA, pelo MCP).
func (s *Service) setTranscript(ctx context.Context, msgID, _, state, text string) {
	if state == "done" {
		_, _ = s.db.Exec(ctx, `UPDATE messages SET payload = payload || jsonb_build_object('transcriptState', $2::text, 'transcript', $3::text, 'transcriptAt', now()) WHERE id = $1`, msgID, state, text)
		s.routeTranscript(ctx, msgID, text)
	} else {
		_, _ = s.db.Exec(ctx, `UPDATE messages SET payload = payload || jsonb_build_object('transcriptState', $2::text) WHERE id = $1`, msgID, state)
	}
}

// Transcript é o que se sabe da transcrição de uma mensagem de voz: State = pending | done | empty | failed | toolong.
type Transcript struct {
	State string
	Text  string
}

// Transcripts devolve a transcrição das mensagens de voz indicadas (só as que têm estado). Quem chama já conferiu a visibilidade das mensagens.
func (s *Service) Transcripts(ctx context.Context, ids []string) (map[string]Transcript, error) {
	out := map[string]Transcript{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.db.Query(ctx, `SELECT id::text, payload->>'transcriptState', coalesce(payload->>'transcript', '') FROM messages
		WHERE id = ANY($1::uuid[]) AND payload ? 'transcriptState'`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var t Transcript
		if rows.Scan(&id, &t.State, &t.Text) == nil {
			out[id] = t
		}
	}
	return out, rows.Err()
}

// BackfillTranscripts transcreve, ao iniciar, os áudios recebidos nos últimos 7 dias que ainda não têm texto (e os que ficaram "pending" por um
// reinício). Um por vez, em segundo plano. Sem transcritor, não faz nada.
func (s *Service) BackfillTranscripts(ctx context.Context) {
	if s.transcriber == nil || s.store == nil {
		return
	}
	// Espera um pouco depois de iniciar: o app atende primeiro, e o trabalho pesado começa com a máquina já calma.
	select {
	case <-ctx.Done():
		return
	case <-time.After(2 * time.Minute):
	}
	rows, err := s.db.Query(ctx, `
		SELECT m.id::text, m.conversation_id::text, a.storage_key, coalesce((m.payload->>'durationSec')::int, 0)
		  FROM messages m JOIN attachments a ON a.message_id = m.id
		 WHERE m.kind = 'audio' AND m.direction = 'in' AND m.deleted_at IS NULL AND m.sent_at > now() - make_interval(secs => $1)
		   AND coalesce(m.payload->>'transcriptState', 'pending') = 'pending'
		 ORDER BY m.sent_at DESC LIMIT 200`, s.backfillWindow().Seconds())
	if err != nil {
		return
	}
	type item struct {
		id, conv, key string
		dur           int
	}
	var todo []item
	for rows.Next() {
		var it item
		if rows.Scan(&it.id, &it.conv, &it.key, &it.dur) == nil {
			todo = append(todo, it)
		}
	}
	rows.Close()
	for _, it := range todo {
		if ctx.Err() != nil {
			return
		}
		data, err := s.store.Get(ctx, it.key)
		if err != nil {
			continue
		}
		s.transcribeNow(it.id, it.conv, data, it.dur)
	}
}

// backfillWindow: até 7 dias para trás, mas nunca além do prazo de validade (transcrever o que já nasceria vencido seria trabalho perdido).
func (s *Service) backfillWindow() time.Duration {
	w := 7 * 24 * time.Hour
	if s.transcriptTTL > 0 && s.transcriptTTL < w {
		w = s.transcriptTTL
	}
	return w
}

// RunTranscriptJanitor apaga o texto das transcrições vencidas: a transcrição é efêmera, só para o agente de IA ler logo depois do áudio chegar.
// A mensagem fica com transcriptState = "expired" (o agente vê "transcriptUnavailable: expired"); o áudio continua tocável.
func (s *Service) RunTranscriptJanitor(ctx context.Context) {
	if s.transcriber == nil || s.transcriptTTL <= 0 {
		return
	}
	t := time.NewTicker(15 * time.Minute)
	defer t.Stop()
	for {
		if n, err := s.PurgeExpiredTranscripts(ctx); err != nil {
			slog.Warn("limpeza de transcrições falhou", "err", err)
		} else if n > 0 {
			slog.Info("transcrições vencidas apagadas", "count", n)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// PurgeExpiredTranscripts remove o texto transcrito com mais de transcriptTTL (para textos antigos, sem data, vale a data da mensagem).
func (s *Service) PurgeExpiredTranscripts(ctx context.Context) (int64, error) {
	if s.transcriptTTL <= 0 {
		return 0, nil
	}
	tag, err := s.db.Exec(ctx, `UPDATE messages
		   SET payload = (payload - 'transcript' - 'transcriptAt') || '{"transcriptState":"expired"}'::jsonb
		 WHERE payload ? 'transcript'
		   AND coalesce((payload->>'transcriptAt')::timestamptz, sent_at) < now() - make_interval(secs => $1)`, s.transcriptTTL.Seconds())
	return tag.RowsAffected(), err
}

// routeTranscript: o cliente que manda ÁUDIO ("preciso emitir uma nota") também escolhe a fila: o texto transcrito passa pelas mesmas
// palavras-chave de uma mensagem escrita. Só vale para áudio recente (até 30 min), nunca para o histórico reprocessado.
func (s *Service) routeTranscript(ctx context.Context, msgID, text string) {
	var convID string
	var group bool
	err := s.db.QueryRow(ctx, `
		SELECT m.conversation_id::text, ct.kind = 'group'
		  FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN contacts ct ON ct.id = c.contact_id
		 WHERE m.id = $1 AND m.direction = 'in' AND m.deleted_at IS NULL AND m.sent_at > now() - interval '30 minutes'`, msgID).Scan(&convID, &group)
	if err != nil {
		return
	}
	var before userSet
	changed := false
	err = database.InTx(ctx, s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE`, convID); err != nil {
			return err
		}
		state := func() (string, error) {
			var st string
			err := tx.QueryRow(ctx, `SELECT coalesce(c.segment_id::text, '') || '/' || (SELECT count(*) FROM conversation_participants cp WHERE cp.conversation_id = c.id)
				FROM conversations c WHERE c.id = $1`, convID).Scan(&st)
			return st, err
		}
		prev, err := state()
		if err != nil {
			return err
		}
		if err := s.routeByText(ctx, tx, convID, text, false, group, &before); err != nil {
			return err
		}
		next, err := state()
		changed = next != prev
		return err
	})
	if err != nil {
		slog.Warn("classificação pela transcrição falhou", "message", msgID, "err", err)
		return
	}
	if changed {
		s.publishState(ctx, convID, before)
	}
}
