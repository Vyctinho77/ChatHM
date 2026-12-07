package httpapi

import (
	"strings"
	"testing"
)

// Percurso do Grok de ponta a ponta: cria o token, recebe a lista para allowed_tools, conecta, lê sem ver CPF e é barrado ao alterar.
func TestGrokConnectionEndToEnd(t *testing.T) {
	w := setupWorld(t)
	expect(t, w.admin.do("PUT", "/api/v1/ai/settings", map[string]any{"enabled": true, "maskDocuments": true, "allowWrite": true, "allowSend": true}), 200)
	r := w.admin.do("POST", "/api/v1/ai/tokens", map[string]any{"name": "grok-leitor", "provider": "grok", "scopes": []string{"read"}})
	expect(t, r, 201)
	tok := r.body["token"].(string)
	info := r.body["info"].(map[string]any)
	prof := info["profile"].(map[string]any)
	if prof["key"] != "leitor" {
		t.Fatalf("perfil = %v", prof)
	}
	allowed := map[string]bool{}
	for _, n := range prof["tools"].([]any) {
		allowed[n.(string)] = true
	}
	if !allowed["list_conversations"] || !allowed["my_access"] || allowed["send_as_attendant"] || allowed["add_tag"] {
		t.Fatalf("allowed_tools do leitor = %v", allowed)
	}

	// initialize + tools/list: toda ferramenta da lista de allowed_tools existe no servidor.
	if st, out := w.mcpCall(tok, "initialize", map[string]any{"protocolVersion": "2025-03-26", "capabilities": map[string]any{}, "clientInfo": map[string]any{"name": "xai", "version": "1"}}); st != 200 || out["result"] == nil {
		t.Fatalf("initialize: %d %v", st, out)
	}
	_, out := w.mcpCall(tok, "tools/list", map[string]any{})
	listed := map[string]bool{}
	for _, x := range out["result"].(map[string]any)["tools"].([]any) {
		listed[x.(map[string]any)["name"].(string)] = true
	}
	for n := range allowed {
		if !listed[n] {
			t.Fatalf("allowed_tools cita %q, que o servidor não tem", n)
		}
	}

	// Lê uma conversa cujo cliente escreveu o CPF: a IA não vê o número.
	w.receive("Cliente Grok", "Meu CPF é 529.982.247-25, pode ver o DAS?")
	cid := mustConv(t, w.admin, "Cliente Grok")["id"].(string)
	msgs, isErr := w.tool(tok, "read_messages", map[string]any{"conversation_id": cid})
	if isErr || strings.Contains(toJSON(msgs), "529.982.247-25") || strings.Contains(toJSON(msgs), "52998224725") {
		t.Fatalf("CPF vazou para a IA: %v", msgs)
	}

	// Sem o escopo, a alteração é recusada com o motivo, e my_access explica o perfil.
	w.expectDenied(tok, "add_tag", map[string]any{"conversation_id": cid, "tag": "x"}, "escopo write")
	acc, _ := w.tool(tok, "my_access", map[string]any{})
	if acc["agent"].(map[string]any)["profile"].(map[string]any)["key"] != "leitor" {
		t.Fatalf("my_access = %v", acc)
	}
}
