// Package httpapi monta o roteador HTTP, os middlewares transversais e os módulos.
package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/vyctinho77/chathm/backend/internal/agenda"
	"github.com/vyctinho77/chathm/backend/internal/aiaccess"
	"github.com/vyctinho77/chathm/backend/internal/audit"
	"github.com/vyctinho77/chathm/backend/internal/auth"
	"github.com/vyctinho77/chathm/backend/internal/automation"
	"github.com/vyctinho77/chathm/backend/internal/config"
	"github.com/vyctinho77/chathm/backend/internal/conversations"
	"github.com/vyctinho77/chathm/backend/internal/instance"
	"github.com/vyctinho77/chathm/backend/internal/internalchat"
	"github.com/vyctinho77/chathm/backend/internal/media"
	"github.com/vyctinho77/chathm/backend/internal/ops"
	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
	"github.com/vyctinho77/chathm/backend/internal/realtime"
	"github.com/vyctinho77/chathm/backend/internal/segments"
	"github.com/vyctinho77/chathm/backend/internal/tags"
	"github.com/vyctinho77/chathm/backend/internal/teams"
	"github.com/vyctinho77/chathm/backend/internal/teamthread"
	"github.com/vyctinho77/chathm/backend/internal/users"
	"github.com/vyctinho77/chathm/backend/internal/whatsapp"
	"github.com/vyctinho77/chathm/backend/internal/writing"
)

type Deps struct {
	Config config.Config
	Logger *slog.Logger
	DB     *pgxpool.Pool
	Auth   *auth.Service
	Users  *users.Service
	Teams  *teams.Service

	Hub           *realtime.Hub
	Conversations *conversations.Service
	Segments      *segments.Service
	Tags          *tags.Service
	WhatsApp      *whatsapp.Manager
	Instance      *instance.Service
	AI            *aiaccess.Service
	Automation    *automation.Service
	InternalChat  *internalchat.Service
	TeamThread    *teamthread.Service
	// Simulate habilita POST /dev/whatsapp/inbound (provedor fake em development).
	Simulate func(whatsapp.InboundMessage)
}

