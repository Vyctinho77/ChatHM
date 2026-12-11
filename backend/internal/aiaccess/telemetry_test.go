package aiaccess

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/vyctinho77/chathm/backend/internal/conversations"
	"github.com/vyctinho77/chathm/backend/internal/platform/httpx"
)

func TestIdleTickAggregatesPollsPerWindow(t *testing.T) {
	s := &Service{}
	t0 := time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)
	// Dentro da janela nada é gravado, por mais esperas que haja.
	for i := 0; i < 50; i++ {
		if flush, _, _ := s.idleTick("tok-a", t0.Add(time.Duration(i)*10*time.Second)); flush {
			t.Fatalf("espera %d: não deveria gravar dentro da janela", i)
		}
	}
	// Passada a janela, grava UM resumo com a contagem e recomeça.
	flush, n, since := s.idleTick("tok-a", t0.Add(idleFlushEvery))
	if !flush || n != 51 || !since.Equal(t0) {
		t.Fatalf("resumo: flush=%v n=%d since=%v", flush, n, since)
	}
	if flush, _, _ := s.idleTick("tok-a", t0.Add(idleFlushEvery+time.Second)); flush {
		t.Fatal("depois do resumo a contagem recomeça")
	}
	// Outro token tem a própria contagem.
	if flush, _, _ := s.idleTick("tok-b", t0.Add(idleFlushEvery)); flush {
		t.Fatal("o primeiro registro de outro token não grava")
	}
}

func TestErrCodeIsAClassNeverTheText(t *testing.T) {
	cases := []struct {
		err  error
		want string
	}{
		{context.DeadlineExceeded, "timeout"},
		{context.Canceled, "canceled"},
		{httpx.FieldErrors{"x": "CPF 123.456.789-09 inválido"}, "invalid"},
		{&conversations.TakenError{Assignee: "Ana"}, "taken"},
		{conversations.ErrNotFound, "not_found"},
		{fmt.Errorf("embrulhado: %w", conversations.ErrForbidden), "forbidden"},
		{conversations.ErrClosed, "closed"},
		{errors.New("falha com dado do cliente 123.456.789-09"), "internal"},
	}
	for _, c := range cases {
		if got := errCode(c.err); got != c.want {
			t.Errorf("%v: %q, queria %q", c.err, got, c.want)
		}
	}
}
