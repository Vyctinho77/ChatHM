# API

> Documentado em detalhe: fases 1 a 4 (sessão, instância, usuários, equipes, WhatsApp, conversas, anexos, busca, filas, etiquetas, tempo real). As rotas acrescentadas depois estão
> resumidas na seção **Rotas posteriores** no fim; o inventário completo está no código (`Routes()` de cada módulo em `backend/internal/*`).

Base: `/api/v1`. Todas as respostas são JSON. Erros seguem o formato:

```json
{ "error": { "code": "validation_failed", "message": "Dados inválidos.", "fields": { "email": "E-mail inválido." } } }
```

## Sessão e segurança (contrato com o frontend)

- **Cookie de sessão** `chathm_session`: `HttpOnly`, `SameSite=Strict`, `Secure` em produção. O frontend não lê nem manipula o cookie; basta usar `credentials: "include"` (ou mesma origem).
- **CSRF**: `login`, `me`, `mfa/verify` e `mfa/enable` devolvem `csrfToken`. Toda requisição `POST/PUT/PATCH/DELETE` autenticada deve enviar o cabeçalho `X-CSRF-Token: <csrfToken>`. Guarde o token em memória e atualize-o a cada resposta que o trouxer (ele muda após o MFA).
- **Origin**: requisições que alteram estado precisam vir de uma origem em `ALLOWED_ORIGINS`.
- **Content-Type**: corpos devem ser `application/json` (caso contrário, `415`).
- **Expiração**: o cookie é persistente (sobrevive a fechar o navegador) e vale `SESSION_TTL` (padrão 720h = 30 dias) a partir do último uso: a sessão **renova com o uso** (no máximo uma vez por dia, reemitindo o cookie) até o teto `SESSION_MAX_LIFETIME` desde o login (padrão 2160h = 90 dias; `<= SESSION_TTL` desliga a renovação). Sem uso por `SESSION_IDLE_TIMEOUT` (padrão 720h) ela também expira. Qualquer `401 unauthenticated` → redirecionar para o login.

O cadastro por conta própria (`POST /auth/register`) vem **desligado** (`ALLOW_SELF_REGISTER=false`; responde `404 registration_disabled`).
Ligado, cria um atendente **inativo**, sem equipe e **sem sessão** (`202 {pending: true}`): a pessoa só consegue entrar
depois que um administrador ativar a conta em Equipe. Não aceita perfil nem equipes no corpo. Exige senha de 12 a 128
caracteres e permite até cinco tentativas por IP a cada 15 minutos. `GET /auth/options` (público) informa `{selfRegister}`
para a tela de entrada mostrar ou esconder "Solicitar acesso". O caminho normal é o administrador criar o acesso (`POST /users`).
As permissões existentes de atendente se aplicam imediatamente, incluindo filas
gerais ou sem equipe; o cadastro não cria um escritório separado.

### Estados após o login

| `mfaRequired` | `mfaSetupRequired` | O que a interface deve fazer |
|---|---|---|
| `false` | `false` | Entrar no painel. |
| `true` | — | Pedir o código de 6 dígitos → `POST /auth/mfa/verify`. |
| `false` | `true` | Admin sem MFA (política exige): `POST /auth/mfa/setup` → exibir QR do `otpauthUrl` → `POST /auth/mfa/enable`. |

Enquanto um desses estados estiver pendente, as demais rotas respondem `403` com `mfa_required` ou `mfa_setup_required`.

## Instância do escritório (instalação, token e autenticador)

Um escritório por servidor. Nada exige o terminal.

1. **Instalação inicial (só sem administrador)** — `GET /auth/options` devolve `needsSetup: true` e a tela de entrada mostra o QR do
   WhatsApp: `POST /setup/whatsapp/connect {installCode?}` inicia o pareamento e devolve uma `key`; `POST /setup/whatsapp/status {key}` devolve
   estado e QR (só a tela que iniciou, pela `key`). Com o WhatsApp conectado: `POST /setup/start {name, email, installCode?}` →
   `{secret, otpauthUrl, token}` e `POST /setup/finish {token, code}` cria o **administrador** (autenticador ativo), abre a sessão e devolve
   `recoveryCodes` (8, uma vez). Existindo um administrador, todas essas rotas respondem `409 setup_done`: **o backend recusa o
   pareamento por essa tela**. Reconectar depois é dentro do app (`/whatsapp/connect`, admin logado). `SETUP_TOKEN` (opcional) exige um
   código de instalação, útil se o servidor ficar exposto antes do primeiro acesso.
