# Blueprint v2: agentes de IA no ChatHM (MCP + Atendimento por IA em um só lugar)

Status: **proposta para decisão, nada implementado.** Escrito em 04/12/2026 a partir de `mcp.md`, `mcp-automacao.md`, `mcp-raia.md`,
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
| **P1, pessoa física sensível** | CPF (inclusive o de sócio), RG, CNH, PIS, título de eleitor, passaporte, data de nascimento, endereço residencial, foto/documento/selfie | **nunca sai.** Aparece como `[CPF]`, `[RG]`... A IA localiza o cadastro pelo número que ela já conhece (`find_contact`), sem ver o valor. Não pode escrevê-lo em mensagem |
| **E2, empresa** | CNPJ, razão social, regime, CNAE, endereço comercial, honorários, cobranças, guias, competências, prazos, certidões, filas, etiquetas, agenda | **livre**, sem opção de ocultar |
| **C3, contato** | nome, telefone, e-mail de quem conversa | **livre quando o contato é de empresa** (tem CNPJ ou está ligado a uma). Contato de pessoa física sem empresa: nome livre, telefone e e-mail seguem uma opção (padrão: visíveis, pois o trabalho exige) |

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

**Migração:** as três opções atuais viram um padrão único (P1 oculto, E2 livre, C3 conforme o item acima). Quem hoje liberou documentos para o agente financeiro
continua podendo, **por agente** e só para o que for E2 (CNPJ), nunca P1.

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
Rodadas por conversa · mensagens seguidas sem resposta · mensagens por cliente por dia · fila (opcional) · links permitidos · exigir fontes · modo sombra (opcional, padrão **desligado**).

### 4.3 Presença humana: de "parede" para "coexistência"
Hoje, atendente na conversa **bloqueia** a IA (`humano_ativo`), e foi 86% das recusas de envio. Proposta:

| Política | Comportamento |
|---|---|
| **Respeitar** (padrão do perfil Atendente) | IA se cala se há responsável ou resposta humana recente (como hoje) |
| **Coexistir** (padrão do perfil Financeiro) | IA envia mesmo com responsável; a mensagem sai com a assinatura do agente (já existe) e o responsável é avisado |

Em qualquer política, a pessoa tem um botão **"Silenciar IA nesta conversa"** (`ai_muted`), que vira parede dura para aquela conversa até ser desfeito.
Assim o controle sai do sistema (bloqueio por padrão) e vai para quem está atendendo (silêncio sob demanda). A opção `ignoreHuman` publicada em 04/12
é o primeiro passo disso e passa a ser a política "Coexistir".

### 4.4 Uma esteira de envio, não duas
`send_as_attendant` e `send_automatic_message` passam pelo **mesmo motor de política** (seção 5). O agendamento ("enviar amanhã às 9h") vira recurso da esteira,
não um sistema de autonomia à parte (níveis 1/2/3, aprovação, janela de revisão). A aprovação continua existindo como **modo sombra opcional**, mas deixa de ser
o caminho padrão. **Antes de remover qualquer coisa:** confirmar que `automation.*` segue sem uso (hoje: 2 chamadas) e migrar os assuntos configurados.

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

**O que passa a ser tratado como camada de conexão, não de produto:** OAuth, webhook e listener ficam na aba **Conexão** (seção 7), com guia por provedor.
Não recebem investimento novo até haver uso.

**O que falta provar (fase 6):** teste real com Claude Desktop/Code, ChatGPT, claude.ai e Gemini, com uma matriz "conecta, lista ferramentas, lê, envia".
Os requisitos dos provedores mudam rápido; conferir a documentação oficial a cada entrega (como já diz `mcp.md`). Só o Grok tem uso comprovado.

**Neutralidade:** nenhuma regra de negócio depende do provedor. O provedor só define identidade visual (logo e nome acima da mensagem) e a forma de conectar.

## 7. Nova tela: o hub "MCP"

Uma página só, em `/integracoes/mcp`. A rota atual de Atendimento por IA (`/automacao`, só administrador) passa a redirecionar para a aba equivalente.
Quem não é administrador vê **Meus agentes** (os próprios tokens), como hoje.

| Aba | Conteúdo | Substitui |
|---|---|---|
| **Agentes** | lista (nome, provedor, perfil, política de presença, última atividade, saúde); criar; **Conectar** (passo a passo por provedor); revogar | MCP → Tokens de acesso, "Raia da IA" por token |
| **Regras** | perfis, limites por agente, privacidade (classes S0/P1/E2/C3), pausa geral, assunto/tarefa e links, fontes | Atendimento por IA → Controles, Raias, Assuntos; MCP → Permissões e Privacidade |
| **Atividade** | linha do tempo de chamadas e decisões, recusas por código, passagens para humano, rascunhos (sombra) e envios agendados; métricas por agente | Atendimento por IA → Para aprovar, Fila e histórico; lista de passagens |
| **Biblioteca** | PDFs de guias e diretrizes por assunto | Atendimento por IA → Documentos |
| **Conexão** | guia por provedor, aplicativos conectados por login (OAuth), aviso por webhook, listener | MCP → Como conectar, Aplicativos conectados, Aviso automático |

