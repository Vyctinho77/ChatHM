package httpapi

// O texto das mensagens fica cifrado no banco e continua igual para quem usa o app (lista, histórico, citação, busca, edição).

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/vyctinho77/chathm/backend/internal/platform/secretbox"
)

func TestMessageBodiesAreEncryptedAtRest(t *testing.T) {
	w := setupWorld(t)
	const secret = "A senha do cofre é laranja-42"
	w.receive("Cliente Sigilo", secret)
	cid := mustConv(t, w.ana, "Cliente Sigilo")["id"].(string)
	rid := uuid.NewString()
	expect(t, w.send(w.ana, cid, "Resposta confidencial sobre o IRPF"), 201)
	_ = rid

	// No banco: nada legível, só o texto cifrado com a marca.
	rows, err := w.e.pool.Query(context.Background(), `SELECT body FROM messages WHERE conversation_id = $1`, cid)
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for rows.Next() {
		var body string
		if err := rows.Scan(&body); err != nil {
			t.Fatal(err)
		}
		n++
		if !strings.HasPrefix(body, "chathm-enc1:") || strings.Contains(body, "laranja") || strings.Contains(body, "IRPF") {
			t.Fatalf("texto da mensagem legível no banco: %q", body)
		}
	}
	rows.Close()
	if n != 2 {
		t.Fatalf("esperava 2 mensagens no banco, vieram %d", n)
	}

	// Para o app, tudo igual: histórico, última mensagem da lista e busca (sem acento).
	msgs := msgList(t, w.ana, cid)
	if msgs[0]["text"] != secret {
		t.Fatalf("histórico: %v", msgs[0])
	}
	if lm, _ := mustConv(t, w.ana, "Cliente Sigilo")["lastMessage"].(map[string]any); lm == nil || lm["text"] != "Resposta confidencial sobre o IRPF" {
		t.Fatalf("lastMessage: %v", lm)
	}
	r := w.ana.do("GET", "/api/v1/search?q=LARANJA", nil)
	expect(t, r, 200)
	hits := r.body["messages"].([]any)
	if len(hits) != 1 || !strings.Contains(hits[0].(map[string]any)["snippet"].(string), "laranja-42") {
		t.Fatalf("busca: %v", r.body)
	}

	// Citar e editar também passam pela cifra.
	rid2 := uuid.NewString()
	r = w.ana.do("POST", "/api/v1/conversations/"+cid+"/messages", map[string]any{"id": rid2, "text": "Entendido", "replyTo": msgs[0]["id"]})
	expect(t, r, 201)
	if q, _ := r.body["quoted"].(map[string]any); q == nil || q["text"] != secret {
		t.Fatalf("citação: %v", r.body["quoted"])
	}
	expect(t, w.ana.do("PATCH", "/api/v1/messages/"+r.body["id"].(string), map[string]any{"text": "Entendido, corrigido"}), 200)
	var stored string
	if err := w.e.pool.QueryRow(context.Background(), `SELECT body FROM messages WHERE id = $1`, r.body["id"]).Scan(&stored); err != nil || !strings.HasPrefix(stored, "chathm-enc1:") {
		t.Fatalf("edição gravada sem cifra: %q %v", stored, err)
	}
}