2. **Token do escritório** — nasce junto com o administrador (`XXXX-XXXX-XXXX`, cifrado no banco). Admin: `GET /office/access`,
   `POST /office/access/rotate` (gera outro; contas já criadas continuam), `PATCH /office/access {allowedDomain}` (restringe o domínio do
   e-mail; vazio libera). Aparece em Equipe → "Acesso da equipe".
3. **Equipe entra com o token (aprovação automática)** — `POST /auth/join/start {name, email, officeToken}` → `{secret, otpauthUrl, token}`;
   `POST /auth/join/finish {officeToken, token, code}` cria a conta **ativa**, atendente, sem equipe, com autenticador, e devolve
   `recoveryCodes`. `401 invalid_token`, `409 email_unavailable`, `422` (e-mail fora do domínio permitido), `429` após falhas (mesmo limite
   do login). O token só serve para criar a conta; depois a credencial é o autenticador. Quem entra por token não tem equipe: o gestor
   a define em Equipe, e até lá só vê a fila geral sem responsável.
   Aparelhos: `GET /auth/devices` → `{devices:[{id,createdAt,lastSeenAt,ip,userAgent,current}]}`; `DELETE /auth/devices/{id}` encerra uma sessão (404 para id de outra pessoa); `POST /auth/devices/revoke-others` → `{revoked}`.
   Administração: `GET /admin/audit/verify` confere a cadeia de hash do `audit_logs`.

4. **Login**: `POST /auth/login {email, code}` — `code` é o TOTP de 6 dígitos (cada código vale uma vez) ou um código de recuperação
   (uso único). Senha continua para contas antigas.
   Entrar por cima de uma sessão aberta no mesmo navegador (troca de perfil, ver `troca-de-perfil.md`) guarda a sessão anterior em um segundo cookie
   `httpOnly` e responde `Clear-Site-Data: "cache"`. Voltar para um perfil guardado: `POST /auth/switch {email}` (401 `no_profile` se não há sessão
   guardada válida); `GET /auth/profiles` lista os e-mails guardados; `POST /auth/profiles/forget {email}` encerra e remove um.
5. **Celular perdido**: código de recuperação (`POST /auth/recovery-codes` gera outros 8) ou o administrador redefine em Equipe
   (`POST /users/{id}/invite`, gera um código pessoal que a pessoa usa em "Sou da equipe → código pessoal"). Convite pessoal:
   `POST /users/invite {email, name, role, teamIds}` (conta inativa até a pessoa configurar o autenticador).

Segredos do autenticador ficam cifrados (AES-256-GCM); antes de confirmados viajam num token lacrado e nunca são gravados.

## Autenticação

| Método | Rota | Acesso | Corpo | Resposta |
|---|---|---|---|---|
| POST | `/auth/login` | público | `{email, password}` | `200 Me` · `401 invalid_credentials` · `429 too_many_attempts` |
| POST | `/auth/register` | público (se habilitado) | `{name, email, password}` | `202 {pending}` · `404 registration_disabled` · `409 email_unavailable` · `422 validation_failed` · `429 too_many_attempts` |
| GET | `/auth/me` | sessão | — | `200 Me` |
| POST | `/auth/logout` | sessão | — | `204` |
| POST | `/auth/mfa/setup` | sessão | — | `200 {secret, otpauthUrl}` · `409 mfa_already_enabled` |
| POST | `/auth/mfa/enable` | sessão | `{code}` | `200 Me` · `422 invalid_code` |
| POST | `/auth/mfa/verify` | sessão | `{code}` | `200 Me` (cookie e CSRF rotacionados) · `422 invalid_code` · `429` após 5 erros (sessão encerrada) |
| POST | `/auth/password` | completo | `{currentPassword, newPassword}` | `204` (outras sessões encerradas) · `422` |

