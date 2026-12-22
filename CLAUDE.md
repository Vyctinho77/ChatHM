# ChatHM: instruções para sessões do Claude Code

## Antes de começar: confira a versão

A versão atual do código é a `main`. Uma sessão já trabalhou horas numa cópia de um mês antes porque partiu de um branch antigo.

```bash
git fetch origin main
git rev-list --count HEAD..origin/main
```

- Se o resultado não for `0`, traga a `main` (`git merge origin/main`) **antes** de ler ou mudar o código.
- Todo branch novo parte da `main`, e todo PR vai para a `main`, nunca para outro branch de trabalho.
- Antes de mexer numa área, veja se há PR aberto sobre ela, para não refazer nem conflitar.

## Onde está cada coisa

- `apps/web`: React + TypeScript (`docs/frontend.md`). `VITE_DEMO=1` abre a demonstração, com dados fictícios: ela roda o
  código do branch atual, não uma versão separada.
- `backend`: API em Go (`docs/architecture.md`, `docs/api.md`); migrações em `backend/migrations`.
- Publicação em produção: `docs/deploy-claude.md`. Só com pedido explícito do dono.

## Antes de enviar

- `backend`: `gofmt -l .`, `go vet ./...` e `go test ./...` com `TEST_DATABASE_URL` apontando para um Postgres de teste.
- `apps/web`: `npx tsc -b --noEmit`, `npx eslint .` e `npx vitest run`.
- Atualize o documento em `docs/` quando o comportamento mudar.
