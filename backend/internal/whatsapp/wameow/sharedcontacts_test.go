package wameow

import (
	"strings"
	"testing"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/proto"

	"github.com/vyctinho77/chathm/backend/internal/whatsapp"
)

func TestVCardRoundTrip(t *testing.T) {
	v := buildVCard(whatsapp.SharedContact{Name: "Maria; Souza", Phones: []string{"(92) 99999-1234", "+55 92 3333-4444"}})
	for _, want := range []string{`FN:Maria\; Souza`, "waid=5592999991234:+5592999991234", "waid=559233334444"} {
		if !strings.Contains(v, want) {
			t.Fatalf("vCard sem %q:\n%s", want, v)
		}
	}
	got := parseVCard(v)
	if got.Name != "Maria; Souza" || len(got.Phones) != 2 {
		t.Fatalf("leitura: %+v", got)
	}
}

func TestParseVCardOfOtherApps(t *testing.T) {
	// Sem FN (só N), grupo de propriedade, linha dobrada e CRLF.
	v := "BEGIN:VCARD\r\nVERSION:3.0\r\nN:Souza;Maria;;;\r\nitem1.TEL;waid=559299\r\n 9991234:+55 92 99999-1234\r\nTEL:+55 92 99999-1234\r\nEND:VCARD"
	got := parseVCard(v)
	if got.Name != "Maria Souza" || len(got.Phones) != 1 || got.Phones[0] != "+55 92 99999-1234" {
		t.Fatalf("leitura: %+v", got)
	}
}

func TestContactsMessageShapes(t *testing.T) {
	one := contactsMessage([]whatsapp.SharedContact{{Name: "A", Phones: []string{"92999991234"}}})
	if one.GetContactMessage() == nil || one.GetContactsArrayMessage() != nil {
		t.Fatal("um contato deve ir como ContactMessage")
	}
	many := contactsMessage([]whatsapp.SharedContact{{Name: "A", Phones: []string{"92999991234"}}, {Name: "B", Phones: []string{"92999995678"}}})
	arr := many.GetContactsArrayMessage()
	if arr == nil || arr.GetDisplayName() != "2 contatos" || len(arr.GetContacts()) != 2 {
		t.Fatalf("vários: %+v", arr)
	}
	// O que enviamos é lido de volta como recebemos.
	back := sharedContactsOf(&waE2E.Message{ContactsArrayMessage: arr})
	if len(back) != 2 || back[1].Name != "B" {
		t.Fatalf("ida e volta: %+v", back)
	}
	_ = proto.Size(many)
}
