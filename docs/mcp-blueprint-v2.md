# Blueprint v2: agentes de IA no ChatHM (MCP + Atendimento por IA em um só lugar)

Status: **fases 0 a 6 entregues e publicadas em 07/12/2026 (commit `53e954f`, migração 50).** Decisões de 04/12/2026 na seção 11; o que ainda falta está em `maturidade.md`. Escrito em 04/12/2026 a partir de `mcp.md`, `mcp-automacao.md`, `mcp-raia.md`,
`mcp-autonomia-grok.md`, do código (`backend/internal/aiaccess`, `backend/internal/automation`, `apps/web/src/features/{mcp,automation}`) e do
uso real em produção (seção 2). As decisões que dependem de você estão na seção 11.

## 1. O que se quer

1. **A IA trabalha livre.** Tudo o que envolve a empresa do cliente (cadastro, honorários, cobranças, guias, prazos, filas, conversas) fica aberto
   no plano, sem aprovação caso a caso.
2. **Uma única parede dura de privacidade:** a IA **nunca vê dados pessoais sensíveis de pessoa física** (CPF, RG, CNH, data de nascimento,
   endereço residencial, foto ou documento) nem segredos (senhas, códigos, cartão, conta, PIX).
3. **Atendente autônomo de verdade**, não um atendente que o sistema trava a cada passo.
4. **Compatível com qualquer provedor de IA** (Grok, Claude, ChatGPT, Gemini, outros), aproveitando a base atual (servidor MCP, tokens, OAuth).
5. **Uma só tela:** "Atendimento por IA" passa a ser parte do **MCP**.

Princípio mantido do desenho atual: **a IA não é a barreira; o servidor é.** O que muda é *quais* barreiras existem e *onde* ficam.

## 2. O que os dados dizem (produção, 08/11 a 04/12/2026, tabela `audit_logs`)

| Achado | Número | O que sugere |
|---|---|---|
| Chamadas registradas (`mcp.call`) | 27.686 | |
| Vindas do polling `GET /mcp/replies` | 25.644 (92,6%) | o log está poluído; o uso real são ~2 mil chamadas |
| Ferramentas realmente usadas | 28 de 40 | o núcleo é pequeno |
| Núcleo de uso | `search` 504 · `find_contact` 317 · `send_as_attendant` 225 · `read_messages` 199 · `get_contact` 156 · `list_unattended` 152 | ler, achar e responder |
| Mensagens enviadas pela IA | 188 (84% das chamadas de envio) | o atendente autônomo é o produto que pegou |
| Recusas de `send_as_attendant` | 35 (30 `humano_ativo`, 3 `encerrada`, 1 `passada_para_humano`, 1 `fontes`) | **uma barreira explica 86% das recusas** |
| Tokens | 37 criados, **3 ativos**, todos do Grok e pessoais | um só provedor foi exercitado |
| OAuth (ChatGPT, claude.ai) | 24 tokens, todos revogados; último uso em 17/11 | compatibilidade prometida, nunca provada |
| Aviso automático (webhook) | desligado, 0 entregas, último status 405 | peso sem uso |
| Modo sombra | 0 rascunhos | as raias já nasceram "valendo" |
| Pedidos de envio com aprovação (`send_message`, `draft_reply`) | 5 chamadas | o fluxo de aprovação quase não é usado |
| Envios automáticos por fila (`send_automatic_message`) | 2 chamadas | idem; o atendente autônomo absorveu o caso |
| Passagens para humano | 13 (12 chamadas a `request_human`) | funciona e é usada |

**Lacunas dos próprios dados:** o log não guarda o motivo de erro, o nome do agente nem se a mensagem foi boa (corrigida, reclamada).
Sem isso não dá para medir qualidade. A fase 0 (seção 9) corrige.

**Leituras que orientam o desenho**
- O custo de manutenção está em coisas que o uso não confirma (OAuth, webhook, sombra, aprovação, envio por fila) e a dor real está numa regra só (atendente na conversa).
- Existem **duas esteiras de envio**: `send_automatic_message` (fila, níveis de autonomia, aprovação) e `send_as_attendant` (direto, raia). Regras parecidas vivem
  em dois lugares (`automation/preflight.go` e `automation/lane.go`) e a IA usa quase só a segunda.
