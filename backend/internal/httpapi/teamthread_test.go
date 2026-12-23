package httpapi

// Conversa da equipe dentro do atendimento: só quem enxerga a conversa participa, nada vai ao cliente, texto cifrado.

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func teamPath(convID string) string { return "/api/v1/conversations/" + convID + "/team" }

func teamSend(t *testing.T, c *client, convID, text string, extra map[string]any) map[string]any {
	t.Helper()
	body := map[string]any{"id": uuid.NewString(), "text": text}
	for k, v := range extra {
		body[k] = v
	}
	r := c.do("POST", teamPath(convID)+"/messages", body)
	expect(t, r, 201)
	return r.body
}

func TestTeamThreadAccessAndPrivacy(t *testing.T) {
	w := setupWorld(t)
	convID, phone := w.attended(t, "Cliente Time")

	expect(t, w.e.client().do("GET", teamPath(convID)+"/messages", nil), 401)

	m := teamSend(t, w.ana, convID, "Esse cliente quer parcelar. Posso aceitar?", nil)
	if m["authorName"] != "ana" || m["conversationId"] != convID {
		t.Fatalf("message not identified: %v", m)
	}
	// Quem enxerga a conversa (mesma equipe, administrador) lê e responde.
	r := w.ana2.do("GET", teamPath(convID)+"/messages", nil)
	expect(t, r, 200)
	if len(r.body["messages"].([]any)) != 1 {
		t.Fatalf("ana2 should see the thread: %v", r.body)
	}
	teamSend(t, w.admin, convID, "Pode, até 3x.", map[string]any{"replyTo": m["id"]})

	// Quem não enxerga a conversa não lê, não escreve e não sabe que ela existe.
	expect(t, w.bia.do("GET", teamPath(convID)+"/messages", nil), 404)
	expect(t, w.bia.do("POST", teamPath(convID)+"/messages", map[string]string{"text": "oi"}), 404)
	expect(t, w.bia.do("POST", teamPath(convID)+"/read", nil), 404)
	expect(t, w.bia.do("PATCH", "/api/v1/team-thread/messages/"+m["id"].(string), map[string]string{"text": "x"}), 404)
	expect(t, w.bia.do("DELETE", "/api/v1/team-thread/messages/"+m["id"].(string), nil), 404)

	// Nada disso aparece na conversa do cliente nem vai ao WhatsApp.
	msgs := w.admin.do("GET", "/api/v1/conversations/"+convID+"/messages", nil)
	expect(t, msgs, 200)
	for _, x := range msgs.body["messages"].([]any) {
		if strings.Contains(x.(map[string]any)["text"].(string), "parcelar") {
			t.Fatal("team message leaked into the customer thread")
		}
	}
	for _, sent := range w.e.wa.Sent() {
		if strings.Contains(sent.Text, "parcelar") || strings.Contains(sent.Text, "3x") {
			t.Fatalf("team message was sent to WhatsApp (%s)", phone)
		}
	}

	// Cifrado em repouso.
	var raw string
	if err := w.e.pool.QueryRow(context.Background(), `SELECT body FROM conversation_team_messages WHERE id = $1`, m["id"]).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(raw, "parcelar") || !strings.HasPrefix(raw, "chathm-enc1:") {
		t.Fatalf("team body not encrypted at rest: %q", raw)
	}
}

func TestTeamThreadMentionsUnreadAndModeration(t *testing.T) {
	w := setupWorld(t)
	convID, _ := w.attended(t, "Cliente Menção")
	anaWS, ana2WS, biaWS := w.ana.websocket(t), w.ana2.websocket(t), w.bia.websocket(t)
	eventually(t, "sockets", func() bool { return w.e.svcs.Hub.Count() == 3 })

	// A caixa de @menção só lista quem enxerga a conversa.
	pp := w.ana.do("GET", teamPath(convID)+"/people", nil)
	expect(t, pp, 200)
	for _, x := range pp.body["people"].([]any) {
		if x.(map[string]any)["id"] == w.users["bia"] {
			t.Fatal("people list includes someone who cannot see the conversation")
		}
	}
	expect(t, w.bia.do("GET", teamPath(convID)+"/people", nil), 404)

	// Mencionar quem não enxerga a conversa é recusado.
	bad := w.ana.do("POST", teamPath(convID)+"/messages", map[string]any{"id": uuid.NewString(), "text": "oi @bia", "mentions": []map[string]string{{"id": w.users["bia"], "name": "bia"}}})
	expect(t, bad, 422)

	mm := teamSend(t, w.ana, convID, "ei @ana2, olha isso", map[string]any{"mentions": []map[string]string{{"id": w.users["ana2"], "name": "ana2"}}})
	eventually(t, "realtime to viewers", func() bool {
		return anaWS.count("team.message.created") == 1 && ana2WS.count("team.message.created") == 1
	})
	if biaWS.count("team.message.created") != 0 {
		t.Fatal("team event leaked to someone who cannot see the conversation")
	}

	// Selo: 1 não lida mencionando ana2; a autora não tem selo; bia não vê nada.
	u := w.ana2.do("GET", "/api/v1/team-thread/unread", nil)
	expect(t, u, 200)
	list := u.body["unread"].([]any)
	if len(list) != 1 || list[0].(map[string]any)["conversationId"] != convID || list[0].(map[string]any)["unread"] != float64(1) || list[0].(map[string]any)["mentions"] != float64(1) {
		t.Fatalf("unread wrong: %v", u.body)
	}
	if l := w.ana.do("GET", "/api/v1/team-thread/unread", nil).body["unread"].([]any); len(l) != 0 {
		t.Fatalf("author has own message unread: %v", l)
	}
	if l := w.bia.do("GET", "/api/v1/team-thread/unread", nil).body["unread"].([]any); len(l) != 0 {
		t.Fatalf("outsider sees unread: %v", l)
	}
	read := w.ana2.do("POST", teamPath(convID)+"/read", nil)
	expect(t, read, 200)
	if read.body["unread"] != float64(0) {
		t.Fatalf("read did not clear: %v", read.body)
	}
	eventually(t, "read event", func() bool { return ana2WS.count("team.read") == 1 })
	if anaWS.count("team.read") != 0 {
		t.Fatal("read event leaked to another person")
	}

	// Editar: só a autora. Apagar: a autora, ou gestor/administrador (com auditoria, sem o texto).
	id := mm["id"].(string)
	expect(t, w.ana2.do("PATCH", "/api/v1/team-thread/messages/"+id, map[string]string{"text": "x"}), 403)
	ed := w.ana.do("PATCH", "/api/v1/team-thread/messages/"+id, map[string]any{"text": "ei, olha isso agora"})
	expect(t, ed, 200)
	if ed.body["editedAt"] == nil || ed.body["text"] != "ei, olha isso agora" {
		t.Fatalf("edit wrong: %v", ed.body)
	}
	expect(t, w.ana2.do("DELETE", "/api/v1/team-thread/messages/"+id, nil), 403)
	expect(t, w.admin.do("DELETE", "/api/v1/team-thread/messages/"+id, nil), 204)
	after := w.ana.do("GET", teamPath(convID)+"/messages", nil)
	expect(t, after, 200)
	got := after.body["messages"].([]any)[0].(map[string]any)
	if got["deleted"] != true || got["text"] != "" {
		t.Fatalf("deleted message still has content: %v", got)
	}
	var n int
	if err := w.e.pool.QueryRow(context.Background(), `SELECT count(*) FROM audit_logs WHERE action = 'internal_chat.message.moderate' AND target_id = $1`, id).Scan(&n); err != nil || n != 1 {
		t.Fatalf("moderation not audited: %d %v", n, err)
	}
}

