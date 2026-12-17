# Segurança do ChatHM: mapa e plano

Levantamento de **11/12/2026**, sobre o commit `5380fa0`. Baseado no código, nas migrações e em consultas somente de leitura ao banco de produção
(estrutura e contagens, nenhum conteúdo). O que não foi conferido está marcado como **não conferido**.

Meta: reforçar por dentro **sem mudar o uso**: nada de pedir senha extra, bloquear atalho ou deixar o app mais lento para a equipe.

## 1. Sobre "criptografia de ponta a ponta"

O que é possível, em três camadas:

1. **Cliente ↔ WhatsApp (já é ponta a ponta).** O ChatHM é, para o WhatsApp, um aparelho conectado (whatsmeow): as mensagens chegam e saem
   cifradas pelo protocolo Signal. Isso já existe e não dá para melhorar daqui.
2. **Navegador ↔ servidor ChatHM.** Hoje é TLS (Caddy). Ponta a ponta de verdade aqui (o servidor não poder ler) é **inviável neste produto**:
   o servidor precisa do texto para classificar, buscar, transcrever, mascarar para a IA, enviar pelo WhatsApp e mostrar para vários atendentes.
   Prometer isso seria falso. O que dá para entregar é **criptografia de campo no servidor**: o banco e as cópias de segurança guardam só texto cifrado,
   e a chave fica fora do banco. Isso protege contra vazamento do banco (Supabase, backup, acesso por SQL, conta de provedor), **não** contra
   quem invadir o próprio servidor do app (ali a chave está em memória).
3. **Anexos e sessão do WhatsApp em repouso.** Já cifrados (AES-256-GCM).

Quem quiser outra decisão (por exemplo, abrir mão de busca por texto para ter mais sigilo) é escolha de produto; está na Etapa 3.

## 2. Mapa: o que está protegido, o que não está

### Seguro (conferido no código)

| Área | Situação |
|---|---|
| Senhas | Argon2id (64 MiB, t=3, p=2), rehash automático no login, tempo constante, hash fictício para e-mail inexistente. Mínimo 12 caracteres. |
| Sessão | Token aleatório; só o **hash** fica no banco; cookie HttpOnly, Secure, SameSite=Strict; revogação no logout; teto de vida; sessão nova a cada login. |
| CSRF | Cabeçalho `X-CSRF-Token` por sessão + `CheckOrigin` nas rotas públicas. CORS com lista fechada de origens. |
| Força bruta | Bloqueio por e-mail e por IP, com auditoria. |
| MFA | TOTP; os 3 usuários de produção já têm. Obrigatório para admin fora de desenvolvimento (a subida falha se desligarem). |
| Autorização | Sempre no Go; recurso alheio responde 404; WebSocket revalida a sessão e confere a origem. |
| Segredos em repouso | `secretbox` AES-256-GCM com AAD (amarra o valor ao seu contexto): MFA, sessão do WhatsApp (sessões Signal, sender keys, pre-keys, buffer de eventos…), token do escritório, anexos em disco. |
| Anexos | Entregues só com sessão e permissão; `nosniff`; `Content-Disposition` controlado; `private, no-store` nos documentos. |
| URLs | **Nenhuma URL carrega token ou segredo**: só ids (UUID). Autenticação por cookie (app) ou cabeçalho `Authorization` (IA/MCP). A query só tem `size`/`format`. O log registra método, rota e status, **nunca** query, corpo ou cabeçalhos. |
| Banco | RLS ligado em **todas** as tabelas do schema `public` (conferido em produção); sem nenhuma política, então o acesso anônimo/autenticado do Supabase é negado. O app conecta com credencial própria do banco (não pela API REST do Supabase); **não conferido** o papel exato da `DATABASE_URL`. |
| IA (MCP) | Token Bearer com hash, limite por minuto, escopos, máscara única de saída (segredos e CPF/RG/CNH sempre ocultos). |
| Frontend | CSP restrita (scripts só por hash/`self`), `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`. |

### Vulnerável ou desprotegido (ordem de gravidade)