```ts
type Me = {
  user: { id: string; email: string; name: string; role: "admin" | "manager" | "agent"; theme: "light" | "dark" | "system"; chatAppearance: { wallpaper?: number; out?: string; in?: string }; signatureName: string; mfaEnabled: boolean };
  csrfToken: string;
  mfaRequired: boolean;
  mfaSetupRequired: boolean;
};
```

Limites contra força bruta: 5 falhas por e-mail (desde o último sucesso) ou 30 por IP em 15 min → `429` com `Retry-After`.

## Preferências do usuário

| Método | Rota | Acesso | Corpo | Resposta |
|---|---|---|---|---|
| PATCH | `/me/preferences` | completo | um ou mais de `{theme: "light" \| "dark" \| "system", chatAppearance: {wallpaper?: 0-100, out?: "#rrggbb", in?: "#rrggbb"}, signatureName: string}` | `200` com o que foi salvo. `signatureName` é o nome em negrito que o cliente vê acima das mensagens no WhatsApp (até 40 caracteres; letras, números, espaço e `. ' ( ) / & -`; vazio = nome da conta) |

## Usuários (somente admin)

| Método | Rota | Corpo | Resposta |
|---|---|---|---|
| GET | `/users` | — | `200 {users: User[]}` |
| POST | `/users` | `{email, name, password, role, teamIds?}` | `201 User` · `422` (e-mail duplicado, senha fraca, equipe inexistente) |
| GET | `/users/{id}` | — | `200 User` · `404` |
| PATCH | `/users/{id}` | `{name?, role?, isActive?}` | `200 User` · `409 last_admin` · `409 self_deactivate` |
| POST | `/users/{id}/password` | `{password}` | `204` (sessões do usuário encerradas) |

```ts
type User = {
  id: string; email: string; name: string; role: "admin" | "agent";
  isActive: boolean; mfaEnabled: boolean; lastLoginAt: string | null; createdAt: string;
  teams: { id: string; name: string }[];
};
```

Desativar um usuário encerra todas as sessões dele na hora. Mudanças de perfil valem já na próxima requisição.

## Equipes

Leitura: admin vê todas; atendente vê apenas as equipes de que participa (as outras respondem `404`). Escrita: só admin.

| Método | Rota | Acesso | Corpo | Resposta |
|---|---|---|---|---|
| GET | `/teams` | completo | — | `200 {teams: Team[]}` |
| GET | `/teams/{id}` | membro/admin | — | `200 Team` |
| GET | `/teams/{id}/members` | membro/admin | — | `200 {members: Member[]}` |
| POST | `/teams` | admin | `{name, description?}` | `201 Team` · `422` (nome duplicado, sem diferenciar maiúsculas) |
| PATCH | `/teams/{id}` | admin | `{name?, description?}` | `200 Team` |
| DELETE | `/teams/{id}` | admin | — | `204` |
| PUT | `/teams/{id}/members/{userId}` | admin | — | `204` (idempotente) |
| DELETE | `/teams/{id}/members/{userId}` | admin | — | `204` |

```ts
type Team = { id: string; name: string; description: string; memberCount: number; createdAt: string };
type Member = { userId: string; name: string; email: string; role: "admin" | "agent"; isActive: boolean; joinedAt: string };
```

## CLI de administração

```bash
make create-admin email=admin@escritorio.com.br name="Nome do Admin"
cd backend && go run ./cmd/admin reset-password -email usuario@escritorio.com.br
cd backend && go run ./cmd/admin reset-mfa -email admin@escritorio.com.br   # recuperação se perder o celular
```

## WhatsApp (Fase 2)

