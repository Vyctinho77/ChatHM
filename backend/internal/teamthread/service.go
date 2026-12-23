// Package teamthread é a "conversa da equipe" dentro de cada atendimento: mensagens só entre atendentes, presas a uma
// conversa de cliente. Quem enxerga é quem já enxerga a conversa; nada vai ao WhatsApp, ao MCP nem à IA; o texto é
// guardado cifrado, como o das demais mensagens.
package teamthread

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/vyctinho77/chathm/backend/internal/audit"
	"github.com/vyctinho77/chathm/backend/internal/conversations"
	"github.com/vyctinho77/chathm/backend/internal/media"
	"github.com/vyctinho77/chathm/backend/internal/platform/database"
	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
	"github.com/vyctinho77/chathm/backend/internal/platform/secretbox"
	"github.com/vyctinho77/chathm/backend/internal/realtime"
	"github.com/vyctinho77/chathm/backend/internal/storage"
)

var (
	ErrNotFound  = errors.New("teamthread: não encontrada")
	ErrForbidden = errors.New("teamthread: sem permissão")
	// ErrUnavailable: envio de imagens sem armazenamento configurado.
	ErrUnavailable = errors.New("teamthread: envio de imagens indisponível")
	ErrIDConflict  = errors.New("teamthread: identificador de mensagem em uso")
)

const (
	EventMessageCreated = "team.message.created"
	EventMessageUpdated = "team.message.updated" // edição e exclusão
	EventRead           = "team.read"            // só para as abas da própria pessoa

	maxTextRunes  = 4000
	maxMentions   = 20
	maxQuoteRunes = 200
	editWindow    = 24 * time.Hour
	defaultPage   = 50
	maxPage       = 100
)

// aadBody liga o texto cifrado a esta tabela e coluna (veja conversations/bodycrypt.go).
var aadBody = []byte("conversation_team_messages.body")

type Publisher interface {
	Publish(typ string, data any, filter realtime.Filter)
}

type Viewer struct {
	ID         string
	Admin      bool
	Supervisor bool
}

func (v Viewer) canModerate() bool { return v.Admin || v.Supervisor }
func (v Viewer) conv() conversations.Viewer {
	return conversations.Viewer{ID: v.ID, Admin: v.Admin, Supervisor: v.Supervisor}
}

type Service struct {
	db    *pgxpool.Pool
	pub   Publisher
	convs *conversations.Service
	box   *secretbox.Box
	store storage.Store  // imagens; nil = indisponível
	media *media.Service // idem
}

func NewService(db *pgxpool.Pool, pub Publisher, convs *conversations.Service) *Service {
	return &Service{db: db, pub: pub, convs: convs}
}

// SetBox liga a cifra do texto (AES-256-GCM). Sem ela, grava e lê em claro.
func (s *Service) SetBox(b *secretbox.Box) { s.box = b }

// SetMedia liga o armazenamento privado e o processamento de imagens.
func (s *Service) SetMedia(st storage.Store, m *media.Service) { s.store, s.media = st, m }

func (s *Service) seal(v string) (string, error) {
	if s.box == nil {
		return v, nil
	}
	return s.box.SealText(v, aadBody)
}

func (s *Service) open(v string) string {
	if s.box == nil || !secretbox.IsSealedText(v) {
		return v
	}
	pt, err := s.box.OpenText(v, aadBody)
	if err != nil {
		slog.Error("não foi possível decifrar uma mensagem da conversa da equipe", "err", err)
		return v
	}
	return pt
}

type Message map[string]any

// Summary é o estado de leitura de quem pergunta numa conversa.
type Summary struct {
	Unread      int   `json:"unread"`
	Mentions    int   `json:"mentions"` // não lidas que mencionam a pessoa
	LastReadSeq int64 `json:"lastReadSeq"`
	LastSeq     int64 `json:"lastSeq"`
}

const messageCols = `m.id, m.conversation_id, m.seq, m.body, m.created_at, m.edited_at, m.deleted_at,
	m.author_id, u.name, u.role, u.is_active,
	q.id, q.body, q.deleted_at, qu.name,
	a.id::text, a.width, a.height, EXISTS (SELECT 1 FROM conversation_team_attachments qa WHERE qa.message_id = q.id),
	(SELECT coalesce(json_agg(json_build_object('id', mn.user_id, 'name', mu.name)), '[]'::json)
	   FROM conversation_team_mentions mn JOIN users mu ON mu.id = mn.user_id WHERE mn.message_id = m.id)`