- O mesmo nome "atendente" designa três coisas (pessoa da equipe, escopo `attend` e raia). Isso confunde a tela e a conversa com o suporte.
- Todo o uso real foi de **um** provedor. A promessa "qualquer cliente MCP" é do protocolo, não da prática.

## 3. Modelo de dados e privacidade: quatro classes

Hoje a privacidade é **três chaves soltas** (documentos, telefones, e-mails) mais "modo estrito", aplicadas **por texto** (regex em `mask.go`).
A proposta troca isso por **classes de dado** com uma regra clara por classe, aplicada **por campo quando possível** e por texto quando não.

| Classe | O que é | Regra para a IA |
|---|---|---|
| **S0, segredos** | senha, código de verificação, token, chave, cartão, agência/conta, chave PIX, boleto | nunca sai, nunca entra (já é assim; vira regra fixa, sem opção) |
| **P1, pessoa física sensível** | CPF (**inclusive o de sócio, mesmo dentro do cadastro da empresa**), RG, CNH, PIS, título de eleitor, passaporte, data de nascimento, endereço residencial, foto/documento/selfie | **nunca sai.** Aparece como `[CPF]`, `[RG]`... A IA localiza o cadastro pelo número que ela já conhece (`find_contact`), sem ver o valor. Não pode escrevê-lo em mensagem |
| **E2, empresa** | CNPJ, razão social, regime, CNAE, endereço comercial, honorários, cobranças, guias, competências, prazos, certidões, filas, etiquetas, agenda | **livre**, sem opção de ocultar |
| **C3, contato** | nome, telefone, e-mail de quem conversa | **livre para qualquer contato** (empresa ou pessoa física): são úteis ao trabalho da IA. Só o modo estrito do administrador (nomes reduzidos) os restringe |

**Como cada classe é imposta**
1. **Por campo (determinístico).** O cadastro já separa CPF de CNPJ (`contacts.tax_id` tem 11 ou 14 dígitos). 11 dígitos é P1 e vira `[CPF]` na resposta; 14 é E2 e passa.
   Isso não depende de adivinhar texto.
2. **Por texto (melhor esforço).** Mensagens e observações continuam passando pelo filtro (regex com validação dos dígitos verificadores para reduzir falso positivo).
   O cliente que digita o CPF numa mensagem tem o número oculto na leitura. **Limite honesto:** texto livre não dá garantia de 100% (formatos incomuns, número por extenso).
   Por isso a regra é "melhor esforço + amostra na auditoria", não promessa absoluta.
3. **Mídia nunca sai.** Foto, documento e arquivo só mostram metadados (já é assim). A transcrição de áudio passa pelo mesmo filtro.
4. **Saída da IA.** Texto que a IA quer **enviar** com P1 ou S0 é recusado (`dado_pessoal`, `credencial`). Isso fecha o caminho inverso.
5. **Um só ponto de saída.** Toda resposta de ferramenta passa por um único filtro de saída (`egress`), em vez de cada ferramenta lembrar de mascarar.
   Uma ferramenta nova **declara** as classes que devolve, e um teste impede que nasça sem declaração (mesmo modelo de `toolCapabilities`).

**Migração:** as três opções atuais viram um padrão único (P1 oculto, E2 e C3 livres). P1 **não tem opção de liberar**, nem por agente. O CNPJ (E2) já é livre.

## 4. Autonomia: perfis em vez de caixas de escopo

Hoje: cinco escopos (`read`, `write`, `send`, `attend`, `automate`), mais chaves do administrador (`allow_write`, `allow_send`, `allow_automation`, `allow_attend`),
mais raia, mais níveis por assunto. São quatro camadas para responder "o que esse agente pode fazer?".

**Proposta: o administrador escolhe um perfil por agente.** Os escopos continuam existindo por baixo (compatibilidade), mas a tela mostra o perfil.

| Perfil | Pode | Equivale hoje a |
|---|---|---|
| **Leitor** | ler conversas, contatos, filas, agenda | `read` |
| **Operador** | Leitor + etiquetar, anotar, adiar, transferir, agenda, lembretes | `write` |
| **Atendente** | Operador + responder e iniciar conversa, passar para humano, achar conversas paradas | `attend` |
| **Financeiro** | cobranças, biblioteca de guias, envio de avisos | `automate` |
| **Completo** | Atendente + Financeiro | `attend` + `automate` |