| Método | Rota | Acesso | Resposta |
|---|---|---|---|
| GET | `/whatsapp/connection` | completo | `200 Connection` (o QR só vem para admin) |
| POST | `/whatsapp/connect` | admin | `202 Connection` · `409 already_connected` · `502 provider_error` |
| POST | `/whatsapp/disconnect` | admin | `200 Connection` |
| POST | `/dev/whatsapp/inbound` | admin, só com provedor `fake` em development | `204` |

```ts
type Connection = {
  state: "disconnected" | "pending_qr" | "connected" | "error";
  phone: string; displayName: string; lastError?: string; connectedAt?: string;
  qr?: { code: string; expiresAt: string } | null; // somente admin
  simulator?: boolean;                               // somente admin
};
```

## Conversas

Todas as rotas respeitam a visibilidade por equipe ([`queues.md`](queues.md)); o que o usuário não pode ver responde `404`.

| Método | Rota | Corpo | Resposta |
|---|---|---|---|
| GET | `/conversations` | — | `200 {conversations: Conversation[]}` (300 mais recentes + 300 que esperam resposta há mais tempo + 300 adiadas; mais recentes primeiro, a tela ordena a fila por `waitingSince`) |
| GET | `/conversations/{id}` | — | `200 Conversation` · `404` |
| GET | `/conversations/{id}/messages` | — | `200 {messages: Message[], hasMore: boolean}` (até 300 mais recentes, em ordem cronológica; `?limit=` e `?before=<sentAt RFC 3339>` paginam para trás: a tela abre com `limit=50` e o "carregar mais" pede as anteriores; `hasMore` diz se ainda há mais antigas) |
| POST | `/conversations/{id}/messages` | `{id?: uuid, text}` | `201 Message` (nova) · `200 Message` (repetição) · `409 conversation_taken` · `409 conversation_closed` · `409 id_conflict` · `422` · `503 whatsapp_unavailable` |
| POST | `/conversations/{id}/read` | — | `204` |
| POST | `/conversations/{id}/close` | `{scope?: "all" \| "me", passTo?, shareReminder?}` (opcional; sem corpo = `all`) | `204` (`all`: responsável, gestor ou admin; `me`: responsável ou participante, que sai e passa o atendimento; idempotente) · `403` · `403 not_involved` · `422` |
| POST | `/conversations/{id}/reopen` | — | `204` (desfaz um encerramento de até 2 min; quem pode encerrar; idempotente) · `403` · `409 reopen_expired` · `409 conversation_reopened` (o cliente já abriu outro) |
| POST | `/conversations/{id}/transfer` | `{userId}` | `204` (responsável, admin ou conversa sem responsável) · `409 conversation_taken` · `409 conversation_closed` · `422` (pessoa inexistente/desativada) |
| GET | `/people` | — | `200 {people: {id, name, role, teams: string[]}[]}` — usuários ativos (qualquer autenticado; sem e-mail) |
| PUT | `/conversations/{id}/tags/{tagId}` | — | `204` (idempotente) · `404 tag_not_found` |
| DELETE | `/conversations/{id}/tags/{tagId}` | — | `204` |
| PATCH | `/contacts/{id}` | `{name?, company?, note?}` | `204` · `422` |

`Conversation.waitingSince` é o horário da primeira mensagem do cliente ainda sem resposta (ausente se já respondida); mensagens
seguintes não reiniciam a contagem, histórico importado não conta e envio que falhou não vale como resposta.

Conversas **encerradas não aparecem** em `GET /conversations` (o detalhe por id continua funcionando) e o servidor
publica `conversation.removed`. Quando o cliente volta, abre-se um novo atendimento (reclassificado). `GET .../messages`
devolve o histórico de todos os atendimentos do mesmo contato que o usuário pode ver; cada mensagem traz seu
`conversationId` (a interface mostra "Novo atendimento" na troca). Transferir encerra a atribuição atual com motivo
`transferred`, atribui à pessoa escolhida (status `in_progress`) e registra auditoria `conversation.transfer`.

### Anexos e localização (Fase 4)

`POST /conversations/{id}/messages` aceita, além de JSON de texto:

