# Frontend (`apps/web`)

React 19 + TypeScript + Vite, Tailwind CSS v4, TanStack Query, React Router, painéis redimensionáveis
(`react-resizable-panels`) e ícones próprios (`src/components/icons.tsx`, veja [`icones.md`](icones.md)).

## Estrutura

```
src/
├── app/               # rotas (router.tsx) e Root: decide login → MFA → aplicação
├── components/        # UI compartilhada: Avatar, Menu, Modal/ui, InfoTip, NoticeHost, list, FormattedText, RichText, ProviderLogo
├── lib/               # api (cliente + CSRF), theme, format, cn, env, demo-api (só no build de demonstração)
└── features/
    ├── auth/          # login, verificação/ativação de MFA, hook useMe
    ├── shell/         # TopBar, Sidebar (menu único), tema, troca de perfil, layout em painéis
    ├── conversations/ # lista, chat, mensagens, composer, painel do contato, corretor de acentos, reações, prévia de PDF
    ├── internal/      # chat interno da equipe
    ├── queues/  tags/ # filas e classificação; etiquetas
    ├── contacts/      # clientes
    ├── agenda/        # compromissos, prazos e lembretes
    ├── team/          # Equipe: pessoas e equipes
    ├── whatsapp/      # conexão (QR, estado)
    ├── agents/        # hub "Agentes de IA" (abas Agentes, Regras, Atividade, Conexão) em /integracoes/mcp
    ├── mcp/           # tokens, permissões e guia de conexão (Grok primeiro)
    ├── automation/    # raias, assuntos, controles gerais e fila/histórico de envios (usados pelo hub)
    ├── realtime/      # WebSocket e invalidação de dados
    ├── settings/      # Configurações: tema, perfil, MFA, troca de senha
    └── placeholder/   # ComingSoon (hoje sem uso nas rotas)
```

## Layout

- Menu lateral único à esquerda → lista de conversas → chat, separados por divisórias arrastáveis
  (tamanhos salvos no navegador). O perfil do usuário (com "Sair") fica no rodapé do menu lateral, abaixo de
  Configurações; o cabeçalho tem apenas o logo e o seletor de tema.
- Painel do contato fechado por padrão; abre ao clicar no nome/foto no cabeçalho do chat.
  Em telas ≥1280px vira uma coluna; em telas menores sobrepõe o chat sem desmontá-lo.
- Rascunhos ficam por conversa (sessionStorage): sobrevivem à troca de conversa e ao abrir/fechar o painel.
- Abaixo de 1024px o menu vira gaveta (☰); abaixo de 768px lista e chat se alternam (botão voltar).
- Toda tela (fora Conversas) usa `Page` + `PageHeader` de `components/list.tsx`: mesmo fundo, altura e título; a ajuda vai em
  `info` e os botões em `actions`. Duas abas dentro da tela usam `SegmentedTabs`.
- O cabeçalho do chat reage à largura do painel (container query), não da tela: abaixo de 576px as ações vão para o menu ⋮ e
  os selos descem para baixo do nome.
- Tema claro / escuro / sistema: tokens CSS em `index.css` (`bg-panel`, `text-muted`, `bg-out`…),
  aplicado antes do primeiro paint e salvo no usuário (`PATCH /me/preferences`).

## Dados

| Área | Fonte |
|---|---|
| Login, MFA, sessão, tema, Equipe, Configurações | API real |
| Conversas, mensagens, observação do contato, Conexão WhatsApp | API real + WebSocket (`features/realtime`) |
| Filas / Segmentos, Etiquetas, responder (assumir), encerrar, etiquetar | API real |
| Anexos, áudio, figurinhas, reações, agenda, chat interno, Agentes de IA | API real (anexos e áudio ligados desde a Fase 4) |

`features/conversations/store.ts` escolhe a implementação no build: `store.api.ts` no app e `store.mock.ts`
(dados fictícios) somente no build de demonstração — o bundle de produção não contém os dados fictícios.

## Agentes de IA (`features/agents`, `mcp`, `automation`)

Uma só tela em `/integracoes/mcp`, com abas por `?aba=`: **Agentes** (tokens, perfil de cada um, presença, raia, permissões), **Regras** (raias, assuntos dos avisos,
controles gerais), **Atividade** (fila e histórico de envios, pausa geral) e **Conexão** (guia por cliente; o Grok vem primeiro, com o `allowed_tools` do perfil do token).
`/automacao` redireciona para `?aba=regras`. Regras e limites são do servidor; a tela só descreve e valida o formulário. O botão de **silenciar a IA** fica na conversa.
Vigente: [`mcp-blueprint-v2.md`](mcp-blueprint-v2.md).

