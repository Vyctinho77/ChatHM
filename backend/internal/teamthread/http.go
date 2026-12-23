package teamthread

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/vyctinho77/chathm/backend/internal/auth"
	"github.com/vyctinho77/chathm/backend/internal/media"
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
	r.Get("/team-thread/attachments/{id}", h.image)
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
	case errors.Is(err, ErrUnavailable):
		httpx.Error(w, http.StatusServiceUnavailable, "media_unavailable", "O envio de imagens não está disponível.")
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

// send: 201 mensagem nova; 200 repetição. Texto em JSON; imagem em multipart/form-data
// (id, text = legenda, replyTo, mentions em JSON e "file").
func (h *Handler) send(w http.ResponseWriter, r *http.Request) {
	v, convID := viewer(r), chi.URLParam(r, "id")
	var in SendInput
	if mt, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mt == "multipart/form-data" {
		// Antes de ler (e verificar) o arquivo: quem não enxerga a conversa não envia nada.
		if err := h.svc.access(r.Context(), v, convID); err != nil {
			writeError(w, r, err)
			return
		}
		var ok bool
		if in, ok = h.readUpload(w, r); !ok {
			return
		}
	} else {
		var body struct {
			ID       string    `json:"id"`
			Text     string    `json:"text"`
			ReplyTo  string    `json:"replyTo"`
			Mentions []Mention `json:"mentions"`
		}
		if !httpx.Decode(w, r, &body) {
			return
		}
		in = SendInput{ID: body.ID, Text: body.Text, ReplyTo: body.ReplyTo, Mentions: body.Mentions}
	}
	m, created, err := h.svc.Send(r.Context(), v, convID, in)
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

func (h *Handler) readUpload(w http.ResponseWriter, r *http.Request) (SendInput, bool) {
	if h.svc.media == nil || h.svc.store == nil {
		writeError(w, r, ErrUnavailable)
		return SendInput{}, false
	}
	limit := h.svc.media.Max
	r.Body = http.MaxBytesReader(w, r.Body, limit+(1<<20))
	fail := func(err error) (SendInput, bool) {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			httpx.Error(w, http.StatusRequestEntityTooLarge, "attachment_too_large", fmt.Sprintf("A imagem passa do limite de %d MB.", limit>>20))
		} else {
			httpx.Error(w, http.StatusBadRequest, "invalid_multipart", "Envio inválido.")
		}
		return SendInput{}, false
	}
	mr, err := r.MultipartReader()
	if err != nil {
		return fail(err)
	}
	var (
		in       SendInput
		data     []byte
		fileName string
	)
	for {
		part, err := mr.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return fail(err)
		}
		if part.FormName() == "file" {
			fileName = part.FileName()
			if data, err = io.ReadAll(io.LimitReader(part, limit+1)); err != nil {
				return fail(err)
			}
			continue
		}
		val, err := io.ReadAll(io.LimitReader(part, 64<<10))
		if err != nil {
			return fail(err)
		}
		switch part.FormName() {
		case "id":
			in.ID = string(val)
		case "text":
			in.Text = string(val)
		case "replyTo":
			in.ReplyTo = string(val)
		case "mentions":
			if err := json.Unmarshal(val, &in.Mentions); err != nil {
				return fail(err)
			}
		}
	}
	if len(data) == 0 {
		httpx.Validation(w, httpx.FieldErrors{"file": "Escolha uma imagem."})
		return SendInput{}, false
	}
	p, err := h.svc.media.Process(r.Context(), media.Image, data, fileName, false)
	if err != nil {
		var rej *media.RejectError
		switch {
		case errors.As(err, &rej):
			httpx.Validation(w, httpx.FieldErrors{"file": rej.Msg})
		case errors.Is(err, media.ErrUnavailable):
			httpx.Error(w, http.StatusServiceUnavailable, "media_unavailable", "Não foi possível processar a imagem agora. Tente novamente em instantes.")
		default:
			httpx.Internal(w, r, err)
		}
		return SendInput{}, false
	}
	in.Image = &p
	return in, true
}

// image entrega o arquivo. Sem URL pública: sessão e acesso à conversa são conferidos a cada pedido.
func (h *Handler) image(w http.ResponseWriter, r *http.Request) {
	f, err := h.svc.Image(r.Context(), viewer(r), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	hd := w.Header()
	hd.Set("X-Content-Type-Options", "nosniff")
	hd.Set("Content-Security-Policy", "sandbox; default-src 'none'")
	hd.Set("Content-Type", f.MimeType)
	hd.Set("Cache-Control", "private, max-age=86400")
	hd.Set("Vary", "Cookie")
	hd.Set("ETag", `"`+f.SHA256+`"`)
	hd.Set("Content-Disposition", mime.FormatMediaType("inline", map[string]string{"filename": media.CleanFileName(f.FileName)}))
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(f.Data))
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
