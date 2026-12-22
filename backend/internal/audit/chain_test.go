package audit_test

import (
	"context"
	"testing"

	"github.com/vyctinho77/chathm/backend/internal/audit"
	"github.com/vyctinho77/chathm/backend/internal/platform/testdb"
)

func TestChainDetectsTampering(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	for i := 0; i < 5; i++ {
		if err := audit.Record(ctx, pool, audit.Entry{Action: audit.LoginSuccess, TargetType: "user", TargetID: "u", IP: "10.0.0.1", Metadata: map[string]any{"n": i}}); err != nil {
			t.Fatal(err)
		}
	}
	// Linhas novas ainda não são seladas (prazo de 2 minutos); envelhece-as para o teste.
	age := func() {
		if _, err := pool.Exec(ctx, `UPDATE audit_logs SET created_at = created_at - interval '10 minutes' WHERE hash IS NULL`); err != nil {
			t.Fatal(err)
		}
	}
	if n, _ := audit.Seal(ctx, pool); n != 0 {
		t.Fatalf("selou %d linhas recentes demais", n)
	}
	age()
	if n, err := audit.Seal(ctx, pool); err != nil || n != 5 {
		t.Fatalf("selou %d: %v", n, err)
	}
	v, err := audit.Verify(ctx, pool)
	if err != nil || !v.OK || v.Checked != 5 {
		t.Fatalf("cadeia íntegra deveria passar: %+v %v", v, err)
	}
	// Mais linhas continuam a mesma cadeia.
	_ = audit.Record(ctx, pool, audit.Entry{Action: audit.Logout, IP: "10.0.0.2"})
	age()
	if n, _ := audit.Seal(ctx, pool); n != 1 {
		t.Fatalf("segunda rodada selou %d", n)
	}
	if v, _ := audit.Verify(ctx, pool); !v.OK || v.Checked != 6 {
		t.Fatalf("continuação: %+v", v)
	}

	// Alterar o conteúdo de uma linha antiga é detectado.
	if _, err := pool.Exec(ctx, `UPDATE audit_logs SET metadata = '{"n": 99}' WHERE id = (SELECT min(id) + 2 FROM audit_logs)`); err != nil {
		t.Fatal(err)
	}
	v, _ = audit.Verify(ctx, pool)
	if v.OK || v.Reason == "" || v.BrokenAt == 0 {
		t.Fatalf("alteração não detectada: %+v", v)
	}
}

func TestChainDetectsDeletedRow(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	for i := 0; i < 4; i++ {
		_ = audit.Record(ctx, pool, audit.Entry{Action: audit.LoginSuccess, Metadata: map[string]any{"n": i}})
	}
	_, _ = pool.Exec(ctx, `UPDATE audit_logs SET created_at = created_at - interval '10 minutes'`)
	if _, err := audit.Seal(ctx, pool); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM audit_logs WHERE id = (SELECT min(id) + 1 FROM audit_logs)`); err != nil {
		t.Fatal(err)
	}
	if v, _ := audit.Verify(ctx, pool); v.OK {
		t.Fatalf("linha apagada não detectada: %+v", v)
	}
}