**Os tokens que já existem continuam valendo.** O perfil é derivado dos escopos e da raia atuais, sem recriar nem reemitir token (requisito: reaproveitar o token do MCP).

### 4.1 Paredes duras (não configuráveis, valem sempre)
Cliente pediu **PARAR** (opt-out) · **grupo** de WhatsApp · **pausa geral** do administrador · **velocidade global** · conversa **encerrada** ·
**passagem pendente para humano pedida pela própria IA** · **P1/S0 no texto**.

### 4.2 Limites por agente (configuráveis, valores padrão folgados)
Rodadas por conversa · mensagens seguidas sem resposta · mensagens por cliente por dia · fila (opcional) · links permitidos · exigir fontes. *(O modo sombra sai, ver 4.4.)*

### 4.3 Presença humana: o humano pesa mais, mas pode coexistir
Hoje, atendente na conversa **bloqueia** a IA (`humano_ativo`), e foi 86% das recusas de envio. **Decisão:** o humano tem peso maior; a coexistência é possível,
por escolha do administrador, por agente.

| Política | Comportamento |
|---|---|
| **Respeitar** (padrão de **todos** os perfis) | IA se cala se há responsável ou resposta humana recente (como hoje) |
| **Coexistir** (opção por agente) | IA envia mesmo com responsável; a mensagem sai com a assinatura do agente (já existe) e o responsável é avisado |

Em qualquer política, a pessoa tem um botão **"Silenciar IA nesta conversa"** (`ai_muted`), que vira parede dura para aquela conversa até ser desfeito.
Peso maior do humano quer dizer isto: **o silêncio de quem atende sempre vence a política do agente.** A opção `ignoreHuman`, publicada em 04/12, é o primeiro
passo e passa a ser a política "Coexistir".

### 4.4 Uma esteira de envio e **sem aprovação humana**
**Decisão:** a aprovação humana "sai de vez", porque não é usada (seção 2). `send_as_attendant` e `send_automatic_message` passam pelo **mesmo motor de política**
(seção 5). O agendamento ("enviar amanhã às 9h") vira recurso da esteira. Saem:
- `send_message` e `draft_reply` (pedido de envio e rascunho aprovados pela pessoa), com a tabela `ai_suggestions` e o cartão de sugestão na conversa;
- os níveis de autonomia por assunto (1, 2, 3), a fila "Para aprovar" e a janela de revisão;
- o **modo sombra** das raias (rascunhos para revisar). É a mesma mecânica de revisão humana e teve 0 uso. *Interpretação a confirmar:* se quiser um modo de teste, ele será
  uma "simulação" que apenas registra o que a IA enviaria, sem fila de revisão.

A segurança que a aprovação dava passa a vir de: perfil, paredes duras (4.1), limites (4.2), silêncio humano (4.3) e telemetria (seção 8).
**Antes de remover qualquer coisa:** confirmar que `automation.*` segue sem uso (hoje: 2 chamadas), migrar os assuntos configurados e comunicar na tela.

## 5. Motor de política (uma decisão, um lugar)

Hoje a pergunta "isso pode?" é respondida em `capabilities.go` (quem pode usar a ferramenta), `lane.go` (regras da conversa), `write.go`,
`automation/preflight.go` (pré-checagem) e `mask.go` (o que pode ser visto). Proposta: um pacote `aiaccess/policy` com **uma função**:

```
Decide(agente, ação, alvo) → { permitir | recusar(código, motivo, como liberar) | transformar(filtro) }
```

- **Entrada:** quem (agente, perfil, política de presença), o quê (ferramenta e sua classe: leitura, organização, conversa, financeiro) e sobre quê (conversa, contato, classes de dado).
- **Saída única e registrada:** todo `recusar` e `transformar` grava código e agente. Fecha a lacuna da seção 2.
- **Ferramentas declaram** classe de ação e classes de dado devolvidas; teste impede ferramenta sem declaração (generaliza o teste de `toolCapabilities`).
- `check_send` passa a ser a **mesma** função em modo "simular", então nunca diverge do envio real (hoje são caminhos parecidos, não idênticos).

