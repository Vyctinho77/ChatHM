package httpapi

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestReopenUndoesRecentClose(t *testing.T) {
	w := setupWorld(t)
	phone := w.receive("Desfazer", "folha de pagamento")
	id := mustConv(t, w.admin, "Desfazer")["id"].(string)
	path := "/api/v1/conversations/" + id
	expect(t, w.send(w.ana, id, "Vou conferir"), 201)
	expect(t, w.ana.do("POST", path+"/close", nil), 204)
	expect(t, w.bia.do("POST", path+"/reopen", nil), 404)
	expect(t, w.ana2.do("POST", path+"/reopen", nil), 403)
	expect(t, w.ana.do("POST", path+"/reopen", nil), 204)
	expect(t, w.ana.do("POST", path+"/reopen", nil), 204) // idempotente

	c := mustConv(t, w.ana, "Desfazer")
	if c["id"] != id || c["status"] != "in_progress" || c["assignee"].(map[string]any)["id"] != w.users["ana"] {
		t.Fatalf("reabertura mudou o atendimento: %v", c)
	}
	var active int
	if err := w.e.pool.QueryRow(t.Context(), `SELECT count(*) FROM conversation_assignments WHERE conversation_id=$1 AND ended_at IS NULL AND ended_reason IS NULL`, id).Scan(&active); err != nil {
		t.Fatal(err)
	}
	if active != 1 {
		t.Fatalf("atribuições ativas = %d", active)
	}
	expect(t, w.send(w.ana, id, "Continuando"), 201)

	// Passado o prazo, não reabre.
	expect(t, w.ana.do("POST", path+"/close", nil), 204)
	if _, err := w.e.pool.Exec(t.Context(), `UPDATE conversations SET closed_at = now() - interval '10 minutes' WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	expect(t, w.ana.do("POST", path+"/reopen", nil), 409, "reopen_expired")

	// O cliente escreveu depois de encerrar: o atendimento novo vence.
	if _, err := w.e.pool.Exec(t.Context(), `UPDATE conversations SET closed_at = now() WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	w.receiveFrom(phone, "Desfazer", "folha: mais uma dúvida")
	expect(t, w.ana.do("POST", path+"/reopen", nil), 409, "conversation_reopened")
}

func TestReopenUnassignedGoesBackToQueue(t *testing.T) {
	w := setupWorld(t)
	w.receive("Sem dono", "folha de pagamento")
	id := mustConv(t, w.admin, "Sem dono")["id"].(string)
	expect(t, w.admin.do("POST", "/api/v1/conversations/"+id+"/close", nil), 204)
	expect(t, w.admin.do("POST", "/api/v1/conversations/"+id+"/reopen", nil), 204)
	if c := mustConv(t, w.ana, "Sem dono"); c["status"] != "new" || c["assignee"] != nil {
		t.Fatalf("deveria voltar à fila: %v", c)
	}
}

func TestWaitingSince(t *testing.T) {
	w := setupWorld(t)
	base := time.Now().Add(-time.Hour).Truncate(time.Second)
	phone := "5511955554444"
	in := func(at time.Time, historical bool) {
		t.Helper()
		m := inbound(uuid.NewString(), phone, "Espera", "folha de pagamento")
		m.Timestamp, m.Historical = at, historical
		if historical {
			m.Payload = map[string]any{"historical": true} // como o provedor marca o histórico
		}
		if _, err := w.e.svcs.Conversations.Ingest(t.Context(), m); err != nil {
			t.Fatal(err)
		}
	}
	waiting := func() any { return mustConv(t, w.admin, "Espera")["waitingSince"] }

	in(base.Add(-24*time.Hour), true)
	if got := waiting(); got != nil {
		t.Fatalf("histórico importado não espera resposta: %v", got)
	}
	in(base, false)
	in(base.Add(20*time.Minute), false) // insistir não reinicia a contagem
	got, err := time.Parse(time.RFC3339, waiting().(string))
	if err != nil || !got.Equal(base) {
		t.Fatalf("espera desde %v, queria %v (%v)", got, base, err)
	}
	id := mustConv(t, w.admin, "Espera")["id"].(string)
	expect(t, w.send(w.ana, id, "Já vejo"), 201)
	if got := waiting(); got != nil {
		t.Fatalf("respondida ainda espera: %v", got)
	}
	if _, err := w.e.pool.Exec(t.Context(), `UPDATE messages SET status='failed' WHERE conversation_id=$1 AND direction='out'`, id); err != nil {
		t.Fatal(err)
	}
	if waiting() == nil {
		t.Fatal("envio que falhou não é resposta")
	}
}

// O corte de 300 conversas é por recência: quem espera há mais tempo não pode cair fora dele.
func TestListKeepsLongestWaiting(t *testing.T) {
	w := setupWorld(t)
	m := inbound(uuid.NewString(), "5511966665555", "Primeiro da fila", "folha de pagamento")
	m.Timestamp = time.Now().Add(-48 * time.Hour)
	if _, err := w.e.svcs.Conversations.Ingest(t.Context(), m); err != nil {
		t.Fatal(err)
	}
	if _, err := w.e.pool.Exec(t.Context(), `
		WITH ct AS (INSERT INTO contacts (wa_id, phone, name)
			SELECT '55118' || lpad(i::text, 8, '0'), '55118' || lpad(i::text, 8, '0'), 'Recente ' || i FROM generate_series(1, 310) i RETURNING id)
		INSERT INTO conversations (contact_id, last_message_at) SELECT id, now() FROM ct`); err != nil {
		t.Fatal(err)
	}
	mustConv(t, w.admin, "Primeiro da fila")
}
