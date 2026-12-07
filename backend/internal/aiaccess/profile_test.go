package aiaccess

import "testing"

func TestProfileOfDerivesFromScopesAndLane(t *testing.T) {
	for _, c := range []struct {
		scopes []string
		lane   string
		oauth  bool
		want   string
	}{
		{[]string{"read"}, "", false, "leitor"},
		{[]string{"read", "write"}, "", false, "operador"},
		{[]string{"read", "write", "send"}, "", false, "operador"},
		{[]string{"read", "write", "send", "automate"}, "", false, "financeiro"},
		{[]string{"read", "write", "send", "attend"}, "certificado", false, "atendente"},
		{[]string{"read", "write", "send", "attend", "automate"}, "", false, "completo"},
		{[]string{"read", "write", "send", "attend"}, "", true, "leitor"},
	} {
		p := ProfileOf(c.scopes, c.lane, c.oauth)
		if p.Key != c.want || p.Label == "" || p.Summary == "" {
			t.Errorf("%v lane=%q oauth=%v -> %+v, queria %s", c.scopes, c.lane, c.oauth, p, c.want)
		}
	}
}
