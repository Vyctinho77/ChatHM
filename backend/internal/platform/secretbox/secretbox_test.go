package secretbox

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"testing"
)

func newKey(t *testing.T) string {
	k := make([]byte, 32)
	_, _ = rand.Read(k)
	return base64.StdEncoding.EncodeToString(k)
}

func TestSealOpen(t *testing.T) {
	b, err := New(newKey(t))
	if err != nil {
		t.Fatal(err)
	}
	ct, err := b.Seal([]byte("segredo"), []byte("mfa:1"))
	if err != nil {
		t.Fatal(err)
	}
	pt, err := b.Open(ct, []byte("mfa:1"))
	if err != nil || !bytes.Equal(pt, []byte("segredo")) {
		t.Fatalf("open = %q, %v", pt, err)
	}
	if _, err := b.Open(ct, []byte("mfa:2")); err == nil {
		t.Fatal("AAD diferente deveria falhar")
	}
	ct[len(ct)-1] ^= 1
	if _, err := b.Open(ct, []byte("mfa:1")); err == nil {
		t.Fatal("ciphertext adulterado deveria falhar")
	}
	other, _ := New(newKey(t))
	ct2, _ := b.Seal([]byte("x"), nil)
	if _, err := other.Open(ct2, nil); err == nil {
		t.Fatal("chave diferente deveria falhar")
	}
}

func TestNewRejectsBadKeys(t *testing.T) {
	for _, k := range []string{"", "não-base64", base64.StdEncoding.EncodeToString([]byte("curta"))} {
		if _, err := New(k); err == nil {
			t.Fatalf("chave %q deveria ser rejeitada", k)
		}
	}
}

func TestRingRotation(t *testing.T) {
	k1, k2 := newKey(t), newKey(t)
	old, _ := New(k1) // como era antes: id 1, formato v1
	ctOld, _ := old.Seal([]byte("antigo"), []byte("a"))
	if ctOld[0] != 1 {
		t.Fatal("chave única de id 1 deve gravar o formato v1")
	}
	ring, err := NewRing("2:" + k2 + ",1:" + k1)
	if err != nil {
		t.Fatal(err)
	}
	if ring.CurrentID() != 2 {
		t.Fatalf("a primeira chave deveria cifrar, current = %d", ring.CurrentID())
	}
	// A chave nova lê o que a antiga gravou e grava no formato v2.
	if pt, err := ring.Open(ctOld, []byte("a")); err != nil || string(pt) != "antigo" {
		t.Fatalf("open antigo = %q, %v", pt, err)
	}
	ctNew, _ := ring.Seal([]byte("novo"), []byte("a"))
	if ctNew[0] != 2 || ctNew[1] != 2 {
		t.Fatalf("esperava v2 com id 2, veio % x", ctNew[:2])
	}
	if !ring.NeedsRekey(ctOld) || ring.NeedsRekey(ctNew) {
		t.Fatal("NeedsRekey deveria apontar só o valor da chave antiga")
	}
	// Sem a chave de id 1 no chaveiro, o dado antigo não abre (não decifra com a chave errada).
	only2, _ := NewRing("2:" + k2)
	if _, err := only2.Open(ctOld, []byte("a")); err == nil {
		t.Fatal("sem a chave antiga não pode abrir o dado antigo")
	}
	for _, bad := range []string{"", "x:" + k1, "0:" + k1, "1:" + k1 + ",1:" + k2, "1:curta"} {
		if _, err := NewRing(bad); err == nil {
			t.Errorf("NewRing(%q) deveria falhar", bad)
		}
	}
}

func TestSealText(t *testing.T) {
	b, _ := New(newKey(t))
	s, err := b.SealText("olá, tudo bem?", []byte("messages.body"))
	if err != nil || !IsSealedText(s) || s == "olá, tudo bem?" {
		t.Fatalf("SealText = %q, %v", s, err)
	}
	if pt, err := b.OpenText(s, []byte("messages.body")); err != nil || pt != "olá, tudo bem?" {
		t.Fatalf("OpenText = %q, %v", pt, err)
	}
	if _, err := b.OpenText(s, []byte("outra.coluna")); err == nil {
		t.Fatal("AAD de outra coluna deveria falhar")
	}
	// Texto antigo (sem marca) passa direto; vazio continua vazio.
	if pt, err := b.OpenText("texto antigo", nil); err != nil || pt != "texto antigo" {
		t.Fatalf("texto antigo = %q, %v", pt, err)
	}
	if e, _ := b.SealText("", nil); e != "" {
		t.Fatal("vazio deve continuar vazio")
	}
}