| # | Achado | Risco |
|---|---|---|
| A1 | **Mensagens em texto puro no banco**: 21.848 mensagens com corpo legível (`messages.body`) em 32.649; 1.906 contatos (nome e telefone); payloads (legendas, localização, contatos compartilhados). Só a sessão do WhatsApp e os anexos são cifrados. | Quem lê o banco (conta Supabase, backup, `DATABASE_URL` vazada, SQL) lê **todas** as conversas. |
| A2 | **Backups do banco sem cifra própria** (cópia no segundo projeto Supabase) e os anexos vão ao Backblaze já cifrados pelo app, mas a chave é a mesma da produção (**não conferido** onde a chave é guardada além do servidor). | Um vazamento do backup repete o do banco. Perder a `ENCRYPTION_KEY` perde sessão do WhatsApp, MFA e anexos. |
| A3 | **Chave única, sem versão nem rotação.** O formato guarda um byte de versão, mas existe uma só chave (`ENCRYPTION_KEY`) e nenhum caminho de troca. | Qualquer suspeita de vazamento exige reconfigurar tudo à mão; não dá para trocar a chave sem parar. |
| A4 | **Cabeçalhos de transporte ausentes**: não há `Strict-Transport-Security` (HSTS), nem `Permissions-Policy`, nem `Cross-Origin-Opener/Resource-Policy`. O Caddy só faz proxy. | Primeiro acesso por http pode ser interceptado; o navegador não é obrigado a usar https. |
| A5 | **MFA só obrigatório para admin.** Hoje os 3 usuários são admin e têm MFA, mas gestor e atendente, quando existirem, poderão entrar só com senha. Sem códigos de recuperação de MFA. | Conta de atendente com senha vazada acessa as conversas do seu setor. |
| A6 | **Sessões longas**: 30 dias de validade e de inatividade, renovação até 90 dias; 10 sessões ativas hoje. Não há lista "meus aparelhos" para revogar. | Aparelho perdido continua logado por semanas. |
| A7 | **Mídia no cache do navegador**: imagens e áudios saem com `private, max-age=86400` (documentos já são `no-store`). **Correção do levantamento:** o logout já envia `Clear-Site-Data: "cache"`, então o cache é limpo ao sair. Resta o caso de a sessão expirar sem logout. | Cópia fica no disco por até 1 dia num computador compartilhado, se a pessoa não sair. |
| A8 | **Permissões de banco largas**: ~25 tabelas (inclui `messages`, `contacts`, `users`, `sessions`) têm `SELECT` concedido a `anon`/`authenticated`. Hoje só o RLS sem política impede o acesso. | Uma política de RLS criada por engano (ou RLS desligado numa migração) abre a tabela pela API REST pública do Supabase. É defesa de uma camada só. |
| A9 | **Sem varredura de dependências no CI** (govulncheck, auditoria do pnpm, Dependabot): não achei no `ci.yml`. **Não conferido** o conteúdo completo do workflow. | Vulnerabilidade conhecida em biblioteca passa despercebida. |
| A10 | **Antivírus (ClamAV) desligado por padrão.** | Anexo malicioso de cliente chega ao atendente. |
| A11 | **Auditoria sem proteção contra adulteração** e sem registro de leitura (quem abriu qual conversa/anexo, exportações). | Em incidente, não há como provar quem viu o quê. |
| A12 | **Servidor (VPS)**: portas 80/443 expostas pelo Caddy (ok); **não conferido**: SSH (senha ou chave), firewall, atualizações automáticas, fail2ban. | Acesso ao servidor = acesso à chave e a tudo. |
| A13 | **LGPD**: sem política de retenção/exclusão e sem procedimento de incidente (já listado em `maturidade.md`). | Obrigação legal; também limita o estrago de um vazamento (menos dado guardado). |
| A14 | Segredos que já passaram por conversa de chat (chave B2, chaves Bunny, senha do banco, `SETUP_TOKEN`) precisam ser trocados. Pendente: chave do B2. | Credencial exposta. |

## 3. Plano

Ordem pensada para dar o maior ganho com o menor impacto na equipe. **Nada abaixo custa dinheiro.** Cada etapa é um commit separado, testada,
e só vai para produção quando você mandar.

### Etapa 1 — Rápida, invisível para o usuário — **feita em 11/12/2026, ainda não publicada**