// Mensagens antigas (texto puro) são cifradas pelo preenchimento em lote, sem mudar o que o app mostra; e uma troca de chave recifra
// o que estava com a chave antiga.
func TestBackfillEncryptsLegacyBodiesAndRekeys(t *testing.T) {
	w := setupWorld(t)
	w.receive("Cliente Antigo", "mensagem nova")
	cid := mustConv(t, w.ana, "Cliente Antigo")["id"].(string)
	ctx := context.Background()
	// Uma mensagem de antes da cifra: texto puro direto no banco (inclusive um que começa como a marca, para não confundir).
	for i, txt := range []string{"texto antigo sobre o balanço", "chathm-enc1:isto é só texto de cliente"} {
		if _, err := w.e.pool.Exec(ctx, `
			INSERT INTO messages (conversation_id, chat_jid, external_id, direction, kind, body, payload, sender_name, status, sent_at)
			SELECT $1, chat_jid, 'legacy-'||$3::int, 'in', 'text', $2, '{}', 'Cliente Antigo', NULL, now() - interval '1 day'
			  FROM messages WHERE conversation_id = $1 LIMIT 1`, cid, txt, i); err != nil {
			t.Fatal(err)
		}
	}
	convs := w.e.svcs.Conversations
	n, err := convs.BackfillBodiesOnce(ctx)
	if err != nil || n != 1 {
		t.Fatalf("backfill cifrou %d (esperava 1; a que imita a marca fica como está): %v", n, err)
	}
	var plain int
	_ = w.e.pool.QueryRow(ctx, `SELECT count(*) FROM messages WHERE conversation_id = $1 AND body <> '' AND body NOT LIKE 'chathm-enc1:%'`, cid).Scan(&plain)
	// A segunda linha antiga imita a marca mas não é cifra: o prefixo a faz parecer cifrada, então precisa ficar como estava (não decifra).
	if plain != 0 {
		t.Fatalf("restaram %d mensagens em texto puro", plain)
	}
	// ...e ela continua aparecendo como o cliente escreveu, não em branco.
	lookalike := false
	for _, m := range msgList(t, w.ana, cid) {
		if m["text"] == "chathm-enc1:isto é só texto de cliente" {
			lookalike = true
		}
	}
	if !lookalike {
		t.Fatal("texto antigo que imita a marca sumiu da tela")
	}
	if n2, _ := convs.BackfillBodiesOnce(ctx); n2 != 0 {
		t.Fatalf("segunda rodada deveria não ter nada a fazer, fez %d", n2)
	}
	found := false
	for _, m := range msgList(t, w.ana, cid) {
		if m["text"] == "texto antigo sobre o balanço" {
			found = true
		}
	}
	if !found {
		t.Fatal("a mensagem antiga deixou de aparecer em texto claro depois de cifrada")
	}
}

func TestBackfillRekeysToNewestKey(t *testing.T) {
	w := setupWorld(t)
	w.receive("Cliente Chave", "oi")
	cid := mustConv(t, w.ana, "Cliente Chave")["id"].(string)
	ctx := context.Background()
	k := func() string { b := make([]byte, 32); _, _ = rand.Read(b); return base64.StdEncoding.EncodeToString(b) }
	k1, k2 := k(), k()
	oldBox, _ := secretbox.New(k1)
	ringBox, err := secretbox.NewRing("2:" + k2 + ",1:" + k1)
	if err != nil {
		t.Fatal(err)
	}
	// Uma mensagem cifrada com a chave antiga (id 1), como ficaria em produção antes da troca.
	sealed, _ := oldBox.SealText("sigilo da chave antiga", []byte("messages.body"))
	if _, err := w.e.pool.Exec(ctx, `UPDATE messages SET body = $2 WHERE conversation_id = $1`, cid, sealed); err != nil {
		t.Fatal(err)
	}
	w.e.svcs.Conversations.SetBox(ringBox)
	if n, err := w.e.svcs.Conversations.BackfillBodiesOnce(ctx); err != nil || n != 1 {
		t.Fatalf("recifrou %d: %v", n, err)
	}
	var stored string
	_ = w.e.pool.QueryRow(ctx, `SELECT body FROM messages WHERE conversation_id = $1`, cid).Scan(&stored)
	onlyNew, _ := secretbox.NewRing("2:" + k2) // só a chave nova: se abre, a chave antiga já pode ser aposentada
	if pt, err := onlyNew.OpenText(stored, []byte("messages.body")); err != nil || pt != "sigilo da chave antiga" {
		t.Fatalf("depois de recifrar, a chave nova deveria bastar: %q %v", pt, err)
	}
	if msgList(t, w.ana, cid)[0]["text"] != "sigilo da chave antiga" {
		t.Fatal("o app deve continuar mostrando o texto")
	}
}

func TestInternalChatBodiesAreEncryptedAtRest(t *testing.T) {
	w := setupWorld(t)
	m := chatSend(t, w.ana, "Combinado: reunião sigilosa às 15h")
	var stored string
	if err := w.e.pool.QueryRow(context.Background(), `SELECT body FROM internal_messages WHERE id = $1`, m["id"]).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(stored, "chathm-enc1:") || strings.Contains(stored, "sigilosa") {
		t.Fatalf("chat interno legível no banco: %q", stored)
	}
	got := w.bia.do("GET", chatPath+"/messages", nil)
	expect(t, got, 200)
	msgs := got.body["messages"].([]any)
	if len(msgs) == 0 || msgs[len(msgs)-1].(map[string]any)["text"] != "Combinado: reunião sigilosa às 15h" {
		t.Fatalf("a equipe deve ler o texto claro: %v", got.body)
	}
	edited := w.ana.do("PATCH", chatPath+"/messages/"+m["id"].(string), map[string]string{"text": "Reunião adiada"})
	expect(t, edited, 200)
	if edited.body["text"] != "Reunião adiada" {
		t.Fatalf("edição: %v", edited.body)
	}
}
