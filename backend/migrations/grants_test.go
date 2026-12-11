package migrations

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/url"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
)

// A migração 52 tira de anon/authenticated (papéis da API REST do Supabase) qualquer acesso às tabelas, inclusive das futuras.
// O teste recria o cenário do Supabase: papéis com permissão antes da migração, e confere o depois.
func TestRevokePublicAPIGrants(t *testing.T) {
	base := os.Getenv("TEST_DATABASE_URL")
	if base == "" {
		t.Skip("TEST_DATABASE_URL não definido")
	}
	ctx := context.Background()
	admin, err := pgx.Connect(ctx, base)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close(ctx)

	// Papéis são do cluster, não do banco: cria se faltar (outro teste pode criar ao mesmo tempo).
	for _, role := range []string{"anon", "authenticated"} {
		_, _ = admin.Exec(ctx, "DO $$ BEGIN CREATE ROLE "+role+" NOLOGIN; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$")
	}
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	name := "chathm_test_" + hex.EncodeToString(b)
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = admin.Exec(ctx, "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)") }()

	u, _ := url.Parse(base)
	u.Path = "/" + name
	dsn := u.String()

	p, db, err := provider(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := p.UpTo(ctx, 51); err != nil {
		t.Fatal(err)
	}
	// Como o Supabase deixa: papéis com acesso às tabelas e às futuras.
	if _, err := db.ExecContext(ctx, `GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon, authenticated;
		ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon, authenticated`); err != nil {
		t.Fatal(err)
	}
	if _, err := p.Up(ctx); err != nil {
		t.Fatal(err)
	}

	var leaked int
	if err := db.QueryRowContext(ctx, `
		SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
		 CROSS JOIN unnest(ARRAY['anon','authenticated']) AS r
		 WHERE n.nspname = 'public' AND c.relkind IN ('r','v','m','S')
		   AND (has_table_privilege(r, c.oid, 'SELECT') OR has_table_privilege(r, c.oid, 'INSERT')
		     OR has_table_privilege(r, c.oid, 'UPDATE') OR has_table_privilege(r, c.oid, 'DELETE'))`).Scan(&leaked); err != nil {
		t.Fatal(err)
	}
	if leaked != 0 {
		t.Fatalf("%d combinações (papel, tabela) ainda têm acesso", leaked)
	}

	// Tabela criada depois: já nasce sem acesso.
	if _, err := db.ExecContext(ctx, `CREATE TABLE tabela_nova (id int)`); err != nil {
		t.Fatal(err)
	}
	var ok bool
	if err := db.QueryRowContext(ctx, `SELECT has_table_privilege('anon', 'tabela_nova', 'SELECT') OR has_table_privilege('authenticated', 'tabela_nova', 'SELECT')`).Scan(&ok); err != nil {
		t.Fatal(err)
	}
	if ok {
		t.Fatal("tabela nova nasceu com acesso para anon/authenticated")
	}
}