## Configurações

`/configuracoes` (`features/settings`): a pessoa no topo e um quadro por assunto (**Segurança**, **Preferências** e, só para admin, **Administração**), em duas colunas
quando há 56rem livres e uma só abaixo disso. Dentro dos quadros toda linha é igual: nome e uma frase à esquerda, controle à direita; o que ocupa espaço (trocar senha)
abre em janela. Ajuste novo: `SwitchRow` (liga/desliga) ou `SettingRow` (outro controle) dentro de um `SettingsPanel`, de `SettingRow.tsx`. Sons e microfone não ficam aqui.

## Telas da Fase 3

- **Filas / Segmentos** (`features/queues`), no padrão de listas do WhatsApp (componentes em `components/list.tsx`):
  - `/filas`: uma linha por fila (ícone, nome, "Equipe X · N em atendimento", contador verde de aguardando, seta).
    Tocar abre a lista de conversas já filtrada (`/conversas?fila=folha`). Atendentes só veem as filas da
    própria equipe + Não atribuídos. A engrenagem (só admin) leva à configuração.
  - `/filas/configurar` (admin): testar uma mensagem e lista de segmentos (+ Novo segmento).
  - `/filas/configurar/:key` (admin): Nome, Equipe, interruptor "Classificar mensagens", palavras e
    expressões (tocar edita a prioridade ou remove) e Excluir segmento; edições em janelas simples.
  - Princípios: a linha é a unidade, sem caixas por item; opções raras atrás da engrenagem e em telas próprias;
    verde como único destaque; textos de ajuda de uma linha. Não existe guia de design oficial do WhatsApp,
    então o padrão segue as listas de configurações dele e a documentação de listas da Apple e do Material.
- **Etiquetas** (`features/tags`): catálogo; só o admin cria, renomeia e exclui.
- **Chat**: responder assume a conversa; se outra pessoa assumir antes, o texto volta ao campo e o aviso explica.
  Conversa assumida por outra pessoa bloqueia o campo e some da lista de quem perdeu o acesso (evento
  `conversation.removed`). Falha de envio mantém a bolha com "Tentar de novo".
- Balões com imagem: borda fina, imagem de ponta a ponta, legenda e autor abaixo, hora sobre a imagem sem legenda.

## Agenda

Calendário mensal com card flutuante por item; compromissos e prazos; visibilidade por equipe. Persistida no PostgreSQL desde a migração 7; detalhes em [`agenda.md`](agenda.md).

## Tipografia

Roboto Variable (empacotada com o app via `@fontsource-variable/roboto`, sem chamadas externas), como no WhatsApp Web; detalhes em [`tipografia.md`](tipografia.md). Corpo em 13,5px.
Escala usada: 10,5–11px (metadados, horários), 12–12,5px (prévias, rótulos), 13–13,5px (texto, nomes),
15–16px (títulos de painel), 20px (títulos de página).

Já funcionam na interface com os dados fictícios: envio otimista (pendente → enviada, falha marcada),
assumir a conversa ao responder, bloqueio do composer quando outra pessoa atende, encerrar atendimento,
anexar documento/imagem (local), gravar áudio pelo navegador (MediaRecorder), busca na conversa,
filtros Todas / Não lidas / Minhas / Gerais e filtro por segmento.

## Sem suporte por decisão

Ligação e chamada de vídeo não aparecem no cabeçalho do chat: o blueprint não as inclui e o adaptador
WhatsApp não as oferece.

## Build de demonstração

`pnpm --filter @chathm/web build:demo` gera `apps/web/dist-demo/`, uma versão estática com a API simulada
no navegador (`src/lib/demo-api.ts`) e navegação em memória, para mostrar a interface sem backend.
Contas: `admin@hm.com.br`, `heliton@hm.com.br`, `paula@hm.com.br`, todas com a senha `demo`.
O build normal não inclui esse código (a condição `import.meta.env.VITE_DEMO` é eliminada pelo bundler).

## Conversas: arquivos, digitando e quem atende