## 6. Compatibilidade com provedores (o que fica, o que se prova)

**Base que fica (é o que garante compatibilidade):**
- Servidor **MCP Streamable HTTP** em `/mcp` com `Authorization: Bearer chm_…`, 40 ferramentas, prompts prontos, descrições em português curtas.
- **Token por agente** com nome e logo do provedor (Grok, Claude, ChatGPT, Gemini, Outro).
- **OAuth 2.1** (PKCE, registro dinâmico) para conectores que exigem login (ChatGPT, claude.ai).
- Caminho **sem endereço público:** `GET /mcp/replies` (espera longa) e `scripts/chathm-listen.mjs`.

**OAuth e webhook: saem, a menos que virem algo interno e sem configuração manual (decisão).** Hoje: 0 concessões OAuth ativas e webhook desligado, com status 405.
Consequência a ter em mente: **sem OAuth, ChatGPT e claude.ai não conectam** (os conectores deles pedem OAuth), então ficam fora até haver demanda. O Grok conecta por token e não é afetado.
*Reformulação possível, para decidir na fase de conexão:* "acordar a IA" sem configuração, por um **agente interno agendado** (o ChatHM chama o provedor em horários definidos, como
já estudado em `mcp-autonomia-grok.md`, seção 4) ou por um **listener embutido** que dispensa colar endereço e segredo. O caminho `GET /mcp/replies` e o `chathm-listen` ficam
até existir a alternativa.

**Foco inicial: Grok (decisão).** É o único provedor com uso real (3 tokens ativos). A fase 6 vira "polir o Grok": guia **Conectar** com a configuração pronta da API da xAI
(`server_url`, `authorization`, `allowed_tools` só com o necessário, sem as ferramentas embutidas de busca na web/X para o agente financeiro), teste de ponta a ponta e medição.
Claude, ChatGPT e Gemini entram depois, um por vez, com sua matriz "conecta, lista ferramentas, lê, envia". Os requisitos dos provedores mudam rápido: conferir a documentação oficial a cada entrega.

**Neutralidade:** nenhuma regra de negócio depende do provedor. O provedor só define identidade visual (logo e nome acima da mensagem) e a forma de conectar.

## 7. Nova tela: o hub "Agentes de IA"

Uma página só, chamada **Agentes de IA** (decisão; **sem Biblioteca de PDFs**, ver decisão 8), em `/integracoes/mcp`. A rota atual de Atendimento por IA (`/automacao`, só administrador) passa a redirecionar para a aba equivalente.
Quem não é administrador vê **Meus agentes** (os próprios tokens), como hoje.

| Aba | Conteúdo | Substitui |
|---|---|---|
| **Agentes** | lista (nome, provedor, perfil, política de presença, última atividade, saúde); criar; **Conectar** (passo a passo por provedor); revogar | MCP → Tokens de acesso, "Raia da IA" por token |
| **Regras** | perfis, limites por agente, política de presença, privacidade (classes S0/P1/E2/C3), pausa geral, assunto/tarefa e links, fontes | Atendimento por IA → Controles, Raias, Assuntos; MCP → Permissões e Privacidade |
| **Atividade** | linha do tempo de chamadas e decisões, recusas por código, passagens para humano e envios agendados; métricas por agente | Atendimento por IA → Fila e histórico; lista de passagens (a aba "Para aprovar" deixa de existir) |
| **Conexão** | guia **Conectar** por provedor (Grok primeiro) e o caminho para acordar a IA. Sem OAuth nem webhook (ver seção 6) | MCP → Como conectar; Aplicativos conectados e Aviso automático saem |

**Regras de desenho:** poucas abas; nenhuma aba some por falta de dados (hoje "Para aprovar" e "Fila" aparecem e somem); explicações em ícone de informação
(padrão já adotado no app); cada agente mostra **o que ele pode** em uma frase ("Atendente: responde e inicia conversa; não vê CPF; coexiste com atendente humano").

## 8. Observabilidade (o que falta medir)

