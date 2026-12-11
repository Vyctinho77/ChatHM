# Contribuindo com o ChatHM

## Branches

- `main` é a única branch permanente. Ela sempre compila, passa no CI e pode ir para produção.
- Todo trabalho acontece numa branch curta, criada a partir da `main` e apagada depois do merge.
- Nome da branch: `tipo/descricao-curta`, em minúsculas e com hífens:

| Tipo | Uso | Exemplo |
| --- | --- | --- |
| `feat/` | funcionalidade nova | `feat/chat-interno` |
| `fix/` | correção de bug | `fix/audio-safari` |
| `chore/` | manutenção, dependências, CI | `chore/atualiza-go` |
| `docs/` | só documentação | `docs/guia-deploy` |
| `refactor/` | mudança interna sem alterar comportamento | `refactor/fila-atendimento` |

Branches criadas por agentes (`claude/...`) seguem o mesmo fluxo: viram PR para a `main` e são apagadas após o merge.

## Commits

Use mensagens curtas no imperativo, com prefixo do tipo ([Conventional Commits](https://www.conventionalcommits.org/pt-br/)):

```
feat: adiciona chat interno da equipe
fix(audio): corrige duração no Safari
docs: explica restauração do backup
```

## Pull requests

1. Abra o PR contra a `main`, preenchendo o template.
2. O CI (`backend` e `web`) precisa passar.
3. Prefira PRs pequenos. Evite empilhar uma branch sobre outra: faça merge da primeira antes.
4. Depois do merge, apague a branch (o GitHub pode fazer isso sozinho em *Settings → General → Automatically delete head branches*).

## Antes de abrir o PR

```bash
make lint      # lint e typecheck
make test      # testes Go (com Postgres) e web
```

## Documentação

Cada funcionalidade relevante tem um arquivo em `docs/`. O índice fica no [README](README.md#documentação).
