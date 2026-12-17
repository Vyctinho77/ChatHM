package httpapi

import (
	"encoding/base64"
	"strings"
	"testing"
)

func attendWorld(t *testing.T) (*world, string) {
	t.Helper()
	w := setupWorld(t)
	set := func(attend bool) {
		expect(t, w.admin.do("PUT", "/api/v1/ai/settings", map[string]any{"enabled": true, "maskDocuments": true, "allowWrite": true, "allowSend": true, "allowAutomation": false, "allowAttend": attend}), 200)
	}
	// Desligado por padrão: ninguém cria o token.
	set(false)
	expect(t, w.admin.do("POST", "/api/v1/ai/tokens", map[string]any{"name": "x", "scopes": []string{"attend"}, "provider": "grok"}), 422)
	set(true)
	// Só administrador cria; precisa informar o provedor.
	expect(t, w.ana.do("POST", "/api/v1/ai/tokens", map[string]any{"name": "x", "scopes": []string{"attend"}, "provider": "grok"}), 403)
	expect(t, w.admin.do("POST", "/api/v1/ai/tokens", map[string]any{"name": "x", "scopes": []string{"attend"}}), 422)
	r := w.admin.do("POST", "/api/v1/ai/tokens", map[string]any{"name": "Grok atendente", "scopes": []string{"attend"}, "provider": "grok"})
	expect(t, r, 201)
	if info, _ := r.body["info"].(map[string]any); info["presence"] != "respect" {
		t.Fatalf("token novo nasce respeitando a presença humana: %v", r.body["info"])
	}
	return w, r.body["token"].(string)
}

// attendCoexist: o token passa a coexistir com atendente (como os tokens que já existiam antes da política).
func attendCoexist(t *testing.T, w *world) {
	t.Helper()
	list := w.admin.do("GET", "/api/v1/ai/tokens?all=1", nil)
	expect(t, list, 200)
	for _, x := range list.body["tokens"].([]any) {
		tk := x.(map[string]any)
		if tk["name"] == "Grok atendente" {
			expect(t, w.admin.do("PUT", "/api/v1/ai/tokens/"+tk["id"].(string)+"/presence", map[string]any{"presence": "coexist"}), 204)
			return
		}
	}
	t.Fatal("token não encontrado")
}

func TestAttendSendsFreelyAsAttendant(t *testing.T) {
	w, tok := attendWorld(t)
	attendCoexist(t, w)
	if !toolNames(w, tok)["send_as_attendant"] {
		t.Fatal("token attend sem a ferramenta")
	}
	// Cliente acabou de escrever, e a conversa está com uma pessoa: o atendente autônomo responde mesmo assim.
	w.receive("Cliente Atendido", "Oi, preciso do boleto https://x.com 123456789012")
	c := mustConv(t, w.admin, "Cliente Atendido")
	convID := c["id"].(string)
	expect(t, w.send(w.admin, convID, "Já te atendo."), 201) // a conversa passa a ter responsável
	before := len(w.e.wa.Sent())
	out, isErr := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": "Olá! Segue o link https://gov.br/das e o número 123456789012. *Qualquer dúvida*, me chame."})
	if isErr || out["ok"] != true || out["status"] != "enviado" {
		t.Fatalf("envio: %v", out)
	}
	sent := w.e.wa.Sent()
	if len(sent) != before+1 || !strings.HasPrefix(sent[len(sent)-1].Text, "*Assistente do escritório:*") || !strings.Contains(sent[len(sent)-1].Text, "https://gov.br/das") {
		t.Fatalf("enviado = %+v", sent[len(sent)-1])
	}
	var marked bool
	for _, m := range msgList(t, w.admin, convID) {
		if m["automated"] == true && m["aiMode"] == "attend" && m["aiProvider"] == "grok" {
			marked = true
		}
	}
	if !marked {
		t.Fatal("mensagem sem a marca de atendimento por IA")
	}
	// Por contato, sem conversa aberta.
	cid := c["contact"].(map[string]any)["id"].(string)
	out, _ = w.tool(tok, "send_as_attendant", map[string]any{"contact_id": cid, "text": "Mais uma informação."})
	if out["ok"] != true {
		t.Fatalf("por contato: %v", out)
	}
	// Parede dado_pessoal: a IA não envia CPF, RG, CNH nem nascimento (nada sai), mas CNPJ, telefone e valores passam.
	code := func(out map[string]any) string { c, _ := out["codigo"].(string); return c }
	sentBefore := len(w.e.wa.Sent())
	for _, txt := range []string{"Seu CPF 123.456.789-01 está correto?", "cpf: 52998224725", "Confirme o RG 1234567-8", "Nascimento: 12/03/1985"} {
		if out, _ := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": txt}); code(out) != "dado_pessoal" {
			t.Fatalf("%q deveria ser recusado por dado_pessoal: %v", txt, out)
		}
	}
	if len(w.e.wa.Sent()) != sentBefore {
		t.Fatal("texto com dado pessoal não pode ser enviado")
	}
	if out, _ := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": "A empresa 12.345.678/0001-95 pode ligar para (92) 98800-1111: R$ 150,00."}); out["ok"] != true {
		t.Fatalf("CNPJ, telefone e valor são livres: %v", out)
	}
	// Sem destino.
	if _, isErr := w.tool(tok, "send_as_attendant", map[string]any{"text": "oi"}); !isErr {
		t.Fatal("sem destino deveria dar erro")
	}
}

