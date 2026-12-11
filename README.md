# ChatHM

Central web de atendimento para escritórios contábeis, conectada ao WhatsApp por QR Code: recebe as mensagens dos clientes,
classifica e distribui por equipe, e deixa agentes de IA (Grok, Claude e outros, por MCP) trabalharem junto da equipe, sempre dentro de paredes
que o servidor aplica.

> **Estado em 08/12/2026:** em produção em um escritório, com a versão publicada no commit `53e954f` e o banco na migração **50**.
> É um produto de **uma instância por escritório** (cada cliente tem o próprio servidor, banco e número de WhatsApp).
> Maturidade por área, riscos e o que falta: [`docs/maturidade.md`](docs/maturidade.md).

## O que o sistema faz hoje

- **Atendimento:** conversas em tempo real, filas por equipe, classificação por palavras-chave, atribuição atômica ao primeiro que responde,
  transferência, adiar, lembretes, participantes extras, etiquetas, busca, grupos, reações, figurinhas.
- **Mídia:** texto, áudio (gravação no navegador e transcrição local com whisper), imagens (com HD), documentos com prévia de PDF, localização e anexos
  cifrados em repouso.
- **Equipe:** perfis admin/gestor/atendente, equipes, presença, chat interno, agenda de compromissos e prazos, troca rápida de perfil.
- **Escrita:** corretor de acentos e erros de digitação no campo de mensagem, com medição de uso.
- **Agentes de IA** (`/integracoes/mcp`, tela "Agentes de IA"): servidor MCP (Streamable HTTP, token Bearer) com **perfis** derivados dos escopos
  (leitor, operador, atendente, financeiro, completo), **raias** (atendente autônomo com paredes), **envios automáticos e cobranças** com regras do
  servidor, botão de **silenciar a IA** por conversa e política de **presença** (respeitar ou coexistir com a equipe). A IA nunca vê CPF e outros
  dados sensíveis de pessoa física, nem segredos. Conexão guiada para o Grok (`allowed_tools` pronto). Detalhes em [`docs/mcp-blueprint-v2.md`](docs/mcp-blueprint-v2.md).
- **Operação:** instalação por código de uso único, entrega da instância a outro cliente, MFA obrigatório para administrador em produção.

## Estrutura

```
.
├── apps/
│   └── web/                 # React 19 + TypeScript + Vite + Tailwind v4 + TanStack Query
├── backend/                 # Monólito modular em Go (chi + pgx), 22 pacotes
│   ├── cmd/
│   │   ├── api/             # servidor HTTP/WebSocket (serve também o front compilado)
│   │   └── migrate/         # CLI de migrações (goose)
│   ├── internal/
│   │   ├── app/  config/  httpapi/  platform/   # montagem, ambiente, roteador, banco/cripto/testes
│   │   ├── auth/  users/  teams/  audit/        # login, sessões, MFA, perfis, equipes, auditoria
│   │   ├── conversations/  segments/  tags/     # contatos, conversas, mensagens, filas, classificador, etiquetas
│   │   ├── whatsapp/  media/  storage/  transcribe/   # provedor WhatsApp, mídia, anexos cifrados, whisper
│   │   ├── realtime/                            # WebSocket e presença da equipe
│   │   ├── agenda/  internalchat/  writing/     # agenda, chat interno, medição do corretor
│   │   ├── aiaccess/                            # servidor MCP, tokens, perfis, máscara de dados (egress único)
│   │   ├── automation/                          # envios automáticos, cobranças, raias, atendente autônomo
│   │   └── instance/                            # instalação, entrega da instância
│   └── migrations/          # 50 migrações SQL versionadas e reversíveis (embutidas no binário)
├── assets/                  # originais de mídia: fundos/ (papéis de parede) e sonoros/ (efeitos)
├── deploy/                  # compose de produção (Caddy/Supabase/Hostinger/Cloudflare) e scripts de troca
├── docs/                    # documentação (índice abaixo)
├── scripts/                 # dev (npm run dev), listener da IA (chathm-listen), geradores do dicionário
├── docker-compose.yml       # Postgres + MinIO (dev)
└── Makefile
```

## Pré-requisitos

- Go 1.26+
- Node 22+ e pnpm 10 (`corepack enable`)
- Windows: o modo de desenvolvimento prepara PostgreSQL local automaticamente.
- Linux/macOS: Docker + Docker Compose, ou PostgreSQL local.