- **A4**: HSTS, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy: same-origin`, `Referrer-Policy` mais estrita. Sem efeito visível.
- **A7**: **não alterado de propósito.** `no-store` em fotos e áudios obrigaria a baixar de novo a cada rolagem (piora a experiência); como o logout já limpa o cache, o risco restante é pequeno. Reavaliar com o aviso de "sair em computador compartilhado" na Etapa 3.
- **A8**: migração que **revoga** `anon` e `authenticated` de todas as tabelas de `public` e define `ALTER DEFAULT PRIVILEGES` para as futuras. O app não usa esses papéis (não passa pela API REST), então não deve haver efeito; confirmar o papel da `DATABASE_URL` antes. Teste no CI que falha se uma tabela nova tiver grant para `anon`.
- **A9**: `govulncheck`, `pnpm audit` e Dependabot no CI (gratuitos).
- **A14**: você troca a chave do B2 (passo a passo em `backup.md`).

### Etapa 2 — Chave e cifra dos dados em repouso — **parcialmente feita em 11/12/2026, ainda não publicada** (veja a seção 6)

- **A3**: chaveiro versionado: `ENCRYPTION_KEYS` (várias chaves, a mais nova cifra, todas decifram). Comando para **re-cifrar** em lote e depois aposentar a chave antiga.
- **A1**: cifra de campo em `messages.body`, `messages.payload` (conteúdo), `contacts.name`/`phone` com chave por escritório derivada da chave-mestra (HKDF) e AAD com o id da linha. Migração em duas fases, **sem parar o sistema**: (1) coluna cifrada ao lado, o app grava nas duas e lê da cifrada; (2) preenchimento do histórico em lotes; (3) limpeza do texto puro. Perguntas de produto que afetam isto:
  - **Busca** por texto em mensagens: hoje é SQL (`ILIKE`). Com cifra, a busca passa a ser feita no app sobre as últimas N mensagens ou por um **índice cego** (HMAC de palavras normalizadas): acha a palavra inteira, não parte dela. É a única mudança perceptível; vamos medir antes.
  - Classificador, IA e transcrição já rodam no servidor, sem mudança.
  - Desempenho: AES-GCM custa microssegundos; o custo real é o cache da lista (a prévia da última mensagem precisa ser decifrada ao listar; 300 linhas é trivial).
- **A2**: backup do banco passa a sair **já cifrado** (as colunas sensíveis vão cifradas pela etapa acima; o restante vai por `age`/GPG com chave pública guardada fora do servidor). Guardar a `ENCRYPTION_KEY` em **dois lugares fora da VPS** (você decide: cofre de senhas, papel em cofre físico) e registrar um **teste de restauração com a chave**.

### Etapa 3 — Acesso e sessão sem atrito — **feita em 11/12/2026, ainda não publicada** (veja a seção 7)

- **A5**: MFA obrigatório também para gestor e atendente, **com "confiar neste aparelho por 30 dias"** (cookie de aparelho assinado), para pedir o código só no aparelho novo. Códigos de recuperação de uso único gerados no cadastro do MFA.
- **A6**: tela "Meus aparelhos" (lista de sessões ativas, com "encerrar" individual e "encerrar todas") e aviso por e-mail/tela em login de aparelho novo. Manter a duração de 30 dias para o dia a dia; reduzir só para sessões sem MFA.
- **A11**: registro de leitura de anexos e exportações no `audit_logs`, com encadeamento por hash (cada linha guarda o hash da anterior) para detectar adulteração.

### Etapa 4 — Servidor e processo — **auditoria feita em 11/12/2026** (veja a seção 8)

- **A12**: auditar a VPS: SSH só por chave, `ufw` (80/443 e SSH), `unattended-upgrades`, `fail2ban`; mover `ENCRYPTION_KEY`, `DATABASE_URL` e tokens para segredos do Docker (arquivo, não variável de ambiente visível em `docker inspect`). Posso listar o estado atual pela API da Hostinger **só em leitura** e entregar o checklist.
- **A10**: ligar o ClamAV (container extra de ~1 GB de RAM; **avaliar** se a VPS de 1 núcleo aguenta, senão filtrar por tipo/tamanho e bloquear executáveis e macros).
- **A13**: política de retenção (por exemplo, apagar mídia e texto de conversas encerradas após X meses, com opção por escritório), procedimento de incidente de uma página e registro de operações (RIPD simplificado).

### Verificação contínua

- Testes automatizados: cabeçalhos, grants do banco, "nenhuma rota sem sessão", "nenhuma URL com token", e um teste que lê o banco cru e falha se achar texto de mensagem legível.
- Uma revisão de segurança rápida (`/security-review`) a cada entrega grande.

## 4. O que preciso de você para começar

1. Confirmar a **Etapa 1** (posso fazer agora, sem decisão de produto).
2. Decidir a **busca** na Etapa 2: aceitar busca só por palavra inteira em mensagens (mais sigilo) ou manter a busca como está e cifrar só o que não é buscado (menos sigilo).
3. Dizer **onde** a `ENCRYPTION_KEY` fica guardada hoje, além do servidor.

## 5. Registro da Etapa 1 (11/12/2026)

- **A4:** `Strict-Transport-Security` (2 anos, sem `includeSubDomains`/`preload`), `Permissions-Policy` (microfone e localização liberados, o resto fechado), `Cross-Origin-Opener-Policy` e `Cross-Origin-Resource-Policy: same-origin` (esses dois últimos de HSTS/CORP só fora de desenvolvimento), `Referrer-Policy: same-origin`. Teste em `httpapi/security_headers_test.go`.
- **A8:** migração `00052_revoke_public_api_grants` tira todo acesso de `anon` e `authenticated` às tabelas, sequências e funções de `public` e fecha o padrão das futuras. Sem volta de propósito. Teste `migrations/grants_test.go` recria o cenário do Supabase (papéis com acesso) e falha se sobrar permissão ou se uma tabela nova nascer aberta. O limite do ciclo de migrações no CI subiu para 52.
- **A9:** `govulncheck` e `pnpm audit --prod` no CI e `dependabot.yml` semanal. O primeiro `govulncheck` achou **38 vulnerabilidades da biblioteca padrão do Go** que o código chama (`net/http`, `crypto/x509`, `net/url`, `crypto/tls`…), todas corrigidas até o Go 1.26.12, e dependências desatualizadas (`x/net`, `x/crypto`, `klauspost/compress`). Corrigido: `go 1.26.12` no `go.mod` e dependências atualizadas; agora o `govulncheck` acusa **0** vulnerabilidades chamadas. O `pnpm audit` do front não achou nada.
- **Atenção no próximo deploy:** a imagem `golang:1.26-alpine` precisa já ser a 1.26.12 (é a última publicada). Se for mais antiga, o build do candidato falha antes de tocar na produção (sem risco).
- **A14:** continua com você (trocar a chave do B2).

## 6. Registro da Etapa 2 (11/12/2026)

Decisões tomadas (você pediu para eu decidir):

- **Busca por texto: continua igual** (parte de palavra, sem acento, sem maiúscula). Em vez de um índice cego, que só acharia palavra inteira, a busca varre as mensagens visíveis da mais nova para a mais antiga, decifra e compara no servidor; para ao achar 40 resultados. Para um termo raro varre tudo (até 200 mil mensagens); com ~33 mil mensagens deve levar uma fração de segundo, **a medir em produção**. Passando de umas centenas de milhares de mensagens, trocar por índice cego ou busca por período.
- **Chave:** chaveiro com id (`ENCRYPTION_KEYS`, opcional). Com só a `ENCRYPTION_KEY`, tudo continua exatamente como antes (formato v1). Nenhuma variável nova é obrigatória.

Feito:

- **A3 (rotação):** `secretbox` aceita várias chaves (`id:chave`); a primeira cifra, todas decifram. O app recifra sozinho o texto das mensagens e do chat interno quando a chave da frente muda. Os outros segredos (MFA, sessão do WhatsApp, anexos, token do escritório) continuam lendo normalmente com a chave antiga e ainda **não** são recifrados em lote: **não aposente a chave antiga** enquanto isso não for feito (Etapa 2c).
- **A1 (parcial):** `messages.body` (texto e legendas) e `internal_messages.body` (chat interno) passam a ser gravados cifrados (AES-256-GCM, formato `chathm-enc1:…`). A leitura decifra na hora; linhas antigas continuam legíveis até serem cifradas. Mensagens novas já nascem cifradas. O histórico é cifrado pelo próprio app em segundo plano, **6 minutos depois da subida** (lotes de 300, com pausa), para que um rollback automático do deploy nunca encontre texto já reescrito. `BODY_BACKFILL=off` desliga. O backup do banco passa a levar texto cifrado, sem mudança no processo.
- Testes: texto ilegível no banco, histórico, lista, busca, citação, edição, chat interno, preenchimento do histórico e troca de chave.

**Ainda NÃO cifrado** (o levantamento A1 continua parcialmente aberto):

- `contacts` (nome, telefone, empresa, CPF/CNPJ): usados em várias buscas e junções por SQL; exigem índice cego do telefone. Próximo passo (2b).
- `messages.payload` (legendas citadas, nome de arquivo, localização, contatos compartilhados): é JSON consultado por SQL em vários pontos. 2b.
- Rascunhos da IA (`ai_lane_drafts.body`), anotações e demais textos livres.
- Recifrar em lote os segredos não-texto ao trocar a chave (2c).

**Atenção ao publicar:**

1. Faça um backup do banco antes do deploy (`select * from backup.verify();` mostra o último; rode o backup manual se passar de 1 dia).
2. Depois que o histórico for cifrado (cerca de 10 minutos após a subida), **voltar para a versão anterior do app deixaria o texto ilegível** (`chathm-enc1:…`). Se for preciso desfazer depois disso, restaurar o backup é o caminho. Antes dos 6 minutos o rollback é seguro.
3. **Guardar a `ENCRYPTION_KEY` fora do servidor deixou de ser recomendação e virou obrigação**: sem ela o texto das mensagens não abre.
4. Primeira consulta de busca depois do deploy: conferir o tempo.

### Trocar a chave (procedimento)

1. Gere uma chave nova (`openssl rand -base64 32`) e guarde-a fora do servidor.
2. Defina `ENCRYPTION_KEYS=2:<nova>,1:<antiga>` (mantendo `ENCRYPTION_KEY=<antiga>`) e reinicie o app.
3. Aguarde o log `texto das mensagens antigas cifrado` (o app recifra sozinho).
4. Só aposente a antiga quando o recifrar dos demais segredos existir (2c); até lá ela continua no chaveiro.

## 7. Registro da Etapa 3 (11/12/2026)

- **A5 — MFA para todos**: `REQUIRE_MFA` (padrão `true` fora de desenvolvimento) exige o autenticador de qualquer papel; quem não tem é levado ao cadastro antes de usar. **"Confiar neste aparelho" não foi feito de propósito**: o login já é e-mail + código do autenticador (sem senha), a sessão dura 30 dias, convites e cadastro da equipe já criam o MFA e há códigos de recuperação; um cookie de aparelho só acrescentaria um segundo segredo de longa duração. Hoje os 3 usuários são admins com MFA, então nada muda para eles.
- **A6 — Meus aparelhos**: Configurações → "Meus aparelhos" (`GET /auth/devices`, `DELETE /auth/devices/{id}`, `POST /auth/devices/revoke-others`). Cada encerramento entra na auditoria (`session.revoke`, `session.revoke_others`).
- **A11 — Auditoria encadeada**: migração 53 (`prev_hash`, `hash` em `audit_logs`). Um selador roda a cada minuto e liga cada linha à anterior (SHA-256 de anterior + conteúdo); adulterar ou apagar uma linha quebra a cadeia. `GET /admin/audit/verify` (admin) confere e informa onde quebrou. Abrir/baixar documento (não imagem inline) registra `attachment.download` com quem, qual anexo e tipo — sem conteúdo.
- Testes: cadeia (adulteração e linha apagada), aparelhos (isolamento entre usuários), MFA obrigatório para atendente.

## 8. Registro da Etapa 4 (11/12/2026)

**Auditoria da VPS (só leitura, pela API da Hostinger e por teste de portas de fora):**

| Item | Achado | Situação |
|---|---|---|
| Portas abertas (de fora) | Só 80 e 443. 22, 5432, 2375, 8080, 9090 sem resposta | Bom |
| Firewall da Hostinger | **Nenhum ativo** (`firewall_group_id` nulo). Hoje só a configuração do Docker/Caddy segura as portas | **Criado e ativado em 11/12/2026** (`chathm-web`, id 423974): aceita só TCP 80, TCP 443 e UDP 443 (HTTP/3); todo o resto que entra é bloqueado |
| Chaves SSH do root | Nenhuma cadastrada; acesso é pelo painel/senha | Aceitável com a 22 fechada; se for abrir SSH, só com chave |
| Backups da Hostinger | Semanais (últimos: 27/11, 04/12, 11/12), ~8 MB, 3 guardados | Bom como rede de proteção; o backup diário do banco e dos anexos é o próprio (docs/backup.md) |
| Snapshot | Nenhum | Criar um antes do deploy grande é grátis (um por vez) |
| Monarx (antimalware da Hostinger) | **Não instalado** | Pode instalar pelo painel, sem custo extra no plano |
| Recursos | CPU ~2–8%, RAM ~0,65 de 4 GB, disco 9 de 50 GB | Sobra para o ClamAV |
| Atualizações do SO / fail2ban | Não dá para ver pela API | Ver abaixo (precisa do terminal da VPS) |

**ClamAV (A10)**: o código já tem o suporte (`CLAMAV_ADDR`, falha fechada). Cabe na VPS (~1,2 GB de RAM). Preparei `deploy/docker-compose.clamav.yml`; **não liguei**, porque exige mexer no projeto `chathm` de produção e no deploy. Efeito para o usuário: anexo pode demorar alguns décimos de segundo a mais, e durante 1–3 min depois de reiniciar o clamd anexos são recusados.

**LGPD (A13)**: `docs/lgpd.md` com a política de retenção proposta (a decidir), o fluxo do pedido do titular e o procedimento de incidente de uma página. Nenhuma exclusão automática foi implementada.

**O que só você (ou o terminal da VPS) pode fazer — todos gratuitos:**
1. Criar o firewall no painel da Hostinger (aceitar TCP 80 e 443 de qualquer lugar) e ativá-lo na VPS.
2. No terminal da VPS: `apt list --upgradable` e `systemctl status unattended-upgrades` (ligar se estiver desligado) e `ufw status`.
3. Decidir o prazo de retenção (24 meses proposto) e se liga o ClamAV no próximo deploy.

**Firewall (11/12/2026):** criado pelo pedido do dono. Regras: TCP 80, TCP 443 e UDP 443 de qualquer origem; SSH (22) **não** foi aberto. Depois de ativar: site, `readyz`/`alertz` e a listagem do Docker Manager continuaram respondendo; 22, 5432 e 8080 seguem sem resposta. Para desfazer: painel da Hostinger → VPS → Firewall → desativar. Se um dia precisar de SSH, abra a porta 22 só para o seu IP.

**ClamAV (11/12/2026):** o container `clamav` roda como projeto separado `chathm-clamav` (arquivo `deploy/docker-compose.clamav.yml`), na rede `chathm_default`, para não mexer no compose do `chathm`. Subiu saudável usando ~1 GB de RAM. O app passa a usá-lo sozinho em produção (`CLAMAV_ADDR` vazio = `clamav:3310`; `off` desliga) a partir da próxima publicação; até lá os anexos seguem só com a validação de tipo e tamanho. Falha fechada: com o clamd fora do ar, o anexo é recusado (recebido do cliente: fica "não baixado", dá para tentar de novo). Como testar depois do deploy: enviar o arquivo de teste EICAR; deve ser bloqueado.

**Incidente ClamAV (12/12/2026 a 14/12/2026):** na atualização diária das assinaturas (12/12, 14:17 UTC) o clamd recarregou a base ao lado da antiga (`ConcurrentDatabaseReload`, padrão), passou do limite de 1800M do container e foi morto; o container seguiu "Up (unhealthy)" sem reiniciar, e como o app falha fechado nenhum anexo foi aceito até 14/12. A VPS em si não ficou sem memória (pico de ~1,6 GB de 4 GB). Correção: `CLAMD_CONF_ConcurrentDatabaseReload: "no"` no compose, nova tentativa das mídias recebidas e alertas `antivirus_down`/`media_errors` no `/alertz`.
