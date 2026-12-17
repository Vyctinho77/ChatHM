package aiaccess

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
)

func TestIsPublic(t *testing.T) {
	for addr, want := range map[string]bool{
		"8.8.8.8": true, "2606:4700::1111": true,
		"127.0.0.1": false, "10.1.2.3": false, "172.16.0.1": false, "192.168.0.10": false, "169.254.169.254": false,
		"100.64.0.1": false, "0.0.0.0": false, "::1": false, "fe80::1": false, "fc00::1": false, "::ffff:127.0.0.1": false,
		"64:ff9b::a00:1": false, "224.0.0.1": false,
	} {
		if got := isPublic(netip.MustParseAddr(addr)); got != want {
			t.Errorf("isPublic(%s) = %v, quer %v", addr, got, want)
		}
	}
}

// O download real nunca alcança a rede interna, nem por redirecionamento.
func TestFetchPublicRefusesInternal(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("%PDF-1.4")) }))
	defer srv.Close()
	if _, _, err := fetchPublic(context.Background(), srv.URL+"/a.pdf", 1<<20); err == nil || !strings.Contains(err.Error(), "interno") {
		t.Fatalf("loopback deveria ser recusado: %v", err)
	}
	for _, u := range []string{"http://example.com/a.pdf", "ftp://example.com/a", "https://user:pw@example.com/a", "nada"} {
		if _, _, err := fetchPublic(context.Background(), u, 1<<20); err == nil {
			t.Fatalf("%s deveria ser recusado", u)
		}
	}
}

func TestResolveFileByURLUsesFetchedNameUnlessGiven(t *testing.T) {
	m := &MCP{fetch: func(_ context.Context, u string, max int64) ([]byte, string, error) {
		if max <= 0 {
			t.Fatal("sem limite")
		}
		return []byte("%PDF-1.4"), "guia.pdf", nil
	}}
	m.maxFileOverride = 1 << 20
	f, err := m.resolveFile(context.Background(), &fileIn{URL: "https://example.com/x"})
	if err != nil || f.FileName != "guia.pdf" || string(f.Data) != "%PDF-1.4" {
		t.Fatalf("f = %+v, err = %v", f, err)
	}
	f, _ = m.resolveFile(context.Background(), &fileIn{URL: "https://example.com/x", FileName: "boleto.pdf"})
	if f.FileName != "boleto.pdf" {
		t.Fatalf("nome = %q", f.FileName)
	}
	// base64 acima do limite é recusado antes de decodificar.
	if _, err := m.resolveFile(context.Background(), &fileIn{DataBase64: strings.Repeat("A", 2<<20)}); err == nil || !strings.Contains(err.Error(), "limite") {
		t.Fatalf("acima do limite: %v", err)
	}
	if _, err := m.resolveFile(context.Background(), &fileIn{}); err == nil {
		t.Fatal("sem url nem base64 deveria falhar")
	}
}
