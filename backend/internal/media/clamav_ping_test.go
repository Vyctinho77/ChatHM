package media

import (
	"context"
	"errors"
	"net"
	"testing"
)

// fakeClamdPing responde reply a cada conexão (lê o comando e devolve a resposta).
func fakeClamdPing(t *testing.T, reply string) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			buf := make([]byte, 16)
			_, _ = c.Read(buf)
			_, _ = c.Write([]byte(reply))
			c.Close()
		}
	}()
	return ln.Addr().String()
}

func TestScannerPing(t *testing.T) {
	if err := NewScanner(fakeClamdPing(t, "PONG\x00")).Ping(context.Background()); err != nil {
		t.Fatalf("PONG deveria passar: %v", err)
	}
	if err := NewScanner(fakeClamdPing(t, "ERROR\x00")).Ping(context.Background()); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("resposta errada deveria ser ErrUnavailable: %v", err)
	}
	ln, _ := net.Listen("tcp", "127.0.0.1:0")
	addr := ln.Addr().String()
	ln.Close()
	if err := NewScanner(addr).Ping(context.Background()); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("porta fechada deveria ser ErrUnavailable: %v", err)
	}
}
