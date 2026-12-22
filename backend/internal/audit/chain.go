package audit

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// A trilha é encadeada: hash = SHA-256(prev_hash || campos da linha). O ator fica de fora de propósito (a chave estrangeira o
// zera quando a pessoa é apagada, e isso não pode quebrar a cadeia); o resto da linha, inclusive o metadata, entra.
const (
	sealLockID = 727001
	// sealAfter: só sela o que tem mais de 2 minutos, para uma transação lenta não gravar uma linha com id menor depois do selo.
	sealAfter = 2 * time.Minute
	sealBatch = 500
)

func rowHash(prev []byte, id int64, action, targetType, targetID, ip, metadata string, createdAt time.Time) []byte {
	h := sha256.New()
	h.Write(prev)
	fmt.Fprintf(h, "|%d|%s|%s|%s|%s|%s|%d", id, action, targetType, targetID, ip, metadata, createdAt.UnixMicro())
	return h.Sum(nil)
}

const rowCols = `id, action, target_type, target_id, coalesce(host(ip), ''), metadata::text, created_at`

// Seal sela as linhas ainda sem selo (em ordem de id) e devolve quantas selou.
func Seal(ctx context.Context, pool *pgxpool.Pool) (int, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var got bool
	if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock($1)`, sealLockID).Scan(&got); err != nil || !got {
		return 0, err // outra instância está selando
	}
	var lastID int64
	var prev []byte
	err = tx.QueryRow(ctx, `SELECT id, hash FROM audit_logs WHERE hash IS NOT NULL ORDER BY id DESC LIMIT 1`).Scan(&lastID, &prev)
	if err != nil && err != pgx.ErrNoRows {
		return 0, err
	}
	rows, err := tx.Query(ctx, `SELECT `+rowCols+` FROM audit_logs
		WHERE hash IS NULL AND id > $1 AND created_at < now() - make_interval(secs => $2) ORDER BY id LIMIT $3`,
		lastID, sealAfter.Seconds(), sealBatch)
	if err != nil {
		return 0, err
	}
	type item struct {
		id                                     int64
		action, targetType, targetID, ip, meta string
		at                                     time.Time
	}
	var items []item
	for rows.Next() {
		var it item
		if err := rows.Scan(&it.id, &it.action, &it.targetType, &it.targetID, &it.ip, &it.meta, &it.at); err != nil {
			rows.Close()
			return 0, err
		}
		items = append(items, it)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	for _, it := range items {
		h := rowHash(prev, it.id, it.action, it.targetType, it.targetID, it.ip, it.meta, it.at)
		if _, err := tx.Exec(ctx, `UPDATE audit_logs SET prev_hash = $2, hash = $3 WHERE id = $1`, it.id, prev, h); err != nil {
			return 0, err
		}
		prev = h
	}
	return len(items), tx.Commit(ctx)
}

// RunSealer sela a trilha a cada minuto até o contexto acabar.
func RunSealer(ctx context.Context, pool *pgxpool.Pool) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		for {
			n, err := Seal(ctx, pool)
			if err != nil {
				if ctx.Err() == nil {
					slog.Error("selando a auditoria", "err", err)
				}
				break
			}
			if n < sealBatch {
				break
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// Verification é o resultado de Verify.
type Verification struct {
	OK       bool   `json:"ok"`
	Checked  int    `json:"checked"`            // linhas seladas conferidas
	BrokenAt int64  `json:"brokenAt,omitempty"` // id da primeira linha alterada ou fora da cadeia
	Reason   string `json:"reason,omitempty"`   // o que não bateu
	Unsealed int    `json:"unsealed"`           // linhas recentes ainda sem selo (normal: até ~2 minutos)
	Preseal  int    `json:"beforeChain"`        // linhas anteriores ao encadeamento (sem selo)
}

// Verify confere a cadeia inteira: cada selo recalculado, cada prev_hash igual ao selo anterior, e nenhuma linha sem selo no meio.
func Verify(ctx context.Context, pool *pgxpool.Pool) (Verification, error) {
	v := Verification{OK: true}
	rows, err := pool.Query(ctx, `SELECT `+rowCols+`, prev_hash, hash FROM audit_logs ORDER BY id`)
	if err != nil {
		return v, err
	}
	defer rows.Close()
	var prev []byte
	started := false
	var gapAt int64
	for rows.Next() {
		var id int64
		var action, tt, tid, ip, meta string
		var at time.Time
		var prevStored, hash []byte
		if err := rows.Scan(&id, &action, &tt, &tid, &ip, &meta, &at, &prevStored, &hash); err != nil {
			return v, err
		}
		if hash == nil {
			if started {
				if gapAt == 0 {
					gapAt = id
				}
				v.Unsealed++
			} else {
				v.Preseal++
			}
			continue
		}
		if !started {
			started = true
		}
		if gapAt != 0 && v.OK {
			// Houve linha sem selo antes desta já selada: ficou fora da cadeia (gravada com atraso) ou foi inserida depois.
			v.OK, v.BrokenAt, v.Reason = false, gapAt, "linha sem selo no meio da cadeia"
		}
		if !bytes.Equal(prevStored, prev) && v.OK {
			v.OK, v.BrokenAt, v.Reason = false, id, "o selo anterior não confere (linha apagada ou alterada)"
		}
		if want := rowHash(prev, id, action, tt, tid, ip, meta, at); !bytes.Equal(want, hash) && v.OK {
			v.OK, v.BrokenAt, v.Reason = false, id, "o conteúdo da linha foi alterado"
		}
		prev = hash
		v.Checked++
	}
	return v, rows.Err()
}