Registrar, **sem conteúdo de mensagem**:
- por chamada: agente (nome, provedor), perfil, ferramenta, **código de decisão** (ok, recusa com código, erro com motivo), duração;
- **polling agregado:** `GET /mcp/replies` conta por janela (por exemplo, por minuto), em vez de uma linha por chamada (corta cerca de 90% do log);
- **sinal de qualidade:** botão 👍/👎 da equipe numa mensagem da IA, e contagem de "equipe apagou ou corrigiu depois", "cliente reclamou" (já vira passagem) e "cliente pediu PARAR após a mensagem";
- painel por agente: mensagens enviadas, recusas por código, passagens, tempo até a primeira resposta, custo estimado se houver chave de provedor.

## 9. Fases (cada uma publicável sozinha, sem reemitir token)

| Fase | O quê | Risco | Estado |
|---|---|---|---|
| **0. Telemetria** | agente, provedor e raia em toda chamada; motivo de erro em uma palavra; polling agregado (uma linha a cada 10 min por token). *Ainda falta:* 👍/👎 da equipe na mensagem da IA | baixo (só log) | **feita** (exceto 👍/👎) |
| **1. Classes de dado e filtro de saída único** | S0/P1/E2/C3; filtro por campo (CPF vs CNPJ); CPF de sócio sempre P1; `dado_pessoal` na saída; teste com corpus de textos mascarados | **médio** (privacidade) | **feita** (ver 9.1) |
| **2. Agente e perfis** | tabela/visão de agente, perfil derivado de escopos e raia; sem mudar o token | baixo | **feita** (`aiaccess/profile.go`: `profile` na lista de tokens, na criação e em `my_access`; a tela mostra o perfil com a frase do que o agente pode) |
| **3. Humano pesa mais** | política Respeitar/Coexistir por agente; botão "Silenciar IA nesta conversa" (`ai_muted`) | médio (comportamento) | **feita** (ver 9.2) |
| **4. Hub "Agentes de IA"** | as quatro abas, redirecionamentos, remoção das páginas antigas, do OAuth, do webhook e da **Biblioteca de PDFs** (ver seção 6 e decisão 8) | médio (UX) | **feita** (ver 9.3) |
| **5. Fim da aprovação e uma esteira de envio** | remover `send_message`/`draft_reply`/sugestões, níveis, "Para aprovar" e modo sombra; `send_automatic_message` no motor de política; agendamento como recurso | **alto** (mexe em cobrança) | |
| **6. Grok primeiro** | guia **Conectar** com a configuração pronta da xAI; teste de ponta a ponta; depois os outros provedores | médio | |

### 9.1 Fase 1: o que foi feito

- `aiaccess/egress.go`: **uma única saída** (`MCP.egress`) usada por `addTool` (leitura), `addWrite` (escrita, antes sem filtro) e `GET /mcp/replies`. O teste `TestEveryOutputGoesThroughEgress` barra `mcp.AddTool` fora desses dois invólucros.
- `mask.go`: **S0 e P1 sempre ocultos**, sem opção. P1 = CPF (formatado, "cpf: …", ou 11 dígitos com dígitos verificadores válidos; celular de 11 dígitos continua à vista), RG, CNH, PIS/NIS, título, passaporte, nascimento. CNPJ, telefone, e-mail e CEP ficam **livres para token pessoal**; **OAuth segue com tudo oculto** até esse acesso sair (Fase 4).
- Por campo: `document` do contato é `[CPF oculto]` quando o `tax_id` tem 11 dígitos (pelo cadastro, não por adivinhar o texto) e o CNPJ quando tem 14.
- As opções antigas (`maskDocuments`, `maskPhones`, `maskEmails`, `showContactPhone`) continuam gravadas mas **não valem mais** para token pessoal; os interruptores saíram da tela, que agora explica as classes.
- **Parede de envio `dado_pessoal`** (`automation/personal.go`, em `SendAsAttendant` e `check_send`): a IA não envia CPF, RG, CNH, PIS, título, passaporte nem nascimento; vale para todo token, com ou sem raia. CNPJ, telefone, e-mail e valores passam.
- **Limite honesto:** texto livre é conferido por padrões (sem garantia de 100%); por isso a defesa é em duas pontas: o dado não chega à IA, e a IA não consegue enviá-lo.
- **Adiado:** parede S0 de envio para token sem raia (pedir "senha"/"código"): a raia já tem `credencial`; para token livre, "chave PIX" em cobrança seria barrada, então fica para a Fase 5 junto do motor de política único.

