package conversations

import (
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
	"github.com/vyctinho77/chathm/backend/internal/whatsapp"
)

const (
	maxSharedContacts = 20 // cartões por mensagem
	maxSharedPhones   = 5  // telefones por cartão
)

// cleanSharedContacts valida e normaliza os cartões a enviar: nome obrigatório, ao menos um telefone com 8 a 15 dígitos.
func cleanSharedContacts(in []whatsapp.SharedContact) ([]whatsapp.SharedContact, error) {
	if len(in) == 0 || len(in) > maxSharedContacts {
		return nil, httpx.FieldErrors{"contacts": fmt.Sprintf("Escolha de 1 a %d contatos.", maxSharedContacts)}
	}
	out := make([]whatsapp.SharedContact, 0, len(in))
	for _, c := range in {
		name := strings.Join(strings.Fields(c.Name), " ")
		if name == "" || utf8.RuneCountInString(name) > 100 {
			return nil, httpx.FieldErrors{"contacts": "Todo contato precisa de um nome de até 100 caracteres."}
		}
		var phones []string
		seen := map[string]bool{}
		for _, p := range c.Phones {
			d := onlyDigits(p)
			if len(d) < 8 || len(d) > 15 {
				return nil, httpx.FieldErrors{"contacts": "Telefone inválido em \"" + name + "\"."}
			}
			if !seen[d] {
				seen[d] = true
				phones = append(phones, strings.TrimSpace(p))
			}
		}
		if len(phones) == 0 || len(phones) > maxSharedPhones {
			return nil, httpx.FieldErrors{"contacts": "\"" + name + "\" precisa de 1 a 5 telefones."}
		}
		out = append(out, whatsapp.SharedContact{Name: name, Phones: phones})
	}
	return out, nil
}

func onlyDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// sharedContactsFromPayload relê os cartões do payload (struct ao enviar agora, JSON ao reenviar ou encaminhar).
func sharedContactsFromPayload(payload map[string]any) []whatsapp.SharedContact {
	if l, ok := payload["contacts"].([]whatsapp.SharedContact); ok {
		return l
	}
	raw, err := json.Marshal(payload["contacts"])
	if err != nil {
		return nil
	}
	var out []whatsapp.SharedContact
	_ = json.Unmarshal(raw, &out)
	return out
}
