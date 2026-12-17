package automation

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/vyctinho77/chathm/backend/internal/conversations"
	"github.com/vyctinho77/chathm/backend/internal/media"
)

// Atendente autônomo: a IA age como um atendente. Sem categorias, sem aprovação, sem texto pronto, e pode responder
// a quem acabou de escrever. O que continua valendo, de propósito, e não depende da IA:
//   - chave mestra do administrador (desligada por padrão) e o "Pausar tudo";
//   - cliente que pediu PARAR e grupos não recebem;
//   - teto de velocidade, para o número do WhatsApp não ser bloqueado;
//   - tudo fica na conversa (com a marca de IA) e na auditoria.
const (
	attendPer10Min = 40
	attendPerDay   = 600
	attendMaxRunes = 1500
)

// AttendInput: ContactID já foi validado contra a visibilidade de quem pede.
type AttendInput struct {
	ContactID string
	// ConversationID: a conversa a que a IA responde. Obrigatória (ou implícita pela conversa aberta do contato) para token preso a uma raia.
	ConversationID string
	Text           string
	// Sources: as páginas que a IA consultou para responder (mostradas ao cliente no fim da mensagem).
	Sources []Source
	// File: imagem (JPEG, PNG, WebP) ou PDF opcional; o texto vira a legenda (até attendMaxCaption caracteres).
	File *AttendFile
}

// AttendFile: o arquivo como chegou; o tipo vem do conteúdo, não do nome.
type AttendFile struct {
	Data     []byte
	FileName string
}

// attendMaxCaption: o WhatsApp limita a legenda de uma mídia.
const attendMaxCaption = 1024

// MaxAttachment: o maior arquivo aceito (o mesmo limite dos anexos do app).
func (s *Service) MaxAttachment() int64 {
	if s.media == nil {
		return 0
	}
	return s.media.Max
}

// attendFile valida o arquivo do atendente: só imagem ou PDF, com as mesmas verificações dos anexos do app (tamanho, tipo pelo
// conteúdo, antivírus). Imagens grandes são reduzidas como no envio comum do WhatsApp.
func (s *Service) attendFile(ctx context.Context, f *AttendFile) (*media.Processed, error) {
	if s.media == nil {
		return nil, refuse("anexo", "O envio de arquivos não está disponível neste servidor.")
	}
	kind, name, ok := media.ImageOrPDF(f.Data, f.FileName)
	if !ok {
		return nil, refuse("anexo", "Só dá para enviar imagem (JPEG, PNG ou WebP) ou PDF.")
	}
	p, err := s.media.Process(ctx, kind, f.Data, name, false)
	var rej *media.RejectError
	switch {
	case errors.As(err, &rej):
		return nil, refuse("anexo", "%s", rej.Msg)
	case errors.Is(err, media.ErrUnavailable):
		return nil, refuse("anexo", "Não foi possível verificar o arquivo agora (antivírus indisponível). Tente de novo em instantes.")
	case err != nil:
		return nil, err
	}
	return &p, nil
}

type AttendResult struct {
	MessageID string `json:"messageId"`
	Status    string `json:"status"`
}

func (s *Service) attendOn(ctx context.Context) (bool, error) {
	var on bool
	err := s.db.QueryRow(ctx, `SELECT enabled AND allow_write AND allow_send AND allow_attend FROM ai_settings WHERE id`).Scan(&on)
	if err != nil {
		return false, nil
	}
	return on, nil
}

// attendRates: quantas mensagens o atendente autônomo mandou nos últimos 10 minutos e nas últimas 24 horas (para o teto de velocidade).
func (s *Service) attendRates(ctx context.Context) (recent, today int, err error) {
	err = s.db.QueryRow(ctx, `
		SELECT count(*) FILTER (WHERE sent_at > $1::timestamptz - interval '10 minutes'), count(*) FILTER (WHERE sent_at > $1::timestamptz - interval '24 hours')
		  FROM messages WHERE payload->>'aiMode' = 'attend'`, s.now()).Scan(&recent, &today)
	return recent, today, err
}