### 9.2 Fase 3: o que foi feito

- **Silêncio da equipe** (`conversations.ai_muted_at`, migração 48): botão na barra da conversa ("Silenciar a IA nesta conversa", qualquer pessoa que vê a conversa); API `PUT /conversations/{id}/ai-mute {muted}`; campo `aiMuted` na conversa. **Vence tudo**: recusa `ia_silenciada` em `send_as_attendant` (com ou sem raia) e no `check_send` de raia, e a conversa sai da lista que acorda a IA.
- **Política de presença por agente** (`api_tokens.presence`): `respect` (a IA não escreve com responsável na conversa nem com resposta de pessoa na última hora: `humano_ativo`) ou `coexist`. Vale para o atendente **sem raia**; com raia vale a opção `ignoreHuman` da raia. Tokens que já existem ficam em `coexist` (nada muda em produção); tokens novos nascem em `respect`. O administrador muda por token (`PUT /ai/tokens/{id}/presence`, seletor na linha do token); `my_access` diz a política em vigor.
- O silêncio (`ia_silenciada`) também barra os envios automáticos (`send_automatic_message` e o worker), feito na Fase 5.

### 9.3 Fase 4: o que foi feito

- **Hub "Agentes de IA"** em `/integracoes/mcp` (item único do menu, para todos): abas **Agentes** (tokens, perfil, raia, presença, permissões e privacidade), **Regras** (raias, assuntos, controles; só administrador), **Atividade** (resumo, pausa geral, "Para aprovar" quando houver e fila com histórico; só administrador) e **Conexão** (guia por provedor, Grok primeiro, e como o agente fica sabendo de uma resposta). Aba pedida por `?aba=`. `/automacao` redireciona para `?aba=regras`.
- **Saíram:** a página Atendimento por IA e a aba **Documentos** (Biblioteca de PDFs; `list_documents`, `automation_documents` e o anexo nos envios saíram na Fase 5); a página MCP antiga.
- **OAuth e webhook removidos** (decisão 6): código, rotas (`/oauth/*`, `/.well-known/*`, `/api/v1/ai/oauth|grants|webhook`), tela de consentimento, "Conexão por login", "Aplicativos conectados" e "Aviso automático". A migração 49 revoga tokens e concessões OAuth que ainda existiam; as tabelas ficam por ora. Só token pessoal Bearer; ChatGPT e claude.ai não conectam mais. O filtro de privacidade perdeu o modo "OAuth".
- **Como a IA é acordada sem configuração:** continua `wait_for_replies`/`list_pending_replies`/`GET /mcp/replies` (aberto: agente interno, ver seção 11).

**Ordem recomendada:** 0 → 1 → 2 → 3 → 4, depois 5 e 6. As fases 0 e 3 dão resultado percebido rápido (menos recusa e medição). A fase 1 sustenta a promessa de privacidade e vem **antes** de abrir mais autonomia.

### 9.4 Fase 5: o que foi feito
- **Saíram do servidor:** sugestões da IA para aprovar (`draft_reply`, `send_message`, `/ai/suggestions*`, tabela fica); modo sombra das raias (campo `mode`, rascunhos de raia e suas rotas); aprovação humana de envios automáticos (`/automation/sends/approve|reject`, nível 1/2: só existe o automático); Biblioteca de PDFs (`documents.go`, `list_documents`, `document_id` nos envios e na raia).
- **Saíram da tela:** "Para aprovar", seletor de autonomia por assunto, rascunhos e modo Sombra/Valendo das raias, cartão de sugestões na conversa, o evento `ai.suggestion`.
- **Mudanças de comportamento:** texto com termo de pressão ou valor digitado agora é **recusado** (código `revisao`), não vai mais para aprovação; envio automático respeita `ia_silenciada`; todo envio entra direto na fila (`approved`) e sai quando horário, ritmo e regras permitirem.
- **Migração 50:** cancela envios `pending_approval` e os com documento; **desativa** assuntos com nível < 3 e raias em sombra antes de normalizá-los (o administrador liga de novo se quiser); `mode` passa a `live`.
- **Adiado:** parede S0 de envio para token sem raia (chave PIX em cobrança); 👍/👎.