func TestAttendKeepsOnlyEssentialRails(t *testing.T) {
	w, tok := attendWorld(t)
	code := func(out map[string]any) string { c, _ := out["codigo"].(string); return c }
	w.receive("Cliente Parar", "oi")
	c := mustConv(t, w.admin, "Cliente Parar")
	convID := c["id"].(string)
	// PARAR vale para o atendente autônomo também.
	w.receiveFrom(phoneOf(t, w, "Cliente Parar"), "Cliente Parar", "PARAR")
	eventually(t, "opt-out", func() bool {
		out, _ := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": "olá"})
		return code(out) == "opt_out"
	})
	// Pausa geral.
	w.receive("Cliente Pausa", "oi")
	pid := mustConv(t, w.admin, "Cliente Pausa")["id"].(string)
	expect(t, w.admin.do("POST", "/api/v1/automation/pause", map[string]any{"paused": true, "reason": "teste"}), 204)
	if out, _ := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": pid, "text": "olá"}); code(out) != "paused" {
		t.Fatalf("pausa: %v", out)
	}
	expect(t, w.admin.do("POST", "/api/v1/automation/pause", map[string]any{"paused": false, "reason": ""}), 204)
	// Chave mestra desligada: a ferramenta some e o envio é recusado.
	expect(t, w.admin.do("PUT", "/api/v1/ai/settings", map[string]any{"enabled": true, "maskDocuments": true, "allowWrite": true, "allowSend": true, "allowAutomation": false, "allowAttend": false}), 200)
	w.expectDenied(tok, "send_as_attendant", map[string]any{"conversation_id": pid, "text": "olá"}, "administrador")
}

func TestAttendPresencePolicyAndAIMute(t *testing.T) {
	w, tok := attendWorld(t)
	code := func(out map[string]any) string { c, _ := out["codigo"].(string); return c }
	w.receive("Cliente Presença", "oi")
	convID := mustConv(t, w.admin, "Cliente Presença")["id"].(string)
	// Sem atendente: a IA escreve mesmo respeitando a presença.
	if out, _ := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": "Olá!"}); out["ok"] != true {
		t.Fatalf("sem atendente deveria enviar: %v", out)
	}
	// Uma pessoa assume: respeitar = a IA não escreve; coexistir = escreve.
	expect(t, w.send(w.admin, convID, "Já te atendo."), 201)
	if out, _ := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": "Mais um aviso."}); code(out) != "humano_ativo" {
		t.Fatalf("respeitar deveria recusar com atendente: %v", out)
	}
	attendCoexist(t, w)
	if out, _ := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": "Mais um aviso."}); out["ok"] != true {
		t.Fatalf("coexistir deveria enviar: %v", out)
	}
	// O silêncio da equipe vence a coexistência.
	expect(t, w.admin.do("PUT", "/api/v1/conversations/"+convID+"/ai-mute", map[string]any{"muted": true}), 204)
	if mustConv(t, w.admin, "Cliente Presença")["aiMuted"] != true {
		t.Fatal("a conversa deveria vir marcada como silenciada")
	}
	if out, _ := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": "Ainda aqui?"}); code(out) != "ia_silenciada" {
		t.Fatalf("silenciada deveria recusar: %v", out)
	}
	expect(t, w.admin.do("PUT", "/api/v1/conversations/"+convID+"/ai-mute", map[string]any{"muted": false}), 204)
	if out, _ := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": "Voltei."}); out["ok"] != true {
		t.Fatalf("liberada deveria enviar: %v", out)
	}
	expect(t, w.admin.do("PUT", "/api/v1/ai/tokens/x/presence", map[string]any{"presence": "coexist"}), 404)
}