const messageFrom = `
	FROM conversation_team_messages m
	JOIN users u ON u.id = m.author_id
	LEFT JOIN conversation_team_messages q ON q.id = m.quoted_id
	LEFT JOIN users qu ON qu.id = q.author_id
	LEFT JOIN conversation_team_attachments a ON a.message_id = m.id`

func (s *Service) scan(row pgx.Row) (Message, error) {
	var (
		id, convID, body, authorID, authorName, authorRole string
		seq                                                int64
		createdAt                                          time.Time
		editedAt, deletedAt, qDeletedAt                    *time.Time
		active                                             bool
		qID, qBody, qAuthor                                *string
		attID                                              *string
		width, height                                      *int
		qImage                                             bool
		mentions                                           []byte
	)
	if err := row.Scan(&id, &convID, &seq, &body, &createdAt, &editedAt, &deletedAt,
		&authorID, &authorName, &authorRole, &active, &qID, &qBody, &qDeletedAt, &qAuthor,
		&attID, &width, &height, &qImage, &mentions); err != nil {
		return nil, err
	}
	m := Message{"id": id, "conversationId": convID, "seq": seq, "sentAt": createdAt.UTC().Format(time.RFC3339Nano),
		"authorId": authorID, "authorName": authorName, "authorRole": authorRole, "authorActive": active}
	if deletedAt != nil {
		m["deleted"], m["text"] = true, ""
		return m, nil
	}
	m["text"] = s.open(body)
	if attID != nil {
		m["image"] = map[string]any{"url": "/api/v1/team-thread/attachments/" + *attID, "width": *width, "height": *height}
	}
	if editedAt != nil {
		m["editedAt"] = editedAt.UTC().Format(time.RFC3339Nano)
	}
	var ms []map[string]any
	if json.Unmarshal(mentions, &ms) == nil && len(ms) > 0 {
		m["mentions"] = ms
	}
	if qID != nil {
		q := map[string]any{"id": *qID}
		if qDeletedAt != nil {
			q["deleted"] = true
		} else {
			text := ""
			if qBody != nil {
				text = s.open(*qBody)
			}
			if r := []rune(text); len(r) > maxQuoteRunes {
				text = string(r[:maxQuoteRunes]) + "…"
			}
			q["text"] = text
			if qImage {
				q["image"] = true
			}
			if qAuthor != nil {
				q["author"] = *qAuthor
			}
		}
		m["quoted"] = q
	}
	return m, nil
}

