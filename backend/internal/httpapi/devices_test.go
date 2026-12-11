package httpapi

// "Meus aparelhos": a pessoa vê as próprias sessões e encerra as que quiser; nunca as de outra pessoa.

import (
	"testing"

	"github.com/vyctinho77/chathm/backend/internal/auth"
)

func TestMyDevices(t *testing.T) {
	w := setupWorld(t)
	second := w.e.client().mustLogin("ana@x.com") // segundo aparelho da Ana
	_ = second

	r := w.ana.do("GET", "/api/v1/auth/devices", nil)
	expect(t, r, 200)
	list := r.body["devices"].([]any)
	if len(list) < 2 {
		t.Fatalf("a Ana tem 2 sessões, vieram %d", len(list))
	}
	current := 0
	var otherID string
	for _, d := range list {
		m := d.(map[string]any)
		if m["current"] == true {
			current++
		} else {
			otherID = m["id"].(string)
		}
	}
	if current != 1 || otherID == "" {
		t.Fatalf("deve haver exatamente 1 aparelho atual: %v", list)
	}
	// Outra pessoa não vê nem encerra a sessão da Ana (responde como se não existisse).
	expect(t, w.bia.do("DELETE", "/api/v1/auth/devices/"+otherID, nil), 404)
	// A Ana encerra o outro aparelho: o segundo cliente perde o acesso, o dela continua.
	expect(t, w.ana.do("DELETE", "/api/v1/auth/devices/"+otherID, nil), 204)
	expect(t, w.ana.do("GET", "/api/v1/auth/me", nil), 200)
	expect(t, second.do("GET", "/api/v1/auth/me", nil), 401)
	expect(t, w.ana.do("DELETE", "/api/v1/auth/devices/nao-e-uuid", nil), 404)

	// "Encerrar todos os outros" deixa só o atual.
	third := w.e.client().mustLogin("ana@x.com")
	r = w.ana.do("POST", "/api/v1/auth/devices/revoke-others", nil)
	expect(t, r, 200)
	if r.body["revoked"].(float64) < 1 {
		t.Fatalf("revoke-others: %v", r.body)
	}
	expect(t, third.do("GET", "/api/v1/auth/me", nil), 401)
	expect(t, w.ana.do("GET", "/api/v1/auth/me", nil), 200)
	expect(t, w.e.client().do("GET", "/api/v1/auth/devices", nil), 401)
}

// Com REQUIRE_MFA, atendente sem a verificação em duas etapas não passa das rotas protegidas até ativá-la (o administrador já era assim).
func TestRequireMFAForEveryRole(t *testing.T) {
	e := setup(t, opts{requireMFA: true})
	e.createUser("ana@x.com", auth.RoleAgent)
	ana := e.client().mustLogin("ana@x.com")
	r := ana.do("GET", "/api/v1/conversations", nil)
	expect(t, r, 403, "mfa_setup_required")
	me := ana.do("GET", "/api/v1/auth/me", nil)
	expect(t, me, 200)
	if me.body["mfaSetupRequired"] != true {
		t.Fatalf("me deve avisar que falta configurar: %v", me.body)
	}
}
