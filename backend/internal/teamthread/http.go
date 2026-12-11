package teamthread

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/vyctinho77/chathm/backend/internal/auth"
	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
)

type Handler struct{ svc *Service }

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func viewer(r *http.Request) Viewer {
	sess := auth.MustFromContext(r.Context())
	return Viewer{ID: sess.UserID, Admin: sess.IsAdmin(), Supervisor: sess.IsManager()}
}

// Routes: toda pessoa autenticada (com MFA concluído) que enxerga a conversa.
func (h *Handler) Routes(r chi.Router) {
	r.Get("/team-thread/unread", h.unread)
	r.Get("/conversations/{id}/team/messages", h.messages)
	r.Post("/conversations/{id}/team/messages", h.send)
	r.Post("/conversations/{id}/team/read", h.read)
	r.Get("/conversations/{id}/team/people", h.people)
	r.Patch("/team-thread/messages/{id}", h.edit)
	r.Delete("/team-thread/messages/{id}", h.delete)
}

func writeError(w http.ResponseWriter, r *http.Request, err error) {
	var fe httpx.FieldErrors
	switch {
	case errors.As(err, &fe):
		httpx.Validation(w, fe)
	case errors.Is(err, ErrNotFound):
		httpx.Error(w, http.StatusNotFound, "not_found", "Registro não encontrado.")
	case errors.Is(err, ErrForbidden):
		httpx.Error(w, http.StatusForbidden, "forbidden", "Só quem escreveu a mensagem (ou um gestor/administrador) pode fazer isso.")
	case errors.Is(err, ErrIDConflict):
		httpx.Error(w, http.StatusConflict, "id_conflict", "Identificador de mensagem já utilizado.")
	default:
		httpx.Internal(w, r, err)
	}
}

func (h *Handler) unread(w http.ResponseWriter, r *http.Request) {
	list, err := h.svc.UnreadByConversation(r.Context(), viewer(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"unread": list})
}

func (h *Handler) messages(w http.ResponseWriter, r *http.Request) {
	before, _ := strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	ms, hasMore, sm, err := h.svc.Messages(r.Context(), viewer(r), chi.URLParam(r, "id"), before, limit)
	if err != nil {
		writeError(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"messages": ms, "hasMore": hasMore, "summary": sm})
}

func (h *Handler) send(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ID       string    `json:"id"`
		Text     string    `json:"text"`
		ReplyTo  string    `json:"replyTo"`
		Mentions []Mention `json:"mentions"`
	}
	if !httpx.Decode(w, r, &body) {
		return
	}
	m, created, err := h.svc.Send(r.Context(), viewer(r), chi.URLParam(r, "id"), SendInput{ID: body.ID, Text: body.Text, ReplyTo: body.ReplyTo, Mentions: body.Mentions})
	if err != nil {
		writeError(w, r, err)
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	httpx.JSON(w, status, m)
}

func (h *Handler) read(w http.ResponseWriter, r *http.Request) {
	sm, err := h.svc.MarkRead(r.Context(), viewer(r), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, sm)
}

func (h *Handler) edit(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Text     string    `json:"text"`
		Mentions []Mention `json:"mentions"`
	}
	if !httpx.Decode(w, r, &in) {
		return
	}
	m, err := h.svc.Edit(r.Context(), viewer(r), chi.URLParam(r, "id"), in.Text, in.Mentions)
	if err != nil {
		writeError(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, m)
}

func (h *Handler) delete(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.Delete(r.Context(), viewer(r), chi.URLParam(r, "id")); err != nil {
		writeError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) people(w http.ResponseWriter, r *http.Request) {
	list, err := h.svc.People(r.Context(), viewer(r), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"people": list})
}