- **Localização** (JSON): `{id?, kind: "location", lat, lng, name?, address?}`.
- **Contatos** (JSON): `{id?, kind: "contact", contacts: [{name, phones: [...]}]}`: de 1 a 20 cartões, cada um com nome (até 100 caracteres) e 1 a 5 telefones (8 a 15 dígitos). No WhatsApp sai como cartão (vCard) ou, com vários, como "N contatos"; ao receber, a mensagem traz `contacts` no mesmo formato. Não leva legenda nem citação.
- **Anexo** (`multipart/form-data`): campos `id?`, `kind` (`image` \| `audio` \| `document`), `text` (legenda; não vale para áudio),
  `hd` (`true`: imagem original), `waveform` (JSON, 0–1) e o arquivo em `file`. `422` com `fields.file` (tipo/conteúdo
  inválido, vazio, executável, antivírus), `413` acima do limite (`MAX_ATTACHMENT_MB`, padrão 25), `503` se o WhatsApp está desconectado.

O tipo vem do **conteúdo**, não do nome. Imagens (JPEG, PNG, WebP) sem `hd` são reduzidas a 1600 px; com `hd` seguem
originais. Áudio de qualquer formato que o ffmpeg leia é convertido para Ogg/Opus (mensagem de voz). Reenviar com o mesmo `id`
(mensagem `failed`) tenta de novo **relendo o arquivo guardado** — não duplica.

`GET /attachments/{id}`: entrega o arquivo só se o usuário pode ver a conversa (`404` caso contrário; `401` sem sessão),
com `Cache-Control: private, no-store`, `nosniff` e CSP `sandbox`. Imagens e áudios são `inline`; o resto vai como
download (`application/octet-stream`). Não há URL pública nem assinada: a autorização é refeita a cada requisição.
A mensagem traz `url` quando tem arquivo. Mídia **recebida** é baixada em segundo plano: enquanto isso a mensagem
vem sem `url`; se falhar, `mediaState: "failed"` (ou `"blocked"` se não passou na verificação), e o WebSocket envia `message.updated`.

`POST .../messages` **assume o atendimento** quando a conversa não tem responsável. Envie o `id` (UUID gerado no
cliente): repetir a requisição não duplica. A resposta pode trazer `status: "failed"` se o WhatsApp recusou; reenviar
com o mesmo `id` tenta de novo.

`Conversation` e `Message` seguem os tipos de `apps/web/src/features/conversations/types.ts`. Campos novos:
`segment` (chave; `"geral"` = fila geral), `segmentName`, `classification` (`keyword` | `conflict` | `none`),
`tags` (nomes) e, nas mensagens enviadas, `deliveredAt`, `readAt`, `authorName`.

## Entrega da instância

`POST /office/handover {confirm: "ENTREGAR", code}` (admin com autenticador; `code` = código atual do app) desconecta o WhatsApp, apaga todos os dados
e os anexos, encerra todas as sessões e responde `{installCode}` (uso único, mostrado só aqui). `422` sem a confirmação ou com código inválido,
`409 mfa_not_enabled` sem autenticador. Depois, `GET /auth/options` volta a `needsSetup: true, setupCode: true` e só o código de entrega libera
`/setup/*` (o `SETUP_TOKEN` do servidor é ignorado enquanto houver um código pendente); o código é consumido ao concluir a instalação.

## Busca e início de conversa

| Método | Rota | Corpo | Resposta |
|---|---|---|---|
| GET | `/search?q=` | — | `200 {contacts: ContactRecord[], messages: MessageHit[]}` (mín. 2 caracteres) |
| POST | `/contacts/{id}/conversation` | — | `200 Conversation` · `409 conversation_taken` · `404` |
| POST | `/conversations/open` | `{phone, name?}` | `200 Conversation` · `409 conversation_taken` · `422` (telefone inválido) |
| GET | `/conversations/{id}/messages?limit=&before=` | — | até `limit` (padrão 300, máx. 5000) mensagens mais recentes, anteriores a `before` se informado; `hasMore` no corpo |

