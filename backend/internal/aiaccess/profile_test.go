package aiaccess

import "testing"

func TestProfileOfDerivesFromScopesAndLane(t *testing.T) {
	for _, c := range []struct {
		scopes []string
		lane   string
		want   string
	}{
		{[]string{"read"}, "", "leitor"},
		{[]string{"read", "write"}, "", "operador"},
		{[]string{"read", "write", "send"}, "", "operador"},
		{[]string{"read", "write", "send", "automate"}, "", "financeiro"},
		{[]string{"read", "write", "send", "attend"}, "certificado", "atendente"},
		{[]string{"read", "write", "send", "attend", "automate"}, "", "completo"},
	} {
		p := ProfileOf(c.scopes, c.lane)
		if p.Key != c.want || p.Label == "" || p.Summary == "" {
			t.Errorf("%v lane=%q -> %+v, queria %s", c.scopes, c.lane, p, c.want)
		}
	}
}

func TestToolsForFollowsScopes(t *testing.T) {
	read := ToolsFor([]string{ScopeRead})
	full := ToolsFor([]string{ScopeRead, ScopeWrite, ScopeSend, ScopeAutomate, ScopeAttend})
	if len(read) == 0 || len(full) != len(toolCapabilities) || len(read) >= len(full) {
		t.Fatalf("read=%d full=%d total=%d", len(read), len(full), len(toolCapabilities))
	}
	for _, n := range read {
		if toolCapabilities[n] != capRead {
			t.Fatalf("%s não é de leitura", n)
		}
	}
	if p := ProfileOf([]string{ScopeRead}, ""); len(p.Tools) != len(read) {
		t.Fatal("o perfil deve carregar a lista de ferramentas")
	}
}
