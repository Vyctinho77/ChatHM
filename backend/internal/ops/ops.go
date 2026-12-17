// Package ops expõe métricas e alertas simples, sem dependências nem serviços pagos.
//
//	GET /metrics  texto no formato Prometheus (exige METRICS_TOKEN; desligado se vazio)
//	GET /alertz   200 "ok" ou 503 com a lista de problemas; pensado para um monitor de uptime gratuito
package ops

import (
	"context"
	"crypto/subtle"
	"fmt"
	"net/http"
	"runtime"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
	"github.com/vyctinho77/chathm/backend/internal/whatsapp"
)

// Limiares dos alertas. Folgados de propósito: fila legítima espera janela de horário, teto por hora e pausa.
const (
	QueueStuckAfter    = 30 * time.Minute // envio aprovado/webhook de IA vencido há mais que isto
	SendFailWindow     = 30 * time.Minute
	SendFailThreshold  = 3 // falhas de envio na janela
	MediaFailThreshold = 3 // mídias recebidas sem arquivo guardado na janela (antivírus, disco)
	collectTimeout     = 3 * time.Second
)

type Sources struct {
	DB       *pgxpool.Pool
	WhatsApp *whatsapp.Manager
	Token    string // METRICS_TOKEN
	// Antivirus: o clamd dos anexos (nil = desligado). Fora do ar, todo anexo enviado ou recebido é recusado.
	Antivirus interface{ Ping(context.Context) error }
	Started   time.Time
	Now       func() time.Time
}

type Snapshot struct {
	DBUp            bool
	WhatsAppUp      bool // conectado e pronto
	WhatsAppPaired  bool // já houve pareamento (um QR pendente não é alerta)
	AutoApproved    int  // envios automáticos aguardando a vez
	AutoOverdue     int  // aprovados vencidos há mais que QueueStuckAfter
	AutoOverdueOldS float64
	AutoFailed      int // envios automáticos que falharam na janela
	WebhookPending  int
	WebhookOverdue  int
	WebhookOldestS  float64
	SendFailed      int // mensagens enviadas que falharam na janela
	AntivirusOn     bool
	AntivirusUp     bool
	MediaFailed     int // mídias recebidas que não puderam ser guardadas na janela
	DBPoolAcquired  int32
	DBPoolIdle      int32
	DBPoolMax       int32
	Goroutines      int
	UptimeSeconds   float64
	QueryError      string
}

func (s *Sources) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

// Collect lê o estado atual. Nunca devolve erro: o que falhar vira DBUp=false ou QueryError.
func (s *Sources) Collect(ctx context.Context) Snapshot {
	ctx, cancel := context.WithTimeout(ctx, collectTimeout)
	defer cancel()
	snap := Snapshot{Goroutines: runtime.NumGoroutine()}
	if !s.Started.IsZero() {
		snap.UptimeSeconds = s.now().Sub(s.Started).Seconds()
	}
	if s.WhatsApp != nil {
		st := s.WhatsApp.Status()
		snap.WhatsAppUp = s.WhatsApp.Connected()
		snap.WhatsAppPaired = st.State != whatsapp.StatePendingQR
	}
	if s.Antivirus != nil {
		snap.AntivirusOn = true
		snap.AntivirusUp = s.Antivirus.Ping(ctx) == nil
	}
	if s.DB == nil {
		return snap
	}
	pst := s.DB.Stat()
	snap.DBPoolAcquired, snap.DBPoolIdle, snap.DBPoolMax = pst.AcquiredConns(), pst.IdleConns(), pst.MaxConns()
	if err := s.DB.Ping(ctx); err != nil {
		snap.QueryError = "ping"
		return snap
	}
	snap.DBUp = true
	now := s.now()
	stuck := now.Add(-QueueStuckAfter)
	win := now.Add(-SendFailWindow)
	err := s.DB.QueryRow(ctx, `
		SELECT count(*) FILTER (WHERE status = 'approved'),
		       count(*) FILTER (WHERE status = 'approved' AND scheduled_for < $1),
		       coalesce(extract(epoch FROM ($2::timestamptz - min(scheduled_for) FILTER (WHERE status = 'approved' AND scheduled_for < $1))), 0),
		       count(*) FILTER (WHERE status = 'failed' AND updated_at > $3)
		  FROM automation_sends`, stuck, now, win).
		Scan(&snap.AutoApproved, &snap.AutoOverdue, &snap.AutoOverdueOldS, &snap.AutoFailed)
	if err != nil {
		snap.QueryError = "automation_sends"
		return snap
	}
	err = s.DB.QueryRow(ctx, `
		SELECT count(*),
		       count(*) FILTER (WHERE next_attempt_at < $1),
		       coalesce(extract(epoch FROM ($2::timestamptz - min(next_attempt_at) FILTER (WHERE next_attempt_at < $1))), 0)
		  FROM ai_webhook_deliveries WHERE status = 'pending'`, stuck, now).
		Scan(&snap.WebhookPending, &snap.WebhookOverdue, &snap.WebhookOldestS)
	if err != nil {
		snap.QueryError = "ai_webhook_deliveries"
		return snap
	}
	if err = s.DB.QueryRow(ctx, `SELECT count(*) FROM messages WHERE direction = 'out' AND status = 'failed' AND created_at > $1`, win).
		Scan(&snap.SendFailed); err != nil {
		snap.QueryError = "messages"
		return snap
	}
	if err = s.DB.QueryRow(ctx, `SELECT count(*) FROM messages WHERE payload->>'mediaState' = 'failed' AND created_at > $1`, win).
		Scan(&snap.MediaFailed); err != nil {
		snap.QueryError = "messages_media"
	}
	return snap
}