`/search` ignora acentos e maiúsculas, procura em nome/empresa/telefone dos contatos (3+ dígitos casam pedaços do número) e no
**conteúdo de todas as mensagens** (texto, legendas e nomes de arquivo) de atendimentos que a pessoa pode ver — a mesma regra de visibilidade
das conversas. Cada `MessageHit` traz `snippet`, `conversationId`, `contactId`, `closed` e `openConversationId` (o atendimento aberto do cliente,
onde o histórico aparece quando o atendimento do resultado já foi encerrado). Até 20 contatos e 40 mensagens, mais recentes primeiro.

Iniciar atendimento (`/contacts/{id}/conversation`, `/conversations/open`): quem pede vira o **responsável** e a conversa fica privada para a pessoa
e administradores até ela enviar a primeira mensagem ou encerrar (a conversa nasce sem mensagens, sem `lastMessage`). O destino do envio sai
do identificador do contato. Se o cliente já tem atendimento aberto, a chamada devolve o mesmo (idempotente); se é de outra pessoa que o requisitante
não vê, `409 conversation_taken`. `phone` aceita máscara; sem `+`, 10–11 dígitos ganham o `55`. A resposta do cliente cai na mesma conversa.
`GET /contacts` agora devolve `conversationId` só para atendimento **aberto** (clientes sem atendimento aberto mostram "Conversar").

## Segmentos (filas)

| Método | Rota | Acesso | Corpo | Resposta |
|---|---|---|---|---|
| GET | `/segments` | completo | — | `200 {segments}` (palavras-chave só para admin) |
| POST | `/segments` | admin | `{name, teamId?}` | `201 Segment` · `422` |
| PATCH | `/segments/{id}` | admin | `{name?, isActive?}` | `200 Segment` |
| PUT | `/segments/{id}/team` | admin | `{teamId: uuid \| null}` | `200 Segment` (null = sem equipe, visível a todos) |
| DELETE | `/segments/{id}` | admin | — | `204` (conversas voltam à fila geral) |
| POST | `/segments/{id}/keywords` | admin | `{phrase, priority?}` | `201 Keyword` · `422` (vazia, só palavras de ligação, duplicada, prioridade fora de 0–100) |
| PATCH | `/segments/{id}/keywords/{kid}` | admin | `{priority}` | `204` |
| DELETE | `/segments/{id}/keywords/{kid}` | admin | — | `204` |
| POST | `/segments/classify` | admin | `{text}` | `200 {segmentKey?, reason, matches[]}` |

```ts
type Segment = { id: string; key: string; name: string; teamId: string | null; teamName?: string;
                 isActive: boolean; keywords?: { id: string; phrase: string; priority: number }[] };
```

Excluir uma equipe vinculada a segmentos responde `409 team_in_use`.

## Etiquetas

| Método | Rota | Acesso | Corpo | Resposta |
|---|---|---|---|---|
| GET | `/tags` | completo | — | `200 {tags: {id, name, inUse}[]}` |
| POST | `/tags` | admin | `{name}` (vira MAIÚSCULAS) | `201` · `422` (duplicada) |
| PATCH | `/tags/{id}` | admin | `{name}` | `200` |
| DELETE | `/tags/{id}` | admin | — | `204` |

## Tempo real

`GET /api/v1/ws` (WebSocket; exige sessão completa e origem permitida). Mensagens do servidor:

```ts
{ type: "conversation.updated", data: Conversation }   // só para quem pode ver a conversa
{ type: "conversation.removed", data: { id: string } } // perdeu o acesso: remover da lista
{ type: "conversation.notice",  data: { id, kind: "closed_for_all" | "handed_over", by, contact } } // só para quem está no atendimento
{ type: "message.created",      data: Message }
{ type: "message.updated",      data: Message }        // recibos e falhas de envio
{ type: "whatsapp.status",      data: Omit<Connection, "qr" | "simulator"> }
{ type: "whatsapp.qr",          data: { code, expiresAt } | null }   // somente admin
```

A sessão é revalidada a cada minuto; logout ou desativação encerram a conexão (código `4401`).
O cliente reconecta com espera exponencial e, ao reconectar, recarrega a lista.

