// Package sealedtext cifra, em lote, uma coluna de texto que antes era guardada em claro (e recifra quando a chave muda).
package sealedtext

import (
	"context"
	"encoding/base64"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/vyctinho77/chathm/backend/internal/platform/secretbox"
)

const marker = "chathm-enc1:"

// Backfill percorre table.column por id, em lotes, cifrando o texto ainda em claro (e recifrando o da chave antiga quando a chave
// atual não é a de id 1). A tabela precisa ter coluna id uuid. Só troca a linha se ela continua como foi lida (uma edição no meio
// do caminho vale mais). Devolve quantas linhas reescreveu. table e column são constantes do código, nunca entrada de usuário.
func Backfill(ctx context.Context, db *pgxpool.Pool, box *secretbox.Box, table, column string, aad []byte, batch int, pause time.Duration) (int, error) {
	rekey := box.CurrentID() != 1
	query := fmt.Sprintf(`SELECT id, %[2]s FROM %[1]s WHERE id > $1 AND %[2]s <> '' AND %[2]s NOT LIKE '%[3]s%%' ORDER BY id LIMIT $2`, table, column, marker)
	if rekey {
		query = fmt.Sprintf(`SELECT id, %[2]s FROM %[1]s WHERE id > $1 AND %[2]s <> '' ORDER BY id LIMIT $2`, table, column)
	}
	update := fmt.Sprintf(`UPDATE %s SET %s = $3 WHERE id = $1 AND %s = $2`, table, column, column)
	last, total := uuid.Nil, 0
	for ctx.Err() == nil {
		rows, err := db.Query(ctx, query, last, batch)
		if err != nil {
			return total, err
		}
		type row struct {
			id   uuid.UUID
			text string
		}
		var got []row
		for rows.Next() {
			var r row
			if err := rows.Scan(&r.id, &r.text); err != nil {
				rows.Close()
				return total, err
			}
			got = append(got, r)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return total, err
		}
		if len(got) == 0 {
			return total, nil
		}
		last = got[len(got)-1].id
		for _, r := range got {
			plain := r.text
			if secretbox.IsSealedText(r.text) {
				ct, derr := base64.RawStdEncoding.DecodeString(r.text[len(marker):])
				if derr != nil || !box.NeedsRekey(ct) {
					continue
				}
				var oerr error
				if plain, oerr = box.OpenText(r.text, aad); oerr != nil {
					slog.Error("recifrar: não decifrou uma linha", "tabela", table, "id", r.id, "err", oerr)
					continue
				}
			}
			sealed, err := box.SealText(plain, aad)
			if err != nil {
				return total, err
			}
			tag, err := db.Exec(ctx, update, r.id, r.text, sealed)
			if err != nil {
				return total, err
			}
			total += int(tag.RowsAffected())
		}
		select {
		case <-ctx.Done():
			return total, nil
		case <-time.After(pause):
		}
	}
	return total, nil
}
