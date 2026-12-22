package auth

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
)

// Perfis neste navegador (troca rápida, como Netflix/YouTube): quando alguém entra por cima de uma sessão aberta, a sessão anterior fica
// "guardada" em um segundo cookie httpOnly (o mesmo tipo de segredo do cookie de sessão; o JavaScript nunca vê). Voltar para ela é um clique,
// sem pedir o código de novo. Cada sessão guardada segue as regras normais (validade, inatividade, revogação, usuário ativo).
// Sair da conta ("Sair") encerra só a sessão atual; "Remover perfil" encerra a guardada e a tira do navegador.

const maxParked = 5

func (s *Service) parkedName() string { return s.cfg.CookieName + "_parked" }

func (s *Service) readParked(r *http.Request) []string {
	c, err := r.Cookie(s.parkedName())
	if err != nil || c.Value == "" {
		return nil
	}
	var out []string
	for _, t := range strings.Split(c.Value, ",") {
		if t != "" && len(t) <= 128 && !slices.Contains(out, t) {
			out = append(out, t)
		}
	}
	return out
}

func (s *Service) writeParked(w http.ResponseWriter, tokens []string) {
	if len(tokens) == 0 {
		http.SetCookie(w, &http.Cookie{
			Name: s.parkedName(), Value: "", Path: "/", MaxAge: -1,
			HttpOnly: true, Secure: s.cfg.CookieSecure, SameSite: http.SameSiteStrictMode,
		})
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name: s.parkedName(), Value: strings.Join(tokens, ","), Path: "/",
		MaxAge: int(s.cfg.SessionTTL.Seconds()), Expires: time.Now().Add(s.cfg.SessionTTL),
		HttpOnly: true, Secure: s.cfg.CookieSecure, SameSite: http.SameSiteStrictMode,
	})
}

// parkSession guarda o token da sessão que está saindo de cena e devolve a nova lista. Sessões guardadas do mesmo usuário que entrou
// (ou inválidas) são encerradas/descartadas; passando de maxParked, a mais antiga sai (e é encerrada).
func (s *Service) parkSession(r *http.Request, oldToken string, c Client, newUserID string) []string {
	parked := s.readParked(r)
	var keep []string
	for _, t := range parked {
		sess, err := s.Authenticate(r.Context(), t)
		if err != nil || sess.UserID == newUserID {
			s.revokeToken(r.Context(), t, c)
			continue
		}
		keep = append(keep, t)
	}
	if oldToken != "" {
		if sess, err := s.Authenticate(r.Context(), oldToken); err == nil && sess.UserID != newUserID && !sess.MFAPending() {
			keep = append(keep, oldToken)
		} else {
			s.revokeToken(r.Context(), oldToken, c)
		}
	}
	for len(keep) > maxParked {
		s.revokeToken(r.Context(), keep[0], c)
		keep = keep[1:]
	}
	return keep
}

func (s *Service) revokeToken(ctx context.Context, token string, c Client) {
	s.revokeReplaced(ctx, token, "", c)
}

type switchInput struct {
	Email string `json:"email"`
}

// handleSwitch troca para um perfil guardado neste navegador, sem pedir o código. 401 "no_profile" se não houver sessão guardada válida
// para aquele e-mail (aí o app pede o código normalmente).
func (s *Service) handleSwitch(w http.ResponseWriter, r *http.Request) {
	var in switchInput
	if !httpx.Decode(w, r, &in) {
		return
	}
	cur := MustFromContext(r.Context())
	email := strings.ToLower(strings.TrimSpace(in.Email))
	oldCookie, _ := r.Cookie(s.cfg.CookieName)
	var target string
	var targetSess *Session
	rest := []string{}
	for _, t := range s.readParked(r) {
		sess, err := s.Authenticate(r.Context(), t)
		if err != nil {
			continue // vencida ou revogada: some da lista
		}
		if target == "" && strings.EqualFold(sess.Email, email) && !sess.MFAPending() {
			target, targetSess = t, sess
			continue
		}
		rest = append(rest, t)
	}
	if target == "" {
		s.writeParked(w, rest)
		httpx.Error(w, http.StatusUnauthorized, "no_profile", "Este perfil precisa entrar de novo com o código do autenticador.")
		return
	}
	if oldCookie != nil && oldCookie.Value != "" && !cur.MFAPending() {
		rest = append(rest, oldCookie.Value)
	}
	s.writeParked(w, rest)
	s.setCookie(w, target)
	w.Header().Set("Clear-Site-Data", `"cache"`)
	httpx.JSON(w, http.StatusOK, s.me(targetSess))
}

// handleForgetProfile encerra a sessão guardada de um e-mail e a tira deste navegador.
func (s *Service) handleForgetProfile(w http.ResponseWriter, r *http.Request) {
	var in switchInput
	if !httpx.Decode(w, r, &in) {
		return
	}
	c := ClientFrom(r)
	var rest []string
	for _, t := range s.readParked(r) {
		sess, err := s.Authenticate(r.Context(), t)
		if err != nil {
			continue
		}
		if strings.EqualFold(sess.Email, strings.TrimSpace(in.Email)) {
			s.revokeToken(r.Context(), t, c)
			continue
		}
		rest = append(rest, t)
	}
	s.writeParked(w, rest)
	httpx.NoContent(w)
}

// handleParkedList: e-mails com sessão guardada válida neste navegador (a tela usa para saber quem troca sem código).
func (s *Service) handleParkedList(w http.ResponseWriter, r *http.Request) {
	out := []string{}
	for _, t := range s.readParked(r) {
		if sess, err := s.Authenticate(r.Context(), t); err == nil && !sess.MFAPending() {
			out = append(out, strings.ToLower(sess.Email))
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"emails": out})
}
