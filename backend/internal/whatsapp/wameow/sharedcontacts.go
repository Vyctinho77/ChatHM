package wameow

import (
	"strings"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/proto"

	"github.com/vyctinho77/chathm/backend/internal/whatsapp"
)

// phoneDigits deixa só os dígitos e, num número brasileiro sem código do país (10 ou 11 dígitos), acrescenta o 55.
func phoneDigits(p string) string {
	var b strings.Builder
	for _, r := range p {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	d := b.String()
	if len(d) == 10 || len(d) == 11 {
		d = "55" + d
	}
	return d
}

// vcardEscape protege os caracteres que têm sentido no formato vCard.
func vcardEscape(s string) string {
	r := strings.NewReplacer(`\`, `\\`, ";", `\;`, ",", `\,`, "\n", " ", "\r", " ")
	return r.Replace(s)
}

// buildVCard monta o cartão no formato que o WhatsApp espera (vCard 3.0, com o waid que liga o número à conta).
func buildVCard(c whatsapp.SharedContact) string {
	name := vcardEscape(strings.TrimSpace(c.Name))
	var b strings.Builder
	b.WriteString("BEGIN:VCARD\nVERSION:3.0\nN:;" + name + ";;;\nFN:" + name + "\n")
	for _, p := range c.Phones {
		d := phoneDigits(p)
		if d == "" {
			continue
		}
		b.WriteString("TEL;type=CELL;type=VOICE;waid=" + d + ":+" + d + "\n")
	}
	b.WriteString("END:VCARD")
	return b.String()
}

// parseVCard lê nome e telefones de um vCard recebido (qualquer versão; linhas dobradas são juntadas).
func parseVCard(v string) whatsapp.SharedContact {
	v = strings.ReplaceAll(strings.ReplaceAll(v, "\r\n", "\n"), "\r", "\n")
	v = strings.ReplaceAll(strings.ReplaceAll(v, "\n ", ""), "\n\t", "")
	var out whatsapp.SharedContact
	var n string
	seen := map[string]bool{}
	for _, line := range strings.Split(v, "\n") {
		i := strings.Index(line, ":")
		if i < 0 {
			continue
		}
		key, val := strings.ToUpper(line[:i]), strings.TrimSpace(line[i+1:])
		prop := key
		if j := strings.Index(prop, ";"); j >= 0 {
			prop = prop[:j]
		}
		if g := strings.LastIndex(prop, "."); g >= 0 { // grupo, ex.: item1.TEL
			prop = prop[g+1:]
		}
		switch prop {
		case "FN":
			if out.Name == "" {
				out.Name = vcardUnescape(val)
			}
		case "N":
			if n == "" {
				parts := strings.Split(val, ";") // sobrenome;nome;adicionais;prefixo;sufixo
				if len(parts) > 1 {
					n = strings.TrimSpace(vcardUnescape(parts[1]) + " " + vcardUnescape(parts[0]))
				} else {
					n = vcardUnescape(val)
				}
			}
		case "TEL":
			p := vcardUnescape(val)
			if d := strings.TrimSpace(p); d != "" && !seen[d] {
				seen[d] = true
				out.Phones = append(out.Phones, d)
			}
		}
	}
	if out.Name == "" {
		out.Name = n
	}
	return out
}

func vcardUnescape(s string) string {
	r := strings.NewReplacer(`\n`, " ", `\N`, " ", `\,`, ",", `\;`, ";", `\\`, `\`)
	return strings.TrimSpace(r.Replace(s))
}

// contactsMessage monta a mensagem: um cartão simples ou, com vários, a lista "N contatos".
func contactsMessage(list []whatsapp.SharedContact) *waE2E.Message {
	card := func(c whatsapp.SharedContact) *waE2E.ContactMessage {
		return &waE2E.ContactMessage{DisplayName: proto.String(c.Name), Vcard: proto.String(buildVCard(c))}
	}
	if len(list) == 1 {
		return &waE2E.Message{ContactMessage: card(list[0])}
	}
	arr := make([]*waE2E.ContactMessage, 0, len(list))
	for _, c := range list {
		arr = append(arr, card(c))
	}
	name := "contatos"
	return &waE2E.Message{ContactsArrayMessage: &waE2E.ContactsArrayMessage{
		DisplayName: proto.String(itoa(len(list)) + " " + name), Contacts: arr}}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b []byte
	for ; n > 0; n /= 10 {
		b = append([]byte{byte('0' + n%10)}, b...)
	}
	return string(b)
}

// sharedContactsOf lê os cartões de uma mensagem recebida (um ou vários).
func sharedContactsOf(m *waE2E.Message) []whatsapp.SharedContact {
	var out []whatsapp.SharedContact
	add := func(c *waE2E.ContactMessage) {
		if c == nil {
			return
		}
		sc := parseVCard(c.GetVcard())
		if sc.Name == "" {
			sc.Name = strings.TrimSpace(c.GetDisplayName())
		}
		if sc.Name == "" && len(sc.Phones) == 0 {
			return
		}
		if sc.Phones == nil {
			sc.Phones = []string{}
		}
		out = append(out, sc)
	}
	add(m.GetContactMessage())
	for _, c := range m.GetContactsArrayMessage().GetContacts() {
		add(c)
	}
	return out
}