func (s *Service) one(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, id string) (Message, error) {
	m, err := s.scan(q.QueryRow(ctx, `SELECT `+messageCols+messageFrom+` WHERE m.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return m, err
}

func (s *Service) access(ctx context.Context, v Viewer, convID string) error {
	if err := s.convs.CanView(ctx, v.conv(), convID); err != nil {
		if errors.Is(err, conversations.ErrNotFound) {
			return ErrNotFound
		}
		return err
	}
	return nil
}

// Summary: quantas mensagens de outras pessoas a pessoa ainda não leu nesta conversa.
func (s *Service) Summary(ctx context.Context, v Viewer, convID string) (Summary, error) {
	var sm Summary
	err := s.db.QueryRow(ctx, `
		SELECT coalesce((SELECT last_read_seq FROM conversation_team_reads WHERE conversation_id = $1 AND user_id = $2), 0),
		       coalesce((SELECT max(seq) FROM conversation_team_messages WHERE conversation_id = $1), 0)`, convID, v.ID).Scan(&sm.LastReadSeq, &sm.LastSeq)
	if err != nil {
		return sm, err
	}
	err = s.db.QueryRow(ctx, `
		SELECT count(*), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM conversation_team_mentions mn WHERE mn.message_id = m.id AND mn.user_id = $2))
		  FROM conversation_team_messages m
		 WHERE m.conversation_id = $1 AND m.deleted_at IS NULL AND m.author_id <> $2 AND m.seq > $3`, convID, v.ID, sm.LastReadSeq).Scan(&sm.Unread, &sm.Mentions)
	return sm, err
}

// UnreadByConversation: o selo da lista de conversas, só das que a pessoa enxerga e têm algo não lido.
type Unread struct {
	ConversationID string `json:"conversationId"`
	Unread         int    `json:"unread"`
	Mentions       int    `json:"mentions"`
}

func (s *Service) UnreadByConversation(ctx context.Context, v Viewer) ([]Unread, error) {
	rows, err := s.db.Query(ctx, `
		SELECT m.conversation_id::text, count(*),
		       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM conversation_team_mentions mn WHERE mn.message_id = m.id AND mn.user_id = $1::uuid))
		  FROM conversation_team_messages m
		  JOIN conversations c ON c.id = m.conversation_id
		  LEFT JOIN segments s ON s.id = c.segment_id
		  LEFT JOIN conversation_team_reads rd ON rd.conversation_id = m.conversation_id AND rd.user_id = $1::uuid
		 WHERE m.deleted_at IS NULL AND m.author_id <> $1::uuid AND m.seq > coalesce(rd.last_read_seq, 0)
		   AND `+conversations.VisibleSQL("$1::uuid", "$2::boolean")+`
		 GROUP BY m.conversation_id`, v.ID, v.Admin)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Unread{}
	for rows.Next() {
		var u Unread
		if err := rows.Scan(&u.ConversationID, &u.Unread, &u.Mentions); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// Messages: até `limit` mensagens em ordem cronológica (as mais recentes, ou as anteriores a `before`, um seq).
func (s *Service) Messages(ctx context.Context, v Viewer, convID string, before int64, limit int) ([]Message, bool, Summary, error) {
	if err := s.access(ctx, v, convID); err != nil {
		return nil, false, Summary{}, err
	}
	if limit <= 0 {
		limit = defaultPage
	}
	if limit > maxPage {
		limit = maxPage
	}
	rows, err := s.db.Query(ctx, `SELECT `+messageCols+messageFrom+`
		 WHERE m.conversation_id = $1 AND ($2 <= 0 OR m.seq < $2) ORDER BY m.seq DESC LIMIT $3`, convID, before, limit+1)
	if err != nil {
		return nil, false, Summary{}, err
	}
	defer rows.Close()
	var desc []Message
	for rows.Next() {
		m, err := s.scan(rows)
		if err != nil {
			return nil, false, Summary{}, err
		}
		desc = append(desc, m)
	}
	if err := rows.Err(); err != nil {
		return nil, false, Summary{}, err
	}
	hasMore := len(desc) > limit
	if hasMore {
		desc = desc[:limit]
	}
	out := make([]Message, len(desc))
	for i, m := range desc {
		out[len(desc)-1-i] = m
	}
	sm, err := s.Summary(ctx, v, convID)
	return out, hasMore, sm, err
}

type Mention struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type SendInput struct {
	ID       string // opcional; torna o envio idempotente
	Text     string
	ReplyTo  string
	Mentions []Mention
	Image    *media.Processed // opcional, já validada; o texto vira a legenda e pode ficar vazio
}

// resolveMentions: cada menção precisa ser de uma pessoa ativa que enxerga a conversa, com o nome atual, escrito como @Nome.
func (s *Service) resolveMentions(ctx context.Context, convID, authorID, body string, in []Mention) ([]Mention, error) {
	bad := httpx.FieldErrors{"mentions": "Uma das pessoas mencionadas mudou de nome, foi desativada ou não enxerga esta conversa. Escreva a menção de novo."}
	if len(in) > maxMentions {
		return nil, httpx.FieldErrors{"mentions": fmt.Sprintf("Mencione até %d pessoas por mensagem.", maxMentions)}
	}
	seen := map[string]bool{}
	var out []Mention
	for _, m := range in {
		if !httpx.ValidUUID(m.ID) {
			return nil, bad
		}
		if m.ID == authorID || seen[m.ID] {
			continue
		}
		if m.Name == "" || !strings.Contains(body, "@"+m.Name) {
			return nil, bad
		}
		seen[m.ID] = true
		out = append(out, m)
	}
	if len(out) == 0 {
		return nil, nil
	}
	visible, err := s.convs.VisibleUserIDs(ctx, convID)
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(out))
	for _, m := range out {
		if _, ok := visible[m.ID]; !ok {
			return nil, bad
		}
		ids = append(ids, m.ID)
	}
	rows, err := s.db.Query(ctx, `SELECT id::text, name FROM users WHERE id = ANY($1::uuid[]) AND is_active`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	names := map[string]string{}
	for rows.Next() {
		var id, name string
		if err := rows.Scan(&id, &name); err != nil {
			return nil, err
		}
		names[id] = name
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for _, m := range out {
		if names[m.ID] != m.Name {
			return nil, bad
		}
	}
	return out, nil
}

func (s *Service) filter(ctx context.Context, convID string) realtime.Filter {
	f, err := s.convs.VisibleFilter(ctx, convID)
	if err != nil {
		slog.Error("conversa da equipe: não foi possível saber quem enxerga a conversa", "err", err)
		return func(*realtime.Client) bool { return false } // na dúvida, não manda a ninguém
	}
	return f
}

// Send grava e distribui uma mensagem. created=false quando repete um envio anterior (idempotente).
func (s *Service) Send(ctx context.Context, v Viewer, convID string, in SendInput) (Message, bool, error) {
	if err := s.access(ctx, v, convID); err != nil {
		return nil, false, err
	}
	text := strings.TrimSpace(in.Text)
	if in.Image != nil && s.store == nil {
		return nil, false, ErrUnavailable
	}
	if (text == "" && in.Image == nil) || utf8.RuneCountInString(text) > maxTextRunes {
		return nil, false, httpx.FieldErrors{"text": fmt.Sprintf("Digite uma mensagem de até %d caracteres.", maxTextRunes)}
	}
	mentions, err := s.resolveMentions(ctx, convID, v.ID, text, in.Mentions)
	if err != nil {
		return nil, false, err
	}
	msgID := in.ID
	if msgID == "" {
		msgID = uuid.NewString()
	} else if !httpx.ValidUUID(msgID) {
		return nil, false, httpx.FieldErrors{"id": "Identificador inválido."}
	}
	sealed, err := s.seal(text)
	if err != nil {
		return nil, false, err
	}
	attID := uuid.NewString()
	attKey := "team/" + attID
	orphan := false
	if in.Image != nil {
		// O arquivo vai antes da transação; se a mensagem não nascer, é apagado abaixo.
		if err := s.store.Put(ctx, attKey, in.Image.Data); err != nil {
			return nil, false, err
		}
		orphan = true
		defer func() {
			if orphan {
				_ = s.store.Delete(context.WithoutCancel(ctx), attKey)
			}
		}()
	}
	created := true
	err = database.InTx(ctx, s.db, func(tx pgx.Tx) error {
		var existing string
		switch err := tx.QueryRow(ctx, `SELECT author_id::text FROM conversation_team_messages WHERE id = $1 AND conversation_id = $2`, msgID, convID).Scan(&existing); {
		case err == nil:
			if existing != v.ID {
				return ErrIDConflict
			}
			created = false
			return nil
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		}
		var quoted any
		if in.ReplyTo != "" {
			if !httpx.ValidUUID(in.ReplyTo) {
				return httpx.FieldErrors{"replyTo": "Mensagem citada inválida."}
			}
			var ok bool
			if err := tx.QueryRow(ctx, `SELECT true FROM conversation_team_messages WHERE id = $1 AND conversation_id = $2`, in.ReplyTo, convID).Scan(&ok); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return httpx.FieldErrors{"replyTo": "A mensagem citada não existe nesta conversa."}
				}
				return err
			}
			quoted = in.ReplyTo
		}
		if _, err := tx.Exec(ctx, `INSERT INTO conversation_team_messages (id, conversation_id, author_id, body, quoted_id) VALUES ($1, $2, $3, $4, $5)`,
			msgID, convID, v.ID, sealed, quoted); err != nil {
			return err
		}
		if in.Image != nil {
			sum := sha256.Sum256(in.Image.Data)
			if _, err := tx.Exec(ctx, `
				INSERT INTO conversation_team_attachments (id, message_id, storage_key, mime_type, size_bytes, width, height, sha256, file_name, scan_status)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
				attID, msgID, attKey, in.Image.MimeType, len(in.Image.Data), in.Image.Width, in.Image.Height, hex.EncodeToString(sum[:]), in.Image.FileName, in.Image.ScanStatus); err != nil {
				return err
			}
		}
		for _, m := range mentions {
			if _, err := tx.Exec(ctx, `INSERT INTO conversation_team_mentions (message_id, user_id) VALUES ($1, $2)`, msgID, m.ID); err != nil {
				return err
			}
		}
		// Quem escreve já leu o que escreveu.
		_, err := tx.Exec(ctx, `
			INSERT INTO conversation_team_reads (conversation_id, user_id, last_read_seq)
			VALUES ($1, $2, (SELECT max(seq) FROM conversation_team_messages WHERE id = $3))
			ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_read_seq = greatest(conversation_team_reads.last_read_seq, EXCLUDED.last_read_seq), updated_at = now()`,
			convID, v.ID, msgID)
		return err
	})
	if err != nil {
		return nil, false, err
	}
	if created {
		orphan = false // a mensagem existe: o arquivo fica
	}
	m, err := s.one(ctx, s.db, msgID)
	if err != nil {
		return nil, false, err
	}
	if created && s.pub != nil {
		s.pub.Publish(EventMessageCreated, m, s.filter(ctx, convID))
	}
	return m, created, nil
}