## Primeiros passos

No Windows, `npm run dev` prepara o PostgreSQL local e inicia o app sem Docker.
O fluxo `make` abaixo é a alternativa baseada em Docker.

```bash
make setup        # pnpm install, go mod download, cria .env com ENCRYPTION_KEY
make up           # Postgres (5432) e MinIO (9000 / console 9001)
make create-admin email=admin@escritorio.com.br name="Admin"   # pede a senha (mín. 12)
make api          # API em http://localhost:8080 (AUTO_MIGRATE=true aplica migrações)
                  # sem celular? WHATSAPP_PROVIDER=fake no .env simula conexão e mensagens
make web          # Frontend em http://localhost:5173 (proxy /api → :8080)
```

Verificação rápida: `curl localhost:8080/healthz` e `curl localhost:8080/readyz`.

## Comandos

Com as dependências instaladas, execute na raiz para iniciar o banco de
desenvolvimento, o backend e o frontend:

```bash
npm run dev
```

A API fica em http://localhost:8080 e o frontend em http://localhost:5173.
O frontend aguarda a API e o banco ficarem prontos antes de iniciar, evitando
erros de proxy durante a compilação inicial do Go.
O comando usa **`.env.development.local`**, criado a partir de
`.env.development.example`, com uma chave de criptografia própria. Ele não carrega
o `.env` de produção e recusa bancos remotos ou bancos sem o sufixo `_dev`/`_test`.
Mesmo se o terminal tiver `DATABASE_URL` de produção, o processo de desenvolvimento
usa o endereço local do arquivo de desenvolvimento.

O banco é `chathm_dev`, em `127.0.0.1:5433`. No Windows sem Docker, os binários
PostgreSQL 17.11 são baixados do distribuidor oficial EDB e os dados ficam em
`.local/pgdata-17`, sem serviço global ou privilégios de administrador. Com Docker,
é usado `docker-compose.dev.yml`, com volume exclusivo. Os dados persistem ao parar
e iniciar novamente. `npm run db:up` inicia o banco e `npm run db:down` apenas o para.

O WhatsApp é **simulado** por padrão e os anexos ficam em `.local/attachments`.
Assim, desenvolver não reconecta a conta do WhatsApp usada no deploy, nem usa os
arquivos, usuários ou migrações do Supabase em produção. O banco local começa
vazio e recebe suas próprias migrações; configure o escritório pela tela inicial.
As configurações e arquivos em `deploy/` continuam destinados ao servidor publicado.
Use `Ctrl+C` para encerrar a API e o frontend.

O login fica salvo neste navegador por até **30 dias**, inclusive ao fechá-lo.
O app restaura a sessão pelo cookie HttpOnly, sem guardar senha ou código do
autenticador. “Sair”, expiração e revogação pelo administrador encerram o acesso.
`SESSION_TTL=720h` e `SESSION_IDLE_TIMEOUT=720h` controlam a duração; ambientes
com valores antigos no `.env` precisam atualizar essas variáveis e reiniciar a API.
Sessões já emitidas mantêm a validade anterior até um novo login.
A sessão **renova com o uso**: quem abre o app ao menos uma vez a cada 30 dias não precisa entrar de novo, até o teto de
`SESSION_MAX_LIFETIME=2160h` (90 dias) desde o login. Se o navegador estiver configurado para apagar cookies ao fechar, o login
salvo não sobrevive a isso (é uma configuração do navegador, não do ChatHM).

| Comando | O que faz |
|---|---|
| `make test` | Testes Go (`-race`, integração no Postgres do compose) e web (Vitest) |
| `make lint` | `go vet`, ESLint, typecheck |
| `make migrate-up` / `migrate-down` / `migrate-status` | Migrações |
| `make migrate-new name=create_users` | Nova migração SQL |
| `make build` | Binários Go e bundle web |
| `docker compose --profile full up` | Sobe também a API containerizada |

## Qualidade e testes