// Problems traduz o estado em alertas. Lista vazia = tudo bem.
func (sn Snapshot) Problems() []string {
	if !sn.DBUp {
		return []string{"database_down"} // sem banco, o resto não é confiável
	}
	var p []string
	if sn.QueryError != "" {
		p = append(p, "metrics_query_failed")
	}
	if sn.WhatsAppPaired && !sn.WhatsAppUp {
		p = append(p, "whatsapp_disconnected")
	}
	if sn.AutoOverdue > 0 {
		p = append(p, "automation_queue_stuck")
	}
	if sn.WebhookOverdue > 0 {
		p = append(p, "ai_webhook_queue_stuck")
	}
	if sn.AntivirusOn && !sn.AntivirusUp {
		p = append(p, "antivirus_down")
	}
	if sn.MediaFailed >= MediaFailThreshold {
		p = append(p, "media_errors")
	}
	if sn.SendFailed+sn.AutoFailed >= SendFailThreshold {
		p = append(p, "send_errors")
	}
	sort.Strings(p)
	return p
}

// Alertz: público e enxuto (só o nome dos problemas, nada de dados de clientes).
func (s *Sources) Alertz(w http.ResponseWriter, r *http.Request) {
	probs := s.Collect(r.Context()).Problems()
	if len(probs) == 0 {
		httpx.JSON(w, http.StatusOK, map[string]any{"status": "ok"})
		return
	}
	httpx.JSON(w, http.StatusServiceUnavailable, map[string]any{"status": "alert", "problems": probs})
}

// Metrics: formato texto do Prometheus. Exige Authorization: Bearer <METRICS_TOKEN>.
func (s *Sources) Metrics(w http.ResponseWriter, r *http.Request) {
	if s.Token == "" {
		http.NotFound(w, r)
		return
	}
	got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if subtle.ConstantTimeCompare([]byte(got), []byte(s.Token)) != 1 {
		w.Header().Set("WWW-Authenticate", `Bearer realm="metrics"`)
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	sn := s.Collect(r.Context())
	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	b := func(v bool) int {
		if v {
			return 1
		}
		return 0
	}
	var sb strings.Builder
	g := func(name, help string, v any) {
		fmt.Fprintf(&sb, "# HELP %s %s\n# TYPE %s gauge\n%s %v\n", name, help, name, name, v)
	}
	g("chathm_database_up", "1 se o banco responde.", b(sn.DBUp))
	g("chathm_whatsapp_connected", "1 se o WhatsApp está conectado e pronto para enviar.", b(sn.WhatsAppUp))
	g("chathm_automation_queue_approved", "Envios automáticos aprovados aguardando a vez.", sn.AutoApproved)
	g("chathm_automation_queue_overdue", "Envios aprovados vencidos há mais de 30 minutos.", sn.AutoOverdue)
	g("chathm_automation_queue_oldest_overdue_seconds", "Idade do envio aprovado mais atrasado.", fmt.Sprintf("%.0f", sn.AutoOverdueOldS))
	g("chathm_ai_webhook_pending", "Entregas de webhook de IA pendentes.", sn.WebhookPending)
	g("chathm_ai_webhook_overdue", "Entregas de webhook de IA vencidas há mais de 30 minutos.", sn.WebhookOverdue)
	g("chathm_ai_webhook_oldest_overdue_seconds", "Idade da entrega de webhook mais atrasada.", fmt.Sprintf("%.0f", sn.WebhookOldestS))
	g("chathm_messages_failed_30m", "Mensagens enviadas que falharam nos últimos 30 minutos.", sn.SendFailed)
	g("chathm_automation_failed_30m", "Envios automáticos que falharam nos últimos 30 minutos.", sn.AutoFailed)
	if sn.AntivirusOn {
		g("chathm_antivirus_up", "1 se o clamd responde (anexos dependem dele).", b(sn.AntivirusUp))
	}
	g("chathm_media_failed_30m", "Mídias recebidas que não puderam ser guardadas nos últimos 30 minutos.", sn.MediaFailed)
	g("chathm_db_pool_acquired", "Conexões do pool em uso.", sn.DBPoolAcquired)
	g("chathm_db_pool_idle", "Conexões do pool ociosas.", sn.DBPoolIdle)
	g("chathm_db_pool_max", "Tamanho máximo do pool.", sn.DBPoolMax)
	g("chathm_goroutines", "Goroutines vivas.", sn.Goroutines)
	g("chathm_uptime_seconds", "Tempo desde o início do processo.", fmt.Sprintf("%.0f", sn.UptimeSeconds))
	g("chathm_alerts_firing", "Quantidade de alertas ativos (veja /alertz).", len(sn.Problems()))
	_, _ = w.Write([]byte(sb.String()))
}
