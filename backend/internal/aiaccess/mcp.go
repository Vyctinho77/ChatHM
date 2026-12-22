package aiaccess

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/vyctinho77/chathm/backend/internal/agenda"
	"github.com/vyctinho77/chathm/backend/internal/automation"
	"github.com/vyctinho77/chathm/backend/internal/conversations"
	"github.com/vyctinho77/chathm/backend/internal/segments"
	"github.com/vyctinho77/chathm/backend/internal/tags"
	"github.com/vyctinho77/chathm/backend/internal/teams"
	"github.com/vyctinho77/chathm/backend/internal/users"
)

type ctxKey struct{}

// MCP é o servidor MCP do ChatHM (POST /mcp, Streamable HTTP sem sessão).
type MCP struct {
	svc            *Service
	convs          *conversations.Service
	segs           *segments.Service
	tags           *tags.Service
	agenda         *agenda.Service
	teams          *teams.Service
	users          *users.Service
	auto           *automation.Service
	allowedOrigins map[string]bool
	log            *slog.Logger
	handler        http.Handler
	// fetch baixa o arquivo de um link para send_as_attendant (nil = fetchPublic; os testes trocam).
	fetch func(ctx context.Context, url string, maxBytes int64) ([]byte, string, error)
	// maxFileOverride: limite de arquivo nos testes de unidade (sem o serviço de automação).
	maxFileOverride int64
}

// challenge monta o WWW-Authenticate (só token Bearer).
func (m *MCP) challenge(r *http.Request, invalid bool) string {
	h := `Bearer realm="chathm"`
	if invalid {
		h += `, error="invalid_token"`
	}
	return h
}

func NewMCP(svc *Service, convs *conversations.Service, segs *segments.Service, tg *tags.Service, ag *agenda.Service, tm *teams.Service, us *users.Service, auto *automation.Service, allowedOrigins []string, log *slog.Logger) *MCP {
	m := &MCP{svc: svc, convs: convs, segs: segs, tags: tg, agenda: ag, teams: tm, users: us, auto: auto, allowedOrigins: map[string]bool{}, log: log}
	for _, o := range allowedOrigins {
		m.allowedOrigins[strings.TrimRight(o, "/")] = true
	}
	m.handler = mcp.NewStreamableHTTPHandler(func(r *http.Request) *mcp.Server {
		p, _ := r.Context().Value(ctxKey{}).(Principal)
		return m.server(p)
	}, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true})
	return m
}

func writeJSONError(w http.ResponseWriter, status int, code, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]string{"code": code, "message": msg}})
}

// authenticate confere a origem, o token Bearer e o limite de chamadas. Se algo falha, já respondeu ao cliente e devolve false.
func (m *MCP) authenticate(w http.ResponseWriter, r *http.Request) (Principal, bool) {
	w.Header().Set("Cache-Control", "no-store")
	// Contra DNS rebinding: navegadores enviam Origin; clientes de IA em servidor não.
	if o := r.Header.Get("Origin"); o != "" && !m.allowedOrigins[strings.TrimRight(o, "/")] {
		writeJSONError(w, http.StatusForbidden, "origin_not_allowed", "Origem não permitida.")
		return Principal{}, false
	}
	authz := r.Header.Get("Authorization")
	raw, ok := strings.CutPrefix(authz, "Bearer ")
	if !ok || strings.TrimSpace(raw) == "" {
		w.Header().Set("WWW-Authenticate", m.challenge(r, false))
		writeJSONError(w, http.StatusUnauthorized, "unauthorized", "Envie o token de acesso no cabeçalho Authorization: Bearer.")
		return Principal{}, false
	}
	p, err := m.svc.Authenticate(r.Context(), strings.TrimSpace(raw))
	switch {
	case errors.Is(err, ErrDisabled):
		writeJSONError(w, http.StatusForbidden, "ai_disabled", "O acesso por IA está desligado neste escritório.")
		return Principal{}, false
	case errors.Is(err, ErrBadToken):
		w.Header().Set("WWW-Authenticate", m.challenge(r, true))
		writeJSONError(w, http.StatusUnauthorized, "invalid_token", "Token inválido, expirado ou revogado.")
		return Principal{}, false
	case err != nil:
		m.log.Error("mcp: autenticando token", "err", err)
		writeJSONError(w, http.StatusInternalServerError, "internal", "Erro interno.")
		return Principal{}, false
	}
	if !m.svc.Allow(p.TokenID) {
		w.Header().Set("Retry-After", "30")
		writeJSONError(w, http.StatusTooManyRequests, "rate_limited", "Muitas chamadas. Tente de novo em instantes.")
		return Principal{}, false
	}
	return p, true
}

// ServeHTTP autentica o token Bearer e entrega a requisição ao servidor MCP.
func (m *MCP) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p, ok := m.authenticate(w, r)
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, m.bodyLimit())
	m.handler.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, p)))
}

// bodyLimit: 1 MB para as chamadas comuns; com envio de arquivo em base64, cabe o maior anexo aceito (base64 ocupa 4/3).
func (m *MCP) bodyLimit() int64 {
	const base = 1 << 20
	if f := m.maxFile(); f > 0 {
		return max(base, f/3*4+base)
	}
	return base
}