func TestTeamThreadImages(t *testing.T) {
	w := setupWorld(t)
	convID, _ := w.attended(t, "Cliente Imagem")
	path := teamPath(convID) + "/messages"
	png := testPNG(300, 200)
	files := countFiles(t, w.e.storageDir)
	sentBefore := len(w.e.wa.Sent())

	// Imagem com legenda e menção; a legenda é cifrada como o texto.
	id := uuid.NewString()
	fields := map[string]string{"id": id, "text": "veja @ana2", "mentions": `[{"id":"` + w.users["ana2"] + `","name":"ana2"}]`}
	up := w.ana.upload(path, fields, "tabela.png", png)
	expect(t, up, 201)
	img, _ := up.body["image"].(map[string]any)
	if img == nil || img["width"] != float64(300) || img["height"] != float64(200) || up.body["text"] != "veja @ana2" || len(up.body["mentions"].([]any)) != 1 {
		t.Fatalf("image message wrong: %v", up.body)
	}
	// Repetir o mesmo envio não duplica a mensagem nem o arquivo.
	expect(t, w.ana.upload(path, fields, "tabela.png", png), 200)
	if n := countFiles(t, w.e.storageDir); n != files+1 {
		t.Fatalf("stored files: %d, want %d", n, files+1)
	}

	// Só quem enxerga a conversa abre o arquivo.
	url := img["url"].(string)
	status, h, data := w.ana2.raw(url)
	if status != 200 || h.Get("Content-Type") != "image/png" || h.Get("X-Content-Type-Options") != "nosniff" || len(data) != len(png) {
		t.Fatalf("image download wrong: %d %v (%d bytes)", status, h, len(data))
	}
	if s, _, _ := w.bia.raw(url); s != 404 {
		t.Fatalf("outsider opened the image: %d", s)
	}
	if s, _, _ := w.e.client().raw(url); s != 401 {
		t.Fatalf("anonymous opened the image: %d", s)
	}
	expect(t, w.bia.upload(path, nil, "x.png", png), 404)

	// Sem legenda vale; arquivo que não é imagem, ou nenhum, não.
	plain := w.ana.upload(path, map[string]string{"replyTo": id}, "outra.png", png)
	expect(t, plain, 201)
	if q := plain.body["quoted"].(map[string]any); q["image"] != true {
		t.Fatalf("quote does not say it is an image: %v", q)
	}
	expect(t, w.ana.upload(path, nil, "nota.pdf", []byte("%PDF-1.4 x")), 422)
	expect(t, w.ana.upload(path, map[string]string{"text": "oi"}, "", nil), 422)

	// A legenda pode ser editada até ficar vazia.
	expect(t, w.ana.do("PATCH", "/api/v1/team-thread/messages/"+id, map[string]any{"text": ""}), 200)

	// Nada disso vai ao cliente.
	if len(w.e.wa.Sent()) != sentBefore {
		t.Fatal("team image was sent to WhatsApp")
	}

	// Apagar remove o arquivo.
	expect(t, w.ana.do("DELETE", "/api/v1/team-thread/messages/"+id, nil), 204)
	if s, _, _ := w.ana.raw(url); s != 404 {
		t.Fatalf("deleted image still opens: %d", s)
	}
	if n := countFiles(t, w.e.storageDir); n != files+1 {
		t.Fatalf("deleted image still stored: %d files, want %d", n, files+1)
	}
}