func (s *Service) load(ctx context.Context, v Viewer, id string) (convID, author string, createdAt time.Time, deletedAt *time.Time, err error) {
	if !httpx.ValidUUID(id) {
		return "", "", time.Time{}, nil, ErrNotFound
	}
	err = s.db.QueryRow(ctx, `SELECT conversation_id::text, author_id::text, created_at, deleted_at FROM conversation_team_messages WHERE id = $1`, id).
		Scan(&convID, &author, &createdAt, &deletedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", time.Time{}, nil, ErrNotFound
	}
	if err != nil {
		return
	}
	err = s.access(ctx, v, convID)
	return
}

// Edit: só a autora, só até 24 horas depois do envio.
func (s *Service) Edit(ctx context.Context, v Viewer, id, text string, mentions []Mention) (Message, error) {
	convID, author, createdAt, deletedAt, err := s.load(ctx, v, id)
	if err != nil {
		return nil, err
	}
	if author != v.ID {
		return nil, ErrForbidden
	}
	if deletedAt != nil {
		return nil, ErrNotFound
	}
	if time.Since(createdAt) > editWindow {
		return nil, httpx.FieldErrors{"text": "Só dá para editar uma mensagem até 24 horas depois do envio."}
	}
	text = strings.TrimSpace(text)
	var hasImage bool // a legenda de uma imagem pode ficar vazia
	if err := s.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM conversation_team_attachments WHERE message_id = $1)`, id).Scan(&hasImage); err != nil {
		return nil, err
	}
	if (text == "" && !hasImage) || utf8.RuneCountInString(text) > maxTextRunes {
		return nil, httpx.FieldErrors{"text": fmt.Sprintf("Digite uma mensagem de até %d caracteres.", maxTextRunes)}
	}
	ms, err := s.resolveMentions(ctx, convID, v.ID, text, mentions)
	if err != nil {
		return nil, err
	}
	sealed, err := s.seal(text)
	if err != nil {
		return nil, err
	}
	if err := database.InTx(ctx, s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE conversation_team_messages SET body = $2, edited_at = now() WHERE id = $1 AND deleted_at IS NULL`, id, sealed); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM conversation_team_mentions WHERE message_id = $1`, id); err != nil {
			return err
		}
		for _, m := range ms {
			if _, err := tx.Exec(ctx, `INSERT INTO conversation_team_mentions (message_id, user_id) VALUES ($1, $2)`, id, m.ID); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return nil, err
	}
	m, err := s.one(ctx, s.db, id)
	if err == nil && s.pub != nil {
		s.pub.Publish(EventMessageUpdated, m, s.filter(ctx, convID))
	}
	return m, err
}

// Delete: a autora apaga a própria; gestor e administrador apagam a de qualquer pessoa (fica na auditoria, sem o texto).
func (s *Service) Delete(ctx context.Context, v Viewer, id string) error {
	convID, author, _, deletedAt, err := s.load(ctx, v, id)
	if err != nil {
		return err
	}
	if author != v.ID && !v.canModerate() {
		return ErrForbidden
	}
	if deletedAt != nil {
		return nil
	}
	var attKey *string
	if err := database.InTx(ctx, s.db, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `DELETE FROM conversation_team_attachments WHERE message_id = $1 RETURNING storage_key`, id).Scan(&attKey); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE conversation_team_messages SET deleted_at = now(), deleted_by = $2, body = '' WHERE id = $1`, id, v.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM conversation_team_mentions WHERE message_id = $1`, id); err != nil {
			return err
		}
		if author != v.ID {
			return audit.Record(ctx, tx, audit.Entry{ActorID: v.ID, Action: audit.InternalMessageModerate, TargetType: "team_message", TargetID: id,
				Metadata: map[string]any{"authorId": author, "conversationId": convID}})
		}
		return nil
	}); err != nil {
		return err
	}
	if attKey != nil && s.store != nil {
		if err := s.store.Delete(context.WithoutCancel(ctx), *attKey); err != nil {
			slog.Warn("conversa da equipe: imagem apagada continua no armazenamento", "err", err)
		}
	}
	if m, err := s.one(ctx, s.db, id); err == nil && s.pub != nil {
		s.pub.Publish(EventMessageUpdated, m, s.filter(ctx, convID))
	}
	return nil
}

// ImageFile é o arquivo de uma imagem da conversa da equipe.
type ImageFile struct {
	Data                       []byte
	MimeType, FileName, SHA256 string
}

// Image devolve o arquivo a quem enxerga a conversa agora; de mensagem apagada, não.
func (s *Service) Image(ctx context.Context, v Viewer, id string) (ImageFile, error) {
	if !httpx.ValidUUID(id) || s.store == nil {
		return ImageFile{}, ErrNotFound
	}
	var f ImageFile
	var convID, key string
	err := s.db.QueryRow(ctx, `
		SELECT m.conversation_id::text, a.storage_key, a.mime_type, a.file_name, a.sha256
		  FROM conversation_team_attachments a JOIN conversation_team_messages m ON m.id = a.message_id
		 WHERE a.id = $1 AND m.deleted_at IS NULL`, id).Scan(&convID, &key, &f.MimeType, &f.FileName, &f.SHA256)
	if errors.Is(err, pgx.ErrNoRows) {
		return ImageFile{}, ErrNotFound
	}
	if err != nil {
		return ImageFile{}, err
	}
	if err := s.access(ctx, v, convID); err != nil {
		return ImageFile{}, err
	}
	f.Data, err = s.store.Get(ctx, key)
	if errors.Is(err, storage.ErrNotFound) {
		return ImageFile{}, ErrNotFound
	}
	return f, err
}

// MarkRead marca tudo o que existe agora na conversa como lido e avisa as outras abas da própria pessoa.
func (s *Service) MarkRead(ctx context.Context, v Viewer, convID string) (Summary, error) {
	if err := s.access(ctx, v, convID); err != nil {
		return Summary{}, err
	}
	if _, err := s.db.Exec(ctx, `
		INSERT INTO conversation_team_reads (conversation_id, user_id, last_read_seq)
		VALUES ($1, $2, (SELECT coalesce(max(seq), 0) FROM conversation_team_messages WHERE conversation_id = $1))
		ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_read_seq = greatest(conversation_team_reads.last_read_seq, EXCLUDED.last_read_seq), updated_at = now()`,
		convID, v.ID); err != nil {
		return Summary{}, err
	}
	sm, err := s.Summary(ctx, v, convID)
	if err == nil && s.pub != nil {
		uid := v.ID
		s.pub.Publish(EventRead, map[string]any{"conversationId": convID, "unread": sm.Unread, "mentions": sm.Mentions, "lastReadSeq": sm.LastReadSeq},
			func(c *realtime.Client) bool { return c.UserID == uid })
	}
	return sm, err
}

// Person é alguém que pode participar da conversa da equipe (enxerga a conversa).
type Person struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Role string `json:"role"`
}

// People lista quem enxerga a conversa, para a caixa de @menção.
func (s *Service) People(ctx context.Context, v Viewer, convID string) ([]Person, error) {
	if err := s.access(ctx, v, convID); err != nil {
		return nil, err
	}
	visible, err := s.convs.VisibleUserIDs(ctx, convID)
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(visible))
	for id := range visible {
		ids = append(ids, id)
	}
	rows, err := s.db.Query(ctx, `SELECT id::text, name, role FROM users WHERE id = ANY($1::uuid[]) AND is_active ORDER BY name`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Person{}
	for rows.Next() {
		var p Person
		if err := rows.Scan(&p.ID, &p.Name, &p.Role); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}