### 9.5 Fase 6: o que foi feito
- Cada perfil carrega `tools` (`aiaccess.ToolsFor(scopes)`), a lista exata para `allowed_tools`; vem na resposta de criação do token e na lista de tokens.
- Aba **Conexão → Grok**: requisição completa da API da xAI (`POST https://api.x.ai/v1/responses`) e o `curl` pronto, já com o token e o `allowed_tools` do perfil, sem `web_search`/`x_search`, e um roteiro de três passos (rodar, `my_access`, triagem).
- Teste de ponta a ponta `TestGrokConnectionEndToEnd`: cria o token, confere o `allowed_tools`, `initialize` + `tools/list`, leitura sem CPF e recusa de escrita com o motivo.
- Claude, ChatGPT e Gemini seguem para depois (OAuth saiu); conferir a documentação da xAI a cada entrega, porque o formato muda.

## 10. Riscos e como tratar

| Risco | Tratamento |
|---|---|
| **Vazamento de P1 em texto livre** (cliente digita o CPF de formas incomuns) | melhor esforço + validação de dígitos + amostra na auditoria; documentar o limite; nunca prometer 100% |
| **CPF de sócio dentro de contexto de empresa** | P1 por campo e por texto; empresa livre não inclui pessoa dos sócios |
| **IA escreve P1/S0 na resposta** | `dado_pessoal`/`credencial` recusam na saída (parede dura) |
| **Injeção de instrução em mensagem de cliente** | continua: texto de cliente vai como dado, com aviso em toda resposta; agente financeiro **sem** ferramentas de leitura de conversa (perfil já previsto em `mcp-autonomia-grok.md`) |
| **IA fala por cima de atendente** | política Coexistir só onde o administrador ligar; botão de silêncio; assinatura do agente; aviso ao responsável |
| **Número de WhatsApp restringido** (integração não oficial) | limites de velocidade e por cliente continuam como paredes duras; avaliar API oficial para volume alto |
| **Regressão na cobrança** ao unificar esteiras | fase 5 por último, com a esteira antiga ainda disponível e testes de integração por assunto |
| **Complexidade nova** (motor de política) | uma função, uma tabela de códigos, teste de cobertura de todas as 40 ferramentas |
| **Promessa de compatibilidade sem prova** | só o Grok é prometido; comunicar na tela quais provedores foram testados e quando |
| **Sem aprovação humana, uma mensagem errada sai direto** | perfis, limites, silêncio humano, telemetria com 👍/👎 e passagem para humano; pausa geral continua |
| **Sem OAuth, ChatGPT e claude.ai não conectam** | aceito por ora (decisão); reavaliar quando houver demanda |

## 11. Decisões tomadas (04/12/2026)

1. **Telefone e e-mail de pessoa física:** visíveis para a IA (são úteis ao trabalho). Classe C3 livre.
2. **CPF de sócio:** sempre dado sensível (P1), mesmo dentro do cadastro da empresa.
3. **Presença humana:** o humano pesa mais (padrão "respeitar", com botão de silêncio que sempre vence); a coexistência é opção por agente.
4. **Aprovação humana:** **sai de vez** (não é usada). Inclui pedidos de envio, sugestões, níveis por assunto e "Para aprovar". O modo sombra sai junto (a confirmar, ver 4.4).
5. **Nome da aba:** **Agentes de IA**.
6. **OAuth e webhook:** saem, salvo se reformulados em algo interno que funcione sem configuração manual (ideias na seção 6).
7. **Provedor inicial:** **Grok**.
8. **Biblioteca de PDFs:** **sai** (não é usada): aba Documentos, `list_documents`, `automation_documents` e o anexo de documento nos envios. Remoção na Fase 4 (tela) e 5 (anexo no envio).

**Ainda em aberto**
- Confirmar que o **modo sombra** também sai (hoje 0 uso) ou se vira "simulação" sem revisão.
- Como **acordar a IA sem configuração** (agente interno agendado ou listener embutido), antes de remover `GET /mcp/replies` e o `chathm-listen`.
- 👍/👎 na mensagem da IA: onde aparece e quem pode avaliar.

## 12. Fora do escopo

Mudar a integração do WhatsApp; novo provedor de modelo hospedado pelo ChatHM (o agente roda no provedor ou no computador do cliente, como hoje); voz; API oficial do WhatsApp.