- **Documentos** (`conversations/docKind.ts`, `DocBadge.tsx`): PDF, Word, Excel e PowerPoint têm ícone próprio (cor e letra de cada
  aplicativo, desenho próprio, sem usar as marcas registradas). Reconhecidos pela extensão (maiúsculas não importam) e, na falta
  dela, pelo tipo MIME. PDF abre no visualizador do app; Word/Excel/PowerPoint baixam o arquivo com o nome certo, e o navegador
  oferece abrir no Office instalado no computador (o app não abre `.docx`/`.xlsx` por dentro, para não enviar o arquivo a terceiros).
- **Arrastar arquivos** (`useFileDrop.tsx`, `DropOverlay.tsx`): arrastar do Explorer/Finder para qualquer ponto do chat mostra
  “Solte para enviar” e abre a mesma prévia de anexos de “Anexar” (até 10 arquivos de 25 MB; jpeg/png/webp vão como foto, o
  resto como documento). Se não dá para enviar (outra pessoa atende, encerrado, adiado), o aviso diz o motivo. Soltar fora do
  chat ou em pasta nunca abre o arquivo no navegador; pasta e arquivo vazio mostram aviso.
- **Quem está atendendo** (`useBriefNotice.ts`): o aviso sob o cabeçalho aparece ao abrir a conversa e quando muda quem atende, e se
  recolhe sozinho em 4 segundos (com o mouse ou o foco nele, espera). A seta no cabeçalho mostra de novo.
- **Texto comprido sem espaços** (chave de NFS-e, código): quebra dentro do balão (`wrap-anywhere`); a conversa nunca rola para o lado.
- **Mensagem com título** (`MessageText.tsx`, `lib/messageTitle.ts`): se a primeira linha é toda em negrito (emoji em volta não conta) e há
  texto depois, ela vira título (16,4 px em telas grandes, 16 nas demais), o texto corrido fica a 88% da cor e os outros negritos viram
  subtítulos. Sem título, a mensagem aparece como antes. O autor (grupo ou IA) é menor e mais leve, para não disputar com o título.
- **Datas no chat** (`ChatDividers.tsx`): a data por extenso (“Quarta-feira, 9 de dezembro”) é o único marcador em destaque. O fundo do
  selo mostra a antiguidade (`dayAge`): branco até 7 dias, verde até 30, azul até 90 e lilás depois. “Novo
  atendimento” e a hora depois de uma pausa são texto pequeno e apagado; se o atendimento começa junto com o dia, vai no selo da data. Ao rolar o histórico, a data do trecho flutua no alto e some 1,5 s
  depois de parar.
- **Colar arquivos** (`pastedFiles.ts`): Ctrl+V no chat abre a prévia de anexos com o cursor já na legenda (no celular não, para o
  teclado não cobrir a prévia). Com a prévia aberta, cada Ctrl+V junta mais arquivos à seleção (até 10), e texto colado vai para a
  legenda. Digitar depois de clicar numa miniatura também continua a legenda. Enter envia todos os arquivos e Shift+Enter pula linha. Ao fechar, o cursor volta para a caixa de mensagem.
- **Digitando**: além do cabeçalho e da lista, uma bolha com três pontos aparece no fim das mensagens (e a conversa rola até ela
  se a pessoa já está no fim).
- **Encerrar** (`useEndFlow.tsx`): ao encerrar para todos, um aviso (`lib/notices`) oferece “Desfazer” por 10 s; reabre a mesma
  conversa no servidor, com o mesmo responsável, e refaz o adiamento que estava na tela.
- **Ordem da lista** (`conversationFilter.ts`): por ordem de chegada. Quem espera resposta há mais tempo fica no topo e insistir não
  muda o lugar; depois vêm as respondidas e os grupos, da mais recente para a mais antiga. Adiadas seguem pelo horário de retorno.
- **Espera** (`waiting.ts`): na lista, “Esperando há 25 min” a partir de 5 min sem resposta, em cinza; amarela a partir de 15 min e vermelha a partir de 3 h.
  Grupos e adiadas não mostram.
- **Nome no cabeçalho**: o mesmo da lista; contato não salvo mostra o telefone ao lado.
- **Quem atende**: o primeiro nome do responsável aparece embaixo da hora na lista de conversas e, dentro da conversa, em um selo ao lado do nome do cliente (“Você” para
  o próprio usuário). A etiqueta da fila geral só diz “Não atribuídos” enquanto ninguém atende; com responsável, diz “Fila geral”.