## Rotas posteriores (resumo; detalhes nos documentos de cada área)

Sob `/api/v1` e com sessão completa (CSRF nas escritas), salvo `/mcp`, `/healthz`, `/readyz`, `/alertz` e `/metrics`, que ficam na raiz. O acesso segue os perfis de [`perfis.md`](perfis.md).

| Área | Rotas | Observação |
|---|---|---|
| Agenda ([`agenda.md`](agenda.md)) | `GET /agenda` · `PUT/DELETE /agenda/{id}` · `PATCH /agenda/{id}/done` | visibilidade por equipe |
| Conversa da equipe no atendimento ([`chat-interno.md`](chat-interno.md#conversa-da-equipe-dentro-do-atendimento)) | `GET/POST /conversations/{id}/team/messages` · `GET /conversations/{id}/team/people` · `POST /conversations/{id}/team/read` · `GET /team-thread/unread` · `GET /team-thread/attachments/{id}` · `PATCH/DELETE /team-thread/messages/{id}` | só quem enxerga a conversa; nada passa pelo WhatsApp nem pelo MCP |
| Chat interno ([`chat-interno.md`](chat-interno.md)) | `GET /internal-chat/room` · `GET/POST /internal-chat/messages` · `PATCH/DELETE /internal-chat/messages/{id}` · `POST /internal-chat/read` · `GET /internal-chat/attachments/{id}` · `GET /internal-chat/shared-conversations/{id}` | nada passa pelo WhatsApp nem pelo MCP |
| Presença e pessoas | `GET /presence` · `GET /people` | online = ao menos uma aba aberta ([`presenca.md`](presenca.md)) |
| Corretor ([`corretor.md`](corretor.md)) | `GET/POST /writing/stats` | só contagens, sem texto |
| Mapa | `GET /map-tiles/{z}/{x}/{y}` | blocos do mapa da localização (zoom 1–19), exige sessão |
| Manutenção | `GET/POST /maintenance/duplicates` | só admin; prévia e confirmação |
| Agentes de IA ([`mcp-blueprint-v2.md`](mcp-blueprint-v2.md)) | `GET/PUT /ai/settings` (admin) · `GET/POST /ai/tokens` · `DELETE /ai/tokens/{id}` · `PUT /ai/tokens/{id}/lane` e `/presence` (admin) · `PUT /conversations/{id}/ai-mute` | `PUT` do silêncio vale na hora e sempre vence a IA |
| MCP | `POST /mcp` (Streamable HTTP, `Authorization: Bearer chm_…`) · `GET /mcp/replies` (espera longa) | **fora** de `/api/v1`; sem cookie de sessão |
| Automação ([`mcp-blueprint-v2.md`](mcp-blueprint-v2.md)) | `GET /automation/overview` · `GET/PUT /automation/settings` · `POST /automation/pause` · `GET/PUT /automation/categories[/{key}]` · `GET/PUT /automation/lanes[/{key}]` · `GET /automation/handoffs` · `GET /automation/sends` · `POST /automation/sends/cancel` · `POST /automation/sends/{id}/retry` · `GET/PUT /automation/gateways…` · `GET /automation/charges` · `POST /automation/charges/import` · `PUT /automation/charges/{id}/contact` · `GET /automation/contacts/{id}` · `PUT /automation/contacts/{id}/opt-out` | **não existe** aprovar/rejeitar envio (removido na Fase 5: devolve 404); contatos: supervisor |
| Saúde | `GET /healthz` · `GET /readyz` · `GET /alertz` · `GET /metrics` | `readyz` confere o banco; `alertz` dá 503 com a lista de problemas; `metrics` (Bearer `METRICS_TOKEN`) em formato Prometheus. Veja [`observabilidade.md`](observabilidade.md) |

Removidos na v2 dos agentes de IA (07/12/2026): `/ai/suggestions*`, `/ai/webhook`, as rotas de OAuth, `/automation/documents*`, `/automation/lane-drafts*` e `/automation/sends/approve|reject`.