**Regras de desenho:** poucas abas; nenhuma aba some por falta de dados (hoje "Para aprovar" e "Fila" aparecem e somem); explicações em ícone de informação
(padrão já adotado no app); cada agente mostra **o que ele pode** em uma frase ("Atendente: responde e inicia conversa; não vê CPF; coexiste com atendente humano").

## 8. Observabilidade (o que falta medir)

Registrar, **sem conteúdo de mensagem**:
- por chamada: agente (nome, provedor), perfil, ferramenta, **código de decisão** (ok, recusa com código, erro com motivo), duração;
- **polling agregado:** `GET /mcp/replies` conta por janela (por exemplo, por minuto), em vez de uma linha por chamada (corta cerca de 90% do log);
- **sinal de qualidade:** botão 👍/👎 da equipe numa mensagem da IA, e contagem de "equipe apagou ou corrigiu depois", "cliente reclamou" (já vira passagem) e "cliente pediu PARAR após a mensagem";
- painel por agente: mensagens enviadas, recusas por código, passagens, tempo até a primeira resposta, custo estimado se houver chave de provedor.

## 9. Fases (cada uma publicável sozinha, sem reemitir token)

| Fase | O quê | Risco | Pré-requisito |
|---|---|---|---|
| **0. Telemetria** | agregar polling; gravar agente, código de decisão e motivo de erro; 👍/👎 na mensagem da IA | baixo (só log) | nenhum |
| **1. Classes de dado e filtro de saída único** | classes S0/P1/E2/C3; filtro por campo (CPF vs CNPJ); `dado_pessoal` na saída; teste com corpus de textos reais mascarados | **médio** (privacidade) | decisão 11.1 e 11.2 |
| **2. Agente e perfis** | tabela/visão de agente, perfil derivado de escopos e raia; sem mudar o token | baixo | fase 0 |
| **3. Coexistência e silêncio** | política Respeitar/Coexistir por agente; botão "Silenciar IA nesta conversa" (`ai_muted`) | médio (comportamento) | fase 2 |
| **4. Hub de tela** | as cinco abas, redirecionamentos, remoção das três páginas antigas | médio (UX) | fases 2 e 3 |
| **5. Uma esteira de envio** | `send_automatic_message` passa pelo motor de política; níveis e aprovação viram modo sombra opcional; agendamento vira recurso | **alto** (mexe em cobrança) | fase 1; confirmar uso zero; migrar assuntos |
| **6. Provedores** | matriz de testes reais; guia "Conectar" por provedor; revisar OAuth e webhook | médio | acesso às contas de teste |

**Ordem recomendada:** 0 → 1 → 2 → 3 → 4, depois 5 e 6. As fases 0 e 3 dão resultado percebido rápido (menos recusa e medição). A fase 1 é a que sustenta a promessa de privacidade e deve vir **antes** de abrir mais autonomia.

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
| **Promessa de compatibilidade sem prova** | fase 6; comunicar na tela quais provedores foram testados e quando |

## 11. Decisões que dependem de você

1. **Contato de pessoa física sem empresa:** telefone e e-mail ficam visíveis para a IA? *Sugestão:* sim (o trabalho exige), com opção de ocultar.
2. **Sócios e responsáveis:** o CPF de sócio é sempre P1, mesmo dentro do cadastro da empresa? *Sugestão:* sim.
3. **Coexistência como padrão:** para o perfil **Atendente** o padrão é respeitar ou coexistir? *Sugestão:* respeitar; coexistir só no Financeiro e por escolha do administrador.
4. **Aprovação humana:** manter como modo sombra opcional (padrão desligado) ou remover de vez após a fase 5? *Sugestão:* manter opcional.
5. **Nome da aba:** "MCP" ou algo que o escritório entenda melhor (por exemplo, "Agentes de IA")? *Sugestão:* "Agentes de IA (MCP)".
6. **OAuth e webhook:** manter como estão (sem investimento) ou desligar para simplificar? *Sugestão:* manter na aba Conexão, sem investimento até haver uso.
7. **Quais provedores testar primeiro na fase 6:** Claude, ChatGPT, Gemini? Quais contas de teste existem?

## 12. Fora do escopo

Mudar a integração do WhatsApp; novo provedor de modelo hospedado pelo ChatHM (o agente roda no provedor ou no computador do cliente, como hoje); voz; API oficial do WhatsApp.