func NewRouter(d Deps) http.Handler {
	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	if d.Config.TrustProxyHeaders {
		r.Use(middleware.RealIP)
	}
	r.Use(requestLogger(d.Logger))
	r.Use(middleware.Recoverer)
	r.Use(securityHeaders(!d.Config.IsDevelopment()))
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   d.Config.AllowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Content-Type", auth.CSRFHeader},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	r.Get("/readyz", func(w http.ResponseWriter, req *http.Request) {
		ctx, cancel := context.WithTimeout(req.Context(), 2*time.Second)
		defer cancel()
		if err := d.DB.Ping(ctx); err != nil {
			httpx.JSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable"})
			return
		}
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ready"})
	})

	opsSrc := &ops.Sources{DB: d.DB, WhatsApp: d.WhatsApp, Token: d.Config.MetricsToken, Started: time.Now()}
	if d.Config.ClamAVAddr != "" {
		opsSrc.Antivirus = media.NewScanner(d.Config.ClamAVAddr)
	}
	r.Get("/alertz", opsSrc.Alertz)
	r.Get("/metrics", opsSrc.Metrics)

	usersH := users.NewHandler(d.Users)
	teamsH := teams.NewHandler(d.Teams)
	convsH := conversations.NewHandler(d.Conversations)
	segmentsH := segments.NewHandler(d.Segments)
	tagsH := tags.NewHandler(d.Tags)
	waH := whatsapp.NewHTTPHandler(d.WhatsApp, d.Simulate)
	waH.SetSetupGate(d.Auth.CheckSetupOpen)
	agendaSvc := agenda.NewService(d.DB, d.Conversations)
	agendaH := agenda.NewHandler(agendaSvc)
	aiSvc := d.AI
	if aiSvc == nil {
		aiSvc = aiaccess.NewService(d.DB)
	}
	aiH := aiaccess.NewHandler(aiSvc)
	autoSvc := d.Automation
	if autoSvc == nil {
		autoSvc = automation.NewService(d.DB, d.Conversations, nil, nil, d.Logger)
	}
	autoH := automation.NewHandler(autoSvc, d.WhatsApp.Connected)
	chatSvc := d.InternalChat
	if chatSvc == nil {
		chatSvc = internalchat.NewService(d.DB, d.Hub) // sem armazenamento: anexos indisponíveis
		chatSvc.SetConversations(d.Conversations)
	}
	chatH := internalchat.NewHandler(chatSvc)
	teamSvc := d.TeamThread
	if teamSvc == nil {
		teamSvc = teamthread.NewService(d.DB, d.Hub, d.Conversations)
	}
	teamH := teamthread.NewHandler(teamSvc)
	writingH := writing.NewHandler(writing.NewService(d.DB))
	mcpH := aiaccess.NewMCP(aiSvc, d.Conversations, d.Segments, d.Tags, agendaSvc, d.Teams, d.Users, autoSvc, d.Config.AllowedOrigins, d.Logger)

	// O WebSocket revalida a sessão periodicamente (logout/desativação encerram a conexão).
	validateWS := func(ctx context.Context, r *http.Request) bool {
		c, err := r.Cookie(d.Config.SessionCookieName)
		if err != nil {
			return false
		}
		_, err = d.Auth.Authenticate(ctx, c.Value)
		return err == nil
	}

	// MCP (acesso por IA): só token Bearer, sem cookie; independe da sessão do app.
	r.Handle("/mcp", mcpH)
	r.Get("/mcp/replies", mcpH.ServeReplies) // espera de respostas por HTTP simples, para quem não tem endereço público

	r.Route("/api/v1", func(r chi.Router) {
		r.Use(d.Auth.LoadSession)

		// Sem sessão.
		d.Auth.PublicRoutes(r)
		waH.PublicRoutes(r, d.Auth.CheckOrigin)

		// Sessão (MFA pode estar pendente).
		r.Group(func(r chi.Router) {
			r.Use(auth.RequireSession, d.Auth.CSRF)
			d.Auth.SessionRoutes(r)
		})

		// Sessão completa: autorização por perfil/equipe dentro de cada módulo.
		r.Group(func(r chi.Router) {
			r.Use(auth.RequireSession, d.Auth.RequireMFA, d.Auth.CSRF)
			d.Auth.ProtectedRoutes(r)
			usersH.SelfRoutes(r)
			teamsH.Routes(r)
			convsH.Routes(r)
			segmentsH.Routes(r)
			tagsH.Routes(r)
			waH.Routes(r)
			agendaH.Routes(r)
			aiH.Routes(r)
			autoH.Routes(r)
			chatH.Routes(r)
			teamH.Routes(r)
			writingH.Routes(r)
			r.Get("/presence", d.Hub.PresenceHandler())
			r.Get("/ws", d.Hub.Handler(validateWS))

			r.Group(func(r chi.Router) {
				r.Use(auth.RequireAdmin)
				// Confere a trilha de auditoria encadeada: ok, ou onde a cadeia quebrou.
				r.Get("/admin/audit/verify", func(w http.ResponseWriter, req *http.Request) {
					v, err := audit.Verify(req.Context(), d.DB)
					if err != nil {
						httpx.Internal(w, req, err)
						return
					}
					httpx.JSON(w, http.StatusOK, v)
				})
				usersH.AdminRoutes(r)
				convsH.AdminRoutes(r)
				d.Auth.AdminRoutes(r)
				if d.Instance != nil {
					instance.NewHandler(d.Instance, d.Auth).Routes(r)
				}
			})
		})

		r.NotFound(func(w http.ResponseWriter, _ *http.Request) {
			httpx.Error(w, http.StatusNotFound, "not_found", "Rota não encontrada.")
		})
	})

	if d.Config.WebDir != "" {
		web, err := webHandler(d.Config.WebDir)
		if err != nil {
			d.Logger.Error("frontend indisponível (WEB_DIR)", "dir", d.Config.WebDir, "err", err)
		} else {
			r.NotFound(web.ServeHTTP) // tudo fora de /api, /healthz e /readyz
		}
	}

	return r
}

// securityHeaders põe os cabeçalhos de proteção em toda resposta. prod liga os que só fazem sentido com https e mesma origem
// (HSTS e CORP); em desenvolvimento o front roda em outra porta e carregaria imagens da API.
func securityHeaders(prod bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			h := w.Header()
			h.Set("X-Content-Type-Options", "nosniff")
			h.Set("X-Frame-Options", "DENY")
			h.Set("Referrer-Policy", "same-origin")
			h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
			// O app só usa microfone (mensagem de voz) e localização (enviar posição); o resto do aparelho fica fechado.
			h.Set("Permissions-Policy", "camera=(), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), interest-cohort=()")
			h.Set("Cross-Origin-Opener-Policy", "same-origin")
			if prod {
				// Dois anos; sem includeSubDomains/preload de propósito (não decidimos pelos outros subdomínios do domínio).
				h.Set("Strict-Transport-Security", "max-age=63072000")
				h.Set("Cross-Origin-Resource-Policy", "same-origin")
			}
			next.ServeHTTP(w, r)
		})
	}
}

// requestLogger registra método, rota, status e duração — nunca corpo, query ou cabeçalhos.
func requestLogger(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			next.ServeHTTP(ww, r)
			logger.Info("http",
				"method", r.Method,
				"path", r.URL.Path,
				"status", ww.Status(),
				"duration_ms", time.Since(start).Milliseconds(),
				"request_id", middleware.GetReqID(r.Context()),
			)
		})
	}
}
