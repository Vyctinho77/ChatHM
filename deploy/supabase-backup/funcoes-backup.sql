-- Rodar no projeto chathm-backup depois do setup-backup.sql. Cópia das migrações "backup_funcoes" e "backup_restore_test_e_md5" aplicadas em 09/12/2026; backup.run e backup.resumo_sql trocados pelo conferidor por resumo (menos tráfego).
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS backup;
REVOKE ALL ON SCHEMA backup FROM PUBLIC;
CREATE TABLE IF NOT EXISTS backup.runs (
  id bigserial PRIMARY KEY, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  snapshot text, tables int, rows bigint, bytes bigint, status text NOT NULL DEFAULT 'running', detail text);
CREATE TABLE IF NOT EXISTS backup.restore_log (id bigserial PRIMARY KEY, quando timestamptz DEFAULT now(), etapa text, resultado text);

-- Resumo de uma tabela (contagem + somas por coluna) numa SÓ linha. Roda igual na produção (via postgres_fdw, que EMPURRA o
-- agregado para lá: só uma linha volta pela rede) e na cópia local, e as duas linhas são comparadas.
-- Só usa agregados que o postgres_fdw empurra e que dão o mesmo resultado nos dois lados (sem float, sem ::text):
--   texto -> sum(hashtext), inteiro/numeric -> sum, bytea -> sum(length), bool -> count filter, resto -> count(col) e min/max de datas.
CREATE OR REPLACE FUNCTION backup.resumo_sql(rel regclass) RETURNS text
LANGUAGE sql STABLE AS $$
  WITH cols AS (
    SELECT a.attnum, a.attname, ty.typname FROM pg_attribute a JOIN pg_type ty ON ty.oid = a.atttypid
    WHERE a.attrelid = rel AND a.attnum > 0 AND NOT a.attisdropped
  ), aggs AS (
    -- Cada item é um agregado puro (sem cast nem concatenação): é isso que deixa o postgres_fdw empurrá-lo inteiro para a produção.
    SELECT attnum, 1 AS k, CASE
        WHEN typname IN ('text', 'varchar', 'bpchar') THEN format('sum(hashtext(%I))', attname)
        WHEN typname IN ('int2', 'int4', 'int8', 'numeric') THEN format('sum(%I)', attname)
        WHEN typname = 'bytea' THEN format('sum(length(%I))', attname)
        WHEN typname = 'bool' THEN format('count(*) FILTER (WHERE %I)', attname)
        ELSE format('count(%I)', attname) END AS expr FROM cols
    UNION ALL SELECT attnum, 2, format('min(%I)', attname) FROM cols WHERE typname IN ('timestamptz', 'timestamp', 'date')
    UNION ALL SELECT attnum, 3, format('max(%I)', attname) FROM cols WHERE typname IN ('timestamptz', 'timestamp', 'date')
  )
  SELECT format('SELECT row(s.n%s)::text FROM (SELECT count(*) AS n%s FROM %s) s',
    coalesce(', ' || string_agg(format('s.a%s_%s', attnum, k), ', ' ORDER BY attnum, k), ''),
    coalesce(', ' || string_agg(format('%s AS a%s_%s', expr, attnum, k), ', ' ORDER BY attnum, k), ''),
    rel) FROM aggs;
$$;

-- Copia todas as tabelas de produção para um schema datado e confere cada uma por um RESUMO calculado na produção (não relê a tabela).
-- Chamar em REPEATABLE READ: o postgres_fdw repassa o nível e a cópia inteira enxerga o mesmo instante (o resumo remoto também).
CREATE OR REPLACE FUNCTION backup.run(keep int DEFAULT 3) RETURNS text
LANGUAGE plpgsql SET search_path = public, extensions AS $$
DECLARE
  snap text := 'snap_' || to_char(now() AT TIME ZONE 'utc', 'YYYYMMDD_HH24MI');
  t record; o record; n bigint; ms text; mp text; tot bigint := 0; cnt int := 0; run_id bigint; bad text := ''; sz bigint;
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
      EXECUTE backup.resumo_sql(format('%I.%I', snap, t.nome)::regclass) INTO ms;
      EXECUTE backup.resumo_sql(format('fdw_prod.%I', t.nome)::regclass) INTO mp;
      IF ms IS DISTINCT FROM mp THEN bad := bad || t.nome || ' '; END IF;
      EXECUTE format('SELECT count(*) FROM %I.%I', snap, t.nome) INTO n;
      tot := tot + n; cnt := cnt + 1;
    END LOOP;
    IF cnt < 10 THEN RAISE EXCEPTION 'só % tabelas copiadas; esperado dezenas', cnt; END IF;
    IF bad <> '' THEN RAISE EXCEPTION 'resumo diferente da produção em: %', bad; END IF;
    SELECT coalesce(sum(pg_total_relation_size(c.oid)), 0) INTO sz
      FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace WHERE s.nspname = snap AND c.relkind = 'r';
    UPDATE backup.runs SET finished_at = now(), tables = cnt, rows = tot, bytes = sz, status = 'ok' WHERE id = run_id;
    RETURN format('ok %s: %s tabelas, %s linhas, %s bytes (conferido por resumo calculado na produção)', snap, cnt, tot, sz);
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
