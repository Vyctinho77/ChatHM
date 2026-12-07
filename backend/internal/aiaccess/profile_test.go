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