// SendAsAttendant envia agora, na hora, e devolve o resultado do envio.
func (s *Service) SendAsAttendant(ctx context.Context, a Actor, in AttendInput) (AttendResult, error) {
	on, err := s.attendOn(ctx)
	if err != nil {
		return AttendResult{}, err
	}
	if !on {
		return AttendResult{}, refuse("attend_off", "O atendente autônomo está desligado pelo administrador.")
	}
	st, err := s.Settings(ctx)
	if err != nil {
		return AttendResult{}, err
	}
	if st.Paused {
		return AttendResult{}, refuse("paused", "Os envios da IA estão pausados pelo administrador.")
	}
	text := strings.TrimSpace(in.Text)
	maxRunes := attendMaxRunes
	if in.File != nil {
		maxRunes = attendMaxCaption
	}
	if n := utf8.RuneCountInString(text); n == 0 || n > maxRunes {
		if in.File != nil {
			return AttendResult{}, refuse("text", "Com arquivo, o texto é a legenda: de 1 a %d caracteres.", maxRunes)
		}
		return AttendResult{}, refuse("text", "A mensagem deve ter de 1 a %d caracteres.", maxRunes)
	}
	if PersonalData(text) {
		return AttendResult{}, personalRefusal()
	}
	srcs, serr := normalizeSources(in.Sources)
	if serr != nil {
		return AttendResult{}, serr
	}
	in.Sources = srcs
	var optOut, group bool
	if err := s.db.QueryRow(ctx, `SELECT automation_opt_out_at IS NOT NULL, kind = 'group' FROM contacts WHERE id = $1`, in.ContactID).Scan(&optOut, &group); err != nil {
		return AttendResult{}, refuse("contact", "Contato não encontrado.")
	}
	if group {
		return AttendResult{}, refuse("group", "A IA não envia mensagens para grupos.")
	}
	if optOut {
		return AttendResult{}, refuse("opt_out", "Este cliente pediu para não receber mensagens automáticas (PARAR).")
	}
	recent, today, err := s.attendRates(ctx)
	if err != nil {
		return AttendResult{}, err
	}
	if recent >= attendPer10Min || today >= attendPerDay {
		return AttendResult{}, refuse("rate", "Limite de velocidade atingido (%d mensagens em 10 minutos, %d por dia) para proteger o número do WhatsApp. Tente de novo em alguns minutos.", attendPer10Min, attendPerDay)
	}
	var att *media.Processed
	if in.File != nil {
		if att, err = s.attendFile(ctx, in.File); err != nil {
			return AttendResult{}, err
		}
	}
	if a.Lane != "" {
		final, lerr := s.applyLane(ctx, a, in, text)
		if lerr != nil {
			return AttendResult{}, lerr
		}
		text = final // já com as fontes
	} else {
		if gerr := s.presenceGate(ctx, a, in); gerr != nil {
			return AttendResult{}, gerr
		}
		text = withSources(text, in.Sources)
	}
	if n := utf8.RuneCountInString(text); n > maxRunes {
		return AttendResult{}, refuse("text", "Com as fontes a mensagem passaria de %d caracteres; escreva menos ou cite menos fontes.", maxRunes)
	}
	msgID := uuid.NewString()
	msg, err := s.convs.SendAutomated(ctx, conversations.AutomatedSend{
		ID: msgID, ContactID: in.ContactID, Author: Author(st.Signature), Text: text, Att: att,
		Provider: a.Provider, App: a.App, Agent: a.Agent, Attend: true, ActorID: a.UserID, Lane: a.Lane,
	})
	var blocked *conversations.ErrAutomatedBlocked
	switch {
	case errors.As(err, &blocked):
		return AttendResult{}, refuse("blocked", "Não foi possível enviar: %s.", blocked.Reason)
	case errors.Is(err, conversations.ErrUnavailable):
		return AttendResult{}, refuse("whatsapp", "O WhatsApp do escritório está desconectado.")
	case msg != nil && err != nil: // a mensagem existe, mas o WhatsApp recusou
		return AttendResult{MessageID: msgID, Status: "falhou"}, nil
	case err != nil:
		return AttendResult{}, err
	}
	meta := map[string]any{"lane": a.Lane, "contactId": in.ContactID, "provider": a.Provider, "tokenId": a.TokenID, "length": utf8.RuneCountInString(text)}
	if att != nil {
		meta["attachment"], meta["mimeType"], meta["sizeBytes"] = string(att.Kind), att.MimeType, len(att.Data)
	}
	s.record(ctx, "automation.attend.send", msgID, meta)
	return AttendResult{MessageID: msgID, Status: "enviado"}, nil
}

// quietAfterHuman: sem raia, quanto tempo a IA espera depois que uma pessoa respondeu (política "respect").
const quietAfterHuman = 60 * time.Minute

// presenceGate vale para o agente SEM raia (a raia tem as próprias regras): o silêncio da equipe sempre vence; com a política
// "respect", a IA também não escreve com atendente na conversa. Conversa inexistente (a IA vai escrever primeiro) passa.
func (s *Service) presenceGate(ctx context.Context, a Actor, in AttendInput) error {
	f, err := s.laneFactsFor(ctx, in)
	if errors.Is(err, errNoOpenConversation) {
		return nil
	}
	if err != nil {
		return err
	}
	if f.Muted {
		return refuse("ia_silenciada", "A equipe silenciou a IA nesta conversa. Não escreva.")
	}
	if a.Presence == "respect" {
		if f.Assignee != "" {
			return refuse("humano_ativo", "Um atendente está com esta conversa. Este agente respeita a presença humana: não escreva aqui.")
		}
		if f.LastHumanOut != nil && f.Now.Sub(*f.LastHumanOut) < quietAfterHuman {
			return refuse("humano_ativo", "Um atendente respondeu há pouco nesta conversa. Aguarde antes de escrever.")
		}
	}
	return nil
}
