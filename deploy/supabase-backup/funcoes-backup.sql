-- Rodar no projeto chathm-backup depois do setup-backup.sql. Cópia das migrações "backup_funcoes" e "backup_restore_test_e_md5" aplicadas em 09/12/2026.
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS backup;
REVOKE ALL ON SCHEMA backup FROM PUBLIC;
CREATE TABLE IF NOT EXISTS backup.runs (
  id bigserial PRIMARY KEY, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  snapshot text, tables int, rows bigint, bytes bigint, status text NOT NULL DEFAULT 'running', detail text);
CREATE TABLE IF NOT EXISTS backup.restore_log (id bigserial PRIMARY KEY, quando timestamptz DEFAULT now(), etapa text, resultado text);

-- Copia todas as tabelas de produção para um schema datado e confere contagem + md5 do conteúdo de cada uma.
-- Chamar em REPEATABLE READ: o postgres_fdw repassa o nível e a cópia inteira enxerga o mesmo instante.
CREATE OR REPLACE FUNCTION backup.run(keep int DEFAULT 3) RETURNS text
LANGUAGE plpgsql SET search_path = public, extensions AS $$
DECLARE
  snap text := 'snap_' || to_char(now() AT TIME ZONE 'utc', 'YYYYMMDD_HH24MI');
  t record; o record; n bigint; r bigint; ms text; mp text; tot bigint := 0; cnt int := 0; run_id bigint; bad text := ''; sz bigint;
BEGIN
  INSERT INTO backup.runs(snapshot) VALUES (snap) RETURNING id INTO run_id;
  BEGIN
    FOR o IN SELECT nspname FROM pg_namespace WHERE nspname LIKE 'snap\_%' ORDER BY nspname DESC OFFSET greatest(keep - 1, 0) LOOP
      EXECUTE format('DROP SCHEMA %I CASCADE', o.nspname);
    END LOOP;
    DROP SCHEMA IF EXISTS fdw_prod CASCADE;
    CREATE SCHEMA fdw_prod;
    IMPORT FOREIGN SCHEMA public FROM SERVER prod INTO fdw_prod;
    EXECUTE format('CREATE SCHEMA %I', snap);
    FOR t IN SELECT foreign_table_name AS nome FROM information_schema.foreign_tables WHERE foreign_table_schema = 'fdw_prod' ORDER BY 1 LOOP
      EXECUTE format('CREATE TABLE %I.%I AS SELECT * FROM fdw_prod.%I', snap, t.nome, t.nome);
      EXECUTE format('SELECT count(*), md5(coalesce(string_agg(x::text, E''\n'' ORDER BY x::text), '''')) FROM %I.%I x', snap, t.nome) INTO n, ms;
      EXECUTE format('SELECT count(*), md5(coalesce(string_agg(x::text, E''\n'' ORDER BY x::text), '''')) FROM fdw_prod.%I x', t.nome) INTO r, mp;
      IF n <> r OR ms <> mp THEN bad := bad || t.nome || ' '; END IF;
      tot := tot + n; cnt := cnt + 1;
    END LOOP;
    IF cnt < 10 THEN RAISE EXCEPTION 'só % tabelas copiadas; esperado dezenas', cnt; END IF;
    IF bad <> '' THEN RAISE EXCEPTION 'conteúdo diferente da produção em: %', bad; END IF;
    SELECT coalesce(sum(pg_total_relation_size(c.oid)), 0) INTO sz
      FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace WHERE s.nspname = snap AND c.relkind = 'r';
    UPDATE backup.runs SET finished_at = now(), tables = cnt, rows = tot, bytes = sz, status = 'ok' WHERE id = run_id;
    RETURN format('ok %s: %s tabelas, %s linhas, %s bytes (conteúdo conferido por md5)', snap, cnt, tot, sz);
  EXCEPTION WHEN OTHERS THEN
    UPDATE backup.runs SET finished_at = now(), status = 'falhou', detail = SQLERRM WHERE id = run_id;
    RETURN 'FALHOU: ' || SQLERRM;
  END;
END $$;

-- Conferência rápida do snapshot mais recente (idade, migração, usuários, mensagens).
CREATE OR REPLACE FUNCTION backup.verify() RETURNS TABLE(snapshot text, idade interval, tabelas int, linhas bigint, migracao bigint, usuarios bigint, mensagens bigint, bytes bigint, ok boolean)
LANGUAGE plpgsql SET search_path = public, extensions AS $$
DECLARE s text; m bigint; u bigint; g bigint; r backup.runs;
BEGIN
  SELECT * INTO r FROM backup.runs WHERE status = 'ok' ORDER BY id DESC LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;
  s := r.snapshot;
  EXECUTE format('SELECT coalesce(max(version_id),0) FROM %I.goose_db_version WHERE is_applied', s) INTO m;
  EXECUTE format('SELECT count(*) FROM %I.users', s) INTO u;
  EXECUTE format('SELECT count(*) FROM %I.messages', s) INTO g;
  RETURN QUERY SELECT s, now() - r.finished_at, r.tables, r.rows, m, u, g, r.bytes,
                      (m > 0 AND u > 0 AND r.tables >= 10 AND now() - r.finished_at < interval '36 hours');
END $$;

-- Ensaio de restauração (veja docs/backup.md): demora ~10 s; rode pelo pg_cron se a ferramenta de SQL estourar o tempo.
-- restore_test() recria a estrutura REAL da produção no schema restore_test, carrega o snapshot, aplica as FKs depois da carga e compara md5 por tabela.
-- (O corpo completo está na migração "backup_restore_test_e_md5" do projeto chathm-backup.)