- **Go:** ~322 testes (HTTP real contra PostgreSQL real, um banco isolado por teste), `go vet`, `gofmt` e `-race` no CI.
- **Web:** 64 arquivos de teste (425 casos, Vitest), ESLint, `tsc` e `vite build` no CI.
- **Migrações:** o CI desce e sobe o ciclo completo (50 migrações) a cada mudança.
- **Antes de publicar:** rode também `pnpm --filter @chathm/web exec vite build`. O `tsc` e o Vitest não pegaram um import de pacote inexistente
  na publicação de 07/12; só o `vite build` (o mesmo passo da imagem) pegou.
- **Não existe ainda:** teste E2E em navegador contra o servidor real, métricas/alertas e backup automático com restauração testada (veja `docs/maturidade.md`).

## Documentação

| Assunto | Onde |
|---|---|
| **Maturidade e riscos (leia primeiro)** | [`docs/maturidade.md`](docs/maturidade.md) |
| Escopo original do MVP, fases 1–5 e o que cada uma entregou | [`docs/blueprint.md`](docs/blueprint.md) |
| Arquitetura, decisões e módulos | [`docs/architecture.md`](docs/architecture.md) · API: [`docs/api.md`](docs/api.md) · Frontend: [`docs/frontend.md`](docs/frontend.md) |
| WhatsApp, filas e classificação | [`docs/whatsapp.md`](docs/whatsapp.md) · [`docs/queues.md`](docs/queues.md) · [`docs/atendimento-participantes.md`](docs/atendimento-participantes.md) |
| Perfis, presença, equipe | [`docs/perfis.md`](docs/perfis.md) · [`docs/presenca.md`](docs/presenca.md) · [`docs/troca-de-perfil.md`](docs/troca-de-perfil.md) |
| Chat, mídia e escrita | [`docs/audio.md`](docs/audio.md) · [`docs/pdf-preview.md`](docs/pdf-preview.md) · [`docs/emojis.md`](docs/emojis.md) · [`docs/figurinhas.md`](docs/figurinhas.md) · [`docs/corretor.md`](docs/corretor.md) · [`docs/chat-interno.md`](docs/chat-interno.md) |
| Agenda, adiar, lembretes | [`docs/agenda.md`](docs/agenda.md) · [`docs/adiamento.md`](docs/adiamento.md) · [`docs/lembretes.md`](docs/lembretes.md) |
| **Agentes de IA (vigente)** | [`docs/mcp-blueprint-v2.md`](docs/mcp-blueprint-v2.md) |
| Agentes de IA (histórico, antes da v2) | [`docs/mcp.md`](docs/mcp.md) · [`docs/mcp-automacao.md`](docs/mcp-automacao.md) · [`docs/mcp-raia.md`](docs/mcp-raia.md) · [`docs/mcp-autonomia-grok.md`](docs/mcp-autonomia-grok.md) |
| Publicar (servidor, Supabase, Cloudflare, Hostinger) | [`docs/deploy.md`](docs/deploy.md) · roteiro para o Claude: [`docs/deploy-claude.md`](docs/deploy-claude.md) |
| Visual: ícones, tipografia, sons | [`docs/icones.md`](docs/icones.md) · [`docs/tipografia.md`](docs/tipografia.md) · [`docs/sons.md`](docs/sons.md) |

## Roadmap

As cinco fases do blueprint original (fundação, WhatsApp, filas, chat completo, validação) estão entregues, exceto parte da última
(validação operacional). O que está aberto, em ordem de prioridade:

1. **Operação segura:** backup automático com teste de restauração, métricas/alertas e E2E em navegador (a fase 5 do blueprint, ainda incompleta).
2. **Retenção e LGPD:** política de retenção/exclusão de mensagens e anexos e procedimento de incidente documentado.
3. **Agentes de IA:** medir o uso real depois da v2 (telemetria já coletada), validar Claude, ChatGPT e Gemini um por vez, decidir como acordar a IA sem
   webhook (o `chathm-listen` e `GET /mcp/replies` seguem), 👍/👎 nas respostas e o muro de dados secretos para tokens sem raia.
4. **Mensagens:** figurinhas próprias, tons de pele e lista de quem reagiu; corretor: sugestões nos casos ambíguos e vocabulário do escritório.
5. **WhatsApp oficial:** a interface `Provider` já permite trocar o adaptador não oficial (whatsmeow) pela API oficial, se o risco de restrição do número pesar.

## Contribuindo

Fluxo de branches, padrão de commits e checklist de PR: [`CONTRIBUTING.md`](CONTRIBUTING.md).