// O atendente envia imagem ou PDF (por base64 ou link) com legenda; outros tipos, links internos e arquivo sem legenda são recusados.
func TestAttendSendsImageAndPDF(t *testing.T) {
	w, tok := attendWorld(t)
	code := func(out map[string]any) string { c, _ := out["codigo"].(string); return c }
	w.receive("Cliente Arquivo", "oi, me manda o boleto")
	convID := mustConv(t, w.admin, "Cliente Arquivo")["id"].(string)
	b64 := func(b []byte) string { return base64.StdEncoding.EncodeToString(b) }

	// Imagem: sai como imagem, legenda assinada.
	before := len(w.e.wa.Sent())
	out, isErr := w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": "Segue o print.",
		"file": map[string]any{"data_base64": b64(testPNG(40, 30)), "file_name": "print.png"}})
	if isErr || out["ok"] != true {
		t.Fatalf("imagem: %v", out)
	}
	sent := w.e.wa.Sent()
	if len(sent) != before+1 {
		t.Fatalf("imagem não saiu: %d → %d", before, len(sent))
	}
	last := sent[len(sent)-1]
	if last.Media == nil || last.Media.Kind != "image" || last.Media.MimeType != "image/png" || last.Media.Width != 40 ||
		!strings.HasPrefix(last.Media.Caption, "*Assistente do escritório:*") || !strings.Contains(last.Media.Caption, "Segue o print.") {
		t.Fatalf("imagem enviada = %+v", last.Media)
	}

	// PDF (data URL, sem nome): sai como documento com nome .pdf.
	pdf := []byte("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF")
	out, _ = w.tool(tok, "send_as_attendant", map[string]any{"conversation_id": convID, "text": "Segue o boleto.",
		"file": map[string]any{"data_base64": "data:application/pdf;base64," + b64(pdf)}})
	if out["ok"] != true {
		t.Fatalf("pdf: %v", out)
	}
	last = w.e.wa.Sent()[len(w.e.wa.Sent())-1]
	if last.Media == nil || last.Media.Kind != "document" || last.Media.MimeType != "application/pdf" || last.Media.FileName != "documento.pdf" {
		t.Fatalf("pdf enviado = %+v", last.Media)
	}
	var kinds []string
	for _, m := range msgList(t, w.admin, convID) {
		if m["aiMode"] == "attend" {
			kinds = append(kinds, m["kind"].(string))
		}
	}
	if strings.Join(kinds, ",") != "image,document" {
		t.Fatalf("mensagens da IA = %v", kinds)
	}

	// Recusas: nada sai.
	before = len(w.e.wa.Sent())
	for name, args := range map[string]map[string]any{
		"tipo":        {"text": "Segue.", "file": map[string]any{"data_base64": b64([]byte("só um texto qualquer")), "file_name": "nota.txt"}},
		"sem legenda": {"text": "", "file": map[string]any{"data_base64": b64(pdf)}},
		"base64":      {"text": "Segue.", "file": map[string]any{"data_base64": "@@@não é base64@@@"}},
		"dois":        {"text": "Segue.", "file": map[string]any{"data_base64": b64(pdf), "url": "https://example.com/a.pdf"}},
		"http":        {"text": "Segue.", "file": map[string]any{"url": "http://example.com/a.pdf"}},
		"interno":     {"text": "Segue.", "file": map[string]any{"url": "https://127.0.0.1/a.pdf"}},
	} {
		args["conversation_id"] = convID
		out, _ := w.tool(tok, "send_as_attendant", args)
		if out["ok"] == true || (code(out) != "anexo" && code(out) != "text") {
			t.Fatalf("%s deveria ser recusado: %v", name, out)
		}
	}
	if len(w.e.wa.Sent()) != before {
		t.Fatal("arquivo recusado não pode sair")
	}
}
