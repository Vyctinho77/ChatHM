package ops

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/vyctinho77/chathm/backend/internal/platform/testdb"
)

func TestProblems(t *testing.T) {
	ok := Snapshot{DBUp: true, WhatsAppUp: true, WhatsAppPaired: true}
	if p := ok.Problems(); len(p) != 0 {
		t.Fatalf("esperava sem alertas, veio %v", p)
	}
	if p := (Snapshot{}).Problems(); len(p) != 1 || p[0] != "database_down" {
		t.Fatalf("banco fora: %v", p)
	}
	// WhatsApp nunca pareado não alerta; pareado e fora do ar alerta.
	if p := (Snapshot{DBUp: true}).Problems(); len(p) != 0 {
		t.Fatalf("QR pendente não é alerta: %v", p)
	}
	s := Snapshot{DBUp: true, WhatsAppPaired: true, AutoOverdue: 1, WebhookOverdue: 2, SendFailed: 2, AutoFailed: 1}
	got := strings.Join(s.Problems(), ",")
	want := "ai_webhook_queue_stuck,automation_queue_stuck,send_errors,whatsapp_disconnected"
	if got != want {
		t.Fatalf("got %s want %s", got, want)
	}
}

func TestMetricsAuth(t *testing.T) {
	src := &Sources{}
	rec := httptest.NewRecorder()
	src.Metrics(rec, httptest.NewRequest("GET", "/metrics", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("sem token configurado deveria ser 404, veio %d", rec.Code)
	}
	src.Token = "segredo"
	rec = httptest.NewRecorder()
	src.Metrics(rec, httptest.NewRequest("GET", "/metrics", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem credencial deveria ser 401, veio %d", rec.Code)
	}
	req := httptest.NewRequest("GET", "/metrics", nil)
	req.Header.Set("Authorization", "Bearer segredo")
	rec = httptest.NewRecorder()
	src.Metrics(rec, req)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "chathm_database_up 0") {
		t.Fatalf("metrics: %d %s", rec.Code, rec.Body.String())
	}
}

func TestCollectQueues(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	src := &Sources{DB: pool, Started: time.Now()}
	sn := src.Collect(ctx)
	if !sn.DBUp || sn.QueryError != "" || len(sn.Problems()) != 0 {
		t.Fatalf("banco vazio deveria estar saudável: %+v %v", sn, sn.Problems())
	}

	var conv string
	if err := pool.QueryRow(ctx, `WITH c AS (INSERT INTO contacts (wa_id) VALUES ('5592000000000') RETURNING id)
		INSERT INTO conversations (contact_id) SELECT id FROM c RETURNING id::text`).Scan(&conv); err != nil {
		t.Fatal(err)
	}

	// Webhook de IA pendente há 1h → fila parada.
	if _, err := pool.Exec(ctx, `INSERT INTO ai_webhook_deliveries (conversation_id, next_attempt_at) VALUES ($1, now() - interval '1 hour')`, conv); err != nil {
		t.Fatal(err)
	}
	sn = src.Collect(ctx)
	if sn.WebhookOverdue != 1 || sn.WebhookOldestS < 3000 || strings.Join(sn.Problems(), ",") != "ai_webhook_queue_stuck" {
		t.Fatalf("webhook parado: %+v %v", sn, sn.Problems())
	}
	if _, err := pool.Exec(ctx, `UPDATE ai_webhook_deliveries SET status = 'sent', sent_at = now()`); err != nil {
		t.Fatal(err)
	}

	// Três mensagens que falharam no envio → alerta de erro de envio.
	for i := 0; i < SendFailThreshold; i++ {
		if _, err := pool.Exec(ctx, `INSERT INTO messages (conversation_id, chat_jid, external_id, direction, kind, status, sent_at)
			VALUES ($1, 'x@s.whatsapp.net', 'm' || $2::int::text, 'out', 'text', 'failed', now())`, conv, i); err != nil {
			t.Fatal(err)
		}
	}
	sn = src.Collect(ctx)
	if sn.SendFailed != SendFailThreshold || strings.Join(sn.Problems(), ",") != "send_errors" {
		t.Fatalf("erros de envio: %+v %v", sn, sn.Problems())
	}
}

type fakeAV struct{ err error }

func (f fakeAV) Ping(context.Context) error { return f.err }

func TestAntivirusAndMediaAlerts(t *testing.T) {
	if p := (Snapshot{DBUp: true, AntivirusOn: true, AntivirusUp: true}).Problems(); len(p) != 0 {
		t.Fatalf("antivírus no ar não alerta: %v", p)
	}
	got := strings.Join((Snapshot{DBUp: true, AntivirusOn: true, MediaFailed: MediaFailThreshold}).Problems(), ",")
	if got != "antivirus_down,media_errors" {
		t.Fatalf("got %s", got)
	}
	// Desligado (sem CLAMAV_ADDR) não alerta.
	if p := (Snapshot{DBUp: true}).Problems(); len(p) != 0 {
		t.Fatalf("antivírus desligado não é alerta: %v", p)
	}
	sn := (&Sources{Antivirus: fakeAV{err: context.DeadlineExceeded}}).Collect(context.Background())
	if !sn.AntivirusOn || sn.AntivirusUp {
		t.Fatalf("ping falhou e o snapshot diz %+v", sn)
	}
}
