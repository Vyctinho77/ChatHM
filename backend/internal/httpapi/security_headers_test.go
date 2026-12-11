package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func headersOf(prod bool) http.Header {
	h := securityHeaders(prod)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	return rec.Header()
}

func TestSecurityHeadersProduction(t *testing.T) {
	h := headersOf(true)
	for k, want := range map[string]string{
		"Strict-Transport-Security":    "max-age=",
		"Cross-Origin-Resource-Policy": "same-origin",
		"Cross-Origin-Opener-Policy":   "same-origin",
		"Referrer-Policy":              "same-origin",
		"X-Frame-Options":              "DENY",
		"X-Content-Type-Options":       "nosniff",
	} {
		if !strings.Contains(h.Get(k), want) {
			t.Errorf("%s = %q, quero %q", k, h.Get(k), want)
		}
	}
	pp := h.Get("Permissions-Policy")
	// Voz e localização continuam funcionando; câmera e o resto ficam fechados.
	for _, want := range []string{"microphone=(self)", "geolocation=(self)", "camera=()"} {
		if !strings.Contains(pp, want) {
			t.Errorf("Permissions-Policy %q sem %q", pp, want)
		}
	}
}

func TestSecurityHeadersDevelopmentSkipsHTTPSOnes(t *testing.T) {
	h := headersOf(false)
	if h.Get("Strict-Transport-Security") != "" || h.Get("Cross-Origin-Resource-Policy") != "" {
		t.Error("HSTS e CORP não devem sair em desenvolvimento (http e outra porta)")
	}
	if h.Get("X-Frame-Options") != "DENY" {
		t.Error("os demais cabeçalhos valem sempre")
	}
}
