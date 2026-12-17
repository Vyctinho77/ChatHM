# Chat interno

Um grupo do escritório, no estilo do WhatsApp, para a equipe tirar dúvidas. Nada aqui passa pelo
WhatsApp, aparece para clientes, entra nas ferramentas do MCP ou alimenta as sugestões da IA.

## Na tela

- **Onde fica:** a aba **Chat interno** está no menu lateral, logo abaixo de **Envios automáticos** (que só o
  administrador vê; para os demais perfis ela vem depois de **MCP**). Todos os perfis têm a aba.
- **Como abre:** ao clicar, o chat ocupa o painel onde as conversas normais aparecem, e a lista de contatos continua
  à vista ao lado. Ao sair (Conversas, ou escolher um contato), o painel volta ao estado vazio de sempre; ao voltar,
  o histórico está lá. Em telas pequenas, ele ocupa a tela toda, com um botão de voltar.
- **Quem escreveu:** acima da primeira mensagem de cada sequência aparecem o nome (com uma cor própria da pessoa), o
  perfil (Administrador, Gestor ou Atendente) e a equipe. Pessoas desativadas aparecem como "(desativado)". O cabeçalho
  mostra quantas pessoas há no escritório, e clicar nele lista todo mundo com perfil e equipes.
- **Notificação:** a aba mostra um selo com o número de mensagens não lidas (99+ acima disso), atualizado ao vivo, e o
  leitor de tela o anuncia ("Chat interno: 3 mensagens não lidas, 1 mencionando você"). Quando alguma das não lidas
  cita a pessoa, o selo ganha um "@" em destaque. Com o chat aberto e a rolagem no fim, o que chega é marcado como lido;
  lendo mais acima, aparece o aviso "N novas mensagens" (ou "@ N menções") para descer.
- **Som:** só toca quando a pessoa é mencionada (padrão), a cada mensagem ou nunca, à escolha em **Configurações →
  Sons e notificações → Som do chat interno**. O sino no topo do chat silencia e reativa depois, sem abrir
  Configurações. Com o chat aberto e em foco toca o som de dentro da conversa; fora dele, a notificação escolhida.
- **@menção:** digitar `@` abre a lista das pessoas do escritório (nunca a própria), que filtra pelo início de
  qualquer palavra do nome, sem diferenciar acento nem maiúscula. As setas escolhem, **Enter** ou **Tab** inserem o nome
  e **Esc** fecha a lista sem apagar o texto. A mensagem mostra cada `@Nome` em destaque (em tom mais forte quando é de
  você que falam) e a pessoa citada recebe a notificação. E-mails como `ana@empresa.com` não abrem a lista.
  Editar uma mensagem refaz as menções: quem deixou de ser citado sai da conta e quem entrou passa a contar.
- **Conversa de cliente:** no menu de anexar (clipe), **Conversa de cliente** abre uma busca pelas conversas que a pessoa
  já vê, com um comentário opcional, e põe um cartão no chat. O cartão mostra o contato, a situação do atendimento e
  **Abrir conversa**, e só para quem também pode ver aquela conversa. Para as demais pessoas ele aparece como "Conversa
  de um cliente · Você não tem acesso a esta conversa", sem nome, telefone nem link: a mensagem guarda apenas o id da
  conversa e o contato é consultado para cada pessoa na hora. Não há cartão para a demonstração.
- **Escrever:** o mesmo campo do chat principal: texto, emojis, fotos, documentos (também arrastando ou colando),
  mensagem de voz e localização, com o rascunho guardado. Clique direito (ou toque longo) numa mensagem abre
  **Responder**, **Copiar**, **Baixar** (arquivos), **Editar** (as suas, até 24 horas) e **Apagar** (as suas; gestor e
  administrador apagam qualquer uma). Não há tiques de entrega/leitura, encaminhar nem "dados da mensagem", que só fazem
  sentido no WhatsApp. Mensagem não enviada mostra "Tentar de novo".
- **Histórico:** abre nas 50 mensagens mais recentes; as anteriores carregam ao rolar para cima.
- **Demonstração:** a versão de demonstração tem uma sala de exemplo só de texto (sem anexos).

## Regras do servidor

- **Quem usa:** toda pessoa autenticada (com a verificação em duas etapas concluída), de qualquer perfil.
- **Uma sala só**, "Escritório". O banco já guarda o tipo da sala (`internal_rooms.kind`), então salas por equipe
  podem vir depois sem mudar as mensagens.
- **Quem escreveu:** cada mensagem traz `authorId`, `authorName`, `authorRole` (`admin`, `manager` ou `agent`) e
  `authorActive`. Os dados são lidos na hora, não gravados na mensagem: se o perfil ou o nome mudar, a conversa toda
  acompanha, e uma pessoa desativada aparece como inativa.
- **Tipos:** texto (até 4000 caracteres), imagem, áudio, documento, localização e cartão de conversa de cliente, com
  resposta citada (`replyTo`).
  Anexos passam pelo mesmo processamento e limite de tamanho do chat principal (bloqueio de executáveis, verificação,
  conversão de áudio) e ficam no mesmo armazenamento privado, sem URL pública. Não há sticker.
- **Editar:** só a autora, só texto, até 24 horas depois do envio. A mensagem ganha `editedAt`.
- **Apagar:** a autora apaga a própria; gestor e administrador apagam a de qualquer pessoa. O conteúdo e o anexo somem
  (fica a marca `deleted`), e quem apaga a mensagem de outra pessoa gera um registro de auditoria
  `internal_chat.message.moderate` com a autora, nunca com o texto. Uma mensagem citada que foi apagada aparece como apagada.
- **Menções:** quem escreve manda `mentions: [{ id, name }]`. O servidor confere cada uma: pessoa ativa, `name` igual ao
  nome atual dela e `@name` presente no texto (senão 422), no máximo 20 por mensagem; quem escreve nunca é mencionada
  e repetidas contam uma vez. Ficam em `internal_mentions` e na mensagem (`mentions`), e alimentam `room.mentions`.
- **Conversa compartilhada:** só compartilha quem já enxerga a conversa (senão 422, sem revelar se ela existe).
  `GET /api/v1/internal-chat/shared-conversations/{id}` devolve contato e situação, ou 404 para quem não pode ver.
- **Não lidas:** cada pessoa tem um marcador (`internal_reads.last_read_seq`). Só contam mensagens de outras pessoas
  que não foram apagadas. Quem entra no escritório, ou abre o chat pela primeira vez, começa sem não lidas: o histórico
  anterior não vira selo.

## API

Rotas autenticadas, com CSRF nas alterações.

| Rota | O que faz |
|---|---|
| `GET /api/v1/internal-chat/room` | Sala e estado de leitura: `{ id, name, unread, mentions, lastReadSeq, lastSeq }` (`mentions` = não lidas que citam a pessoa) |
| `GET /api/v1/internal-chat/messages?limit=&before=` | Até `limit` mensagens (padrão 50, máximo 100) em ordem cronológica; sem `before` as mais recentes, com `before=<seq>` as anteriores. `hasMore` indica mensagens mais antigas |
| `POST /api/v1/internal-chat/messages` | JSON `{ id?, text, replyTo?, mentions? }`, `{ kind: "conversation", sharedConversationId, text? }` (o texto é um comentário) ou `{ kind: "location", lat, lng, name?, address? }`; anexo em `multipart/form-data` (`id`, `kind`, `text`, `hd`, `waveform`, `replyTo`, `file`). 201 nova, 200 repetição do mesmo `id` (idempotente), 409 se o `id` é de outra pessoa |
| `PATCH /api/v1/internal-chat/messages/{id}` | `{ text, mentions? }` |
| `DELETE /api/v1/internal-chat/messages/{id}` | Apaga para todos (204) |
| `POST /api/v1/internal-chat/read` | Marca tudo como lido e devolve a sala |
| `GET /api/v1/internal-chat/attachments/{id}` | Arquivo do anexo; sessão conferida a cada pedido |
| `GET /api/v1/internal-chat/shared-conversations/{id}` | Contato e situação da conversa de um cartão; 404 para quem não pode vê-la |

As mensagens vêm no mesmo formato "achatado" do chat principal (`id`, `kind`, `text`/`caption`, `url`, `quoted`,
`sentAt`…), com `seq` (ordem e cursor) e sem `direction`: como o mesmo evento vai a todas as sessões, quem desenha
decide se a mensagem é sua comparando `authorId`. `conversationId` é o id da sala.

## Tempo real

| Evento | Quem recebe | Conteúdo |
|---|---|---|
| `internal.message.created` | todas as sessões | a mensagem |
| `internal.message.updated` | todas as sessões | a mensagem editada ou apagada |
| `internal.read` | só as abas da pessoa que leu | `{ unread, mentions, lastReadSeq }` |

## Dados

Migração `backend/migrations/00034_internal_chat.sql`: `internal_rooms`, `internal_messages` (com `seq` único e
crescente), `internal_attachments` e `internal_reads`. Migração `00035_internal_chat_mentions.sql`: `internal_mentions`
e o tipo de mensagem `conversation`. Todas as tabelas com RLS ativado e acesso direto revogado dos papéis públicos; o
acesso passa pela API.


## Conversa da equipe dentro do atendimento

Além do chat do escritório, **cada conversa de cliente tem a sua conversa da equipe**: um painel só dos atendentes para
discutirem aquele caso sem sair da tela.

- **Na tela:** as mensagens internas aparecem **sempre** no meio do histórico do cliente, por horário, como bolhas "fantasma"
  (âmbar, borda tracejada, cadeado e "Interna · nome"), sem precisar ligar nada. Abrir a conversa marca as internas como lidas.
  Um botão de balões ao lado da caixa de texto (à esquerda, na mesma linha, com o tamanho de um botão grande) só escolhe **para
  quem você escreve**: ligado (**modo equipe**), a caixa fica âmbar e o que você escrever vai só para a equipe; clicar de novo
  volta a escrever para o cliente (o rascunho do cliente não se perde). **Responder** ou **Editar** numa bolha interna liga o modo
  equipe sozinho. O cliente nunca vê nem recebe nada do que for interno: as internas vêm de outra rota e de outras tabelas, e
  nunca passam pelo envio ao WhatsApp. O ícone fica disponível mesmo quando o campo do cliente está bloqueado (conversa com
  outro atendente, adiada ou encerrada), para a equipe poder conversar.
- **Escrever:** o mesmo campo do chat principal: texto, emojis, fotos, documentos (também arrastando ou colando),
  mensagem de voz e localização, com o rascunho guardado. Clique direito (ou toque longo) numa mensagem abre
  **Responder**, **Copiar**, **Baixar** (arquivos), **Editar** (as suas, até 24 horas) e **Apagar** (as suas; gestor e
  administrador apagam qualquer uma). Não há tiques de entrega/leitura, encaminhar nem "dados da mensagem", que só fazem
  sentido no WhatsApp. Mensagem não enviada mostra "Tentar de novo".
- **Histórico:** abre nas 50 mensagens mais recentes; as anteriores carregam ao rolar para cima.
- **Demonstração:** a versão de demonstração tem uma sala de exemplo só de texto (sem anexos).

## Regras do servidor

- **Quem usa:** toda pessoa autenticada (com a verificação em duas etapas concluída), de qualquer perfil.
- **Uma sala só**, "Escritório". O banco já guarda o tipo da sala (`internal_rooms.kind`), então salas por equipe
  podem vir depois sem mudar as mensagens.
- **Quem escreveu:** cada mensagem traz `authorId`, `authorName`, `authorRole` (`admin`, `manager` ou `agent`) e
  `authorActive`. Os dados são lidos na hora, não gravados na mensagem: se o perfil ou o nome mudar, a conversa toda
  acompanha, e uma pessoa desativada aparece como inativa.
- **Tipos:** texto (até 4000 caracteres), imagem, áudio, documento, localização e cartão de conversa de cliente, com
  resposta citada (`replyTo`).
  Anexos passam pelo mesmo processamento e limite de tamanho do chat principal (bloqueio de executáveis, verificação,
  conversão de áudio) e ficam no mesmo armazenamento privado, sem URL pública. Não há sticker.
- **Editar:** só a autora, só texto, até 24 horas depois do envio. A mensagem ganha `editedAt`.
- **Apagar:** a autora apaga a própria; gestor e administrador apagam a de qualquer pessoa. O conteúdo e o anexo somem
  (fica a marca `deleted`), e quem apaga a mensagem de outra pessoa gera um registro de auditoria
  `internal_chat.message.moderate` com a autora, nunca com o texto. Uma mensagem citada que foi apagada aparece como apagada.
- **Menções:** quem escreve manda `mentions: [{ id, name }]`. O servidor confere cada uma: pessoa ativa, `name` igual ao
  nome atual dela e `@name` presente no texto (senão 422), no máximo 20 por mensagem; quem escreve nunca é mencionada
  e repetidas contam uma vez. Ficam em `internal_mentions` e na mensagem (`mentions`), e alimentam `room.mentions`.
- **Conversa compartilhada:** só compartilha quem já enxerga a conversa (senão 422, sem revelar se ela existe).
  `GET /api/v1/internal-chat/shared-conversations/{id}` devolve contato e situação, ou 404 para quem não pode ver.
- **Não lidas:** cada pessoa tem um marcador (`internal_reads.last_read_seq`). Só contam mensagens de outras pessoas
  que não foram apagadas. Quem entra no escritório, ou abre o chat pela primeira vez, começa sem não lidas: o histórico
  anterior não vira selo.

## API

Rotas autenticadas, com CSRF nas alterações.

| Rota | O que faz |
|---|---|
| `GET /api/v1/internal-chat/room` | Sala e estado de leitura: `{ id, name, unread, mentions, lastReadSeq, lastSeq }` (`mentions` = não lidas que citam a pessoa) |
| `GET /api/v1/internal-chat/messages?limit=&before=` | Até `limit` mensagens (padrão 50, máximo 100) em ordem cronológica; sem `before` as mais recentes, com `before=<seq>` as anteriores. `hasMore` indica mensagens mais antigas |
| `POST /api/v1/internal-chat/messages` | JSON `{ id?, text, replyTo?, mentions? }`, `{ kind: "conversation", sharedConversationId, text? }` (o texto é um comentário) ou `{ kind: "location", lat, lng, name?, address? }`; anexo em `multipart/form-data` (`id`, `kind`, `text`, `hd`, `waveform`, `replyTo`, `file`). 201 nova, 200 repetição do mesmo `id` (idempotente), 409 se o `id` é de outra pessoa |
| `PATCH /api/v1/internal-chat/messages/{id}` | `{ text, mentions? }` |
| `DELETE /api/v1/internal-chat/messages/{id}` | Apaga para todos (204) |
| `POST /api/v1/internal-chat/read` | Marca tudo como lido e devolve a sala |
| `GET /api/v1/internal-chat/attachments/{id}` | Arquivo do anexo; sessão conferida a cada pedido |
| `GET /api/v1/internal-chat/shared-conversations/{id}` | Contato e situação da conversa de um cartão; 404 para quem não pode vê-la |

As mensagens vêm no mesmo formato "achatado" do chat principal (`id`, `kind`, `text`/`caption`, `url`, `quoted`,
`sentAt`…), com `seq` (ordem e cursor) e sem `direction`: como o mesmo evento vai a todas as sessões, quem desenha
decide se a mensagem é sua comparando `authorId`. `conversationId` é o id da sala.

## Tempo real

| Evento | Quem recebe | Conteúdo |
|---|---|---|
| `internal.message.created` | todas as sessões | a mensagem |
| `internal.message.updated` | todas as sessões | a mensagem editada ou apagada |
| `internal.read` | só as abas da pessoa que leu | `{ unread, mentions, lastReadSeq }` |

## Dados

Migração `backend/migrations/00034_internal_chat.sql`: `internal_rooms`, `internal_messages` (com `seq` único e
crescente), `internal_attachments` e `internal_reads`. Migração `00035_internal_chat_mentions.sql`: `internal_mentions`
e o tipo de mensagem `conversation`. Todas as tabelas com RLS ativado e acesso direto revogado dos papéis públicos; o
acesso passa pela API.


## Conversa da equipe dentro do atendimento

Além do chat do escritório, **cada conversa de cliente tem a sua conversa da equipe**: um painel só dos atendentes para
discutirem aquele caso sem sair da tela.

- **Na tela:** um botão de balões no cabeçalho da conversa (ao lado de Pesquisar) liga e desliga as **mensagens internas**.
  Ligado, elas aparecem no meio do histórico do cliente, por horário, como bolhas "fantasma" (âmbar, borda tracejada, cadeado e
  "Interna · nome"), para não se misturarem com o que foi enviado ao cliente. Desligado, o histórico mostra só o cliente e os
  atendentes. Com o botão ligado surge "Enviar para: Cliente | Equipe (interna)" acima do campo de texto; o padrão é Cliente, e
  o campo da equipe tem cor âmbar. O cliente nunca recebe nada do que for interno.
- **Escrever:** o mesmo campo do chat principal: texto, emojis, fotos, documentos (também arrastando ou colando),
  mensagem de voz e localização, com o rascunho guardado. Clique direito (ou toque longo) numa mensagem abre
  **Responder**, **Copiar**, **Baixar** (arquivos), **Editar** (as suas, até 24 horas) e **Apagar** (as suas; gestor e
  administrador apagam qualquer uma). Não há tiques de entrega/leitura, encaminhar nem "dados da mensagem", que só fazem
  sentido no WhatsApp. Mensagem não enviada mostra "Tentar de novo".
- **Histórico:** abre nas 50 mensagens mais recentes; as anteriores carregam ao rolar para cima.
- **Demonstração:** a versão de demonstração tem uma sala de exemplo só de texto (sem anexos).

## Regras do servidor

- **Quem usa:** toda pessoa autenticada (com a verificação em duas etapas concluída), de qualquer perfil.
- **Uma sala só**, "Escritório". O banco já guarda o tipo da sala (`internal_rooms.kind`), então salas por equipe
  podem vir depois sem mudar as mensagens.
- **Quem escreveu:** cada mensagem traz `authorId`, `authorName`, `authorRole` (`admin`, `manager` ou `agent`) e
  `authorActive`. Os dados são lidos na hora, não gravados na mensagem: se o perfil ou o nome mudar, a conversa toda
  acompanha, e uma pessoa desativada aparece como inativa.
- **Tipos:** texto (até 4000 caracteres), imagem, áudio, documento, localização e cartão de conversa de cliente, com
  resposta citada (`replyTo`).
  Anexos passam pelo mesmo processamento e limite de tamanho do chat principal (bloqueio de executáveis, verificação,
  conversão de áudio) e ficam no mesmo armazenamento privado, sem URL pública. Não há sticker.
- **Editar:** só a autora, só texto, até 24 horas depois do envio. A mensagem ganha `editedAt`.
- **Apagar:** a autora apaga a própria; gestor e administrador apagam a de qualquer pessoa. O conteúdo e o anexo somem
  (fica a marca `deleted`), e quem apaga a mensagem de outra pessoa gera um registro de auditoria
  `internal_chat.message.moderate` com a autora, nunca com o texto. Uma mensagem citada que foi apagada aparece como apagada.
- **Menções:** quem escreve manda `mentions: [{ id, name }]`. O servidor confere cada uma: pessoa ativa, `name` igual ao
  nome atual dela e `@name` presente no texto (senão 422), no máximo 20 por mensagem; quem escreve nunca é mencionada
  e repetidas contam uma vez. Ficam em `internal_mentions` e na mensagem (`mentions`), e alimentam `room.mentions`.
- **Conversa compartilhada:** só compartilha quem já enxerga a conversa (senão 422, sem revelar se ela existe).
  `GET /api/v1/internal-chat/shared-conversations/{id}` devolve contato e situação, ou 404 para quem não pode ver.
- **Não lidas:** cada pessoa tem um marcador (`internal_reads.last_read_seq`). Só contam mensagens de outras pessoas
  que não foram apagadas. Quem entra no escritório, ou abre o chat pela primeira vez, começa sem não lidas: o histórico
  anterior não vira selo.

## API

Rotas autenticadas, com CSRF nas alterações.

| Rota | O que faz |
|---|---|
| `GET /api/v1/internal-chat/room` | Sala e estado de leitura: `{ id, name, unread, mentions, lastReadSeq, lastSeq }` (`mentions` = não lidas que citam a pessoa) |
| `GET /api/v1/internal-chat/messages?limit=&before=` | Até `limit` mensagens (padrão 50, máximo 100) em ordem cronológica; sem `before` as mais recentes, com `before=<seq>` as anteriores. `hasMore` indica mensagens mais antigas |
| `POST /api/v1/internal-chat/messages` | JSON `{ id?, text, replyTo?, mentions? }`, `{ kind: "conversation", sharedConversationId, text? }` (o texto é um comentário) ou `{ kind: "location", lat, lng, name?, address? }`; anexo em `multipart/form-data` (`id`, `kind`, `text`, `hd`, `waveform`, `replyTo`, `file`). 201 nova, 200 repetição do mesmo `id` (idempotente), 409 se o `id` é de outra pessoa |
| `PATCH /api/v1/internal-chat/messages/{id}` | `{ text, mentions? }` |
| `DELETE /api/v1/internal-chat/messages/{id}` | Apaga para todos (204) |
| `POST /api/v1/internal-chat/read` | Marca tudo como lido e devolve a sala |
| `GET /api/v1/internal-chat/attachments/{id}` | Arquivo do anexo; sessão conferida a cada pedido |
| `GET /api/v1/internal-chat/shared-conversations/{id}` | Contato e situação da conversa de um cartão; 404 para quem não pode vê-la |

As mensagens vêm no mesmo formato "achatado" do chat principal (`id`, `kind`, `text`/`caption`, `url`, `quoted`,
`sentAt`…), com `seq` (ordem e cursor) e sem `direction`: como o mesmo evento vai a todas as sessões, quem desenha
decide se a mensagem é sua comparando `authorId`. `conversationId` é o id da sala.

## Tempo real

| Evento | Quem recebe | Conteúdo |
|---|---|---|
| `internal.message.created` | todas as sessões | a mensagem |
| `internal.message.updated` | todas as sessões | a mensagem editada ou apagada |
| `internal.read` | só as abas da pessoa que leu | `{ unread, mentions, lastReadSeq }` |

## Dados

Migração `backend/migrations/00034_internal_chat.sql`: `internal_rooms`, `internal_messages` (com `seq` único e
crescente), `internal_attachments` e `internal_reads`. Migração `00035_internal_chat_mentions.sql`: `internal_mentions`
e o tipo de mensagem `conversation`. Todas as tabelas com RLS ativado e acesso direto revogado dos papéis públicos; o
acesso passa pela API.


## Conversa da equipe dentro do atendimento

Além do chat do escritório, **cada conversa de cliente tem a sua conversa da equipe**: um painel só dos atendentes para
discutirem aquele caso sem sair da tela.

- **Na tela:** dentro da própria conversa há duas abas logo abaixo do cabeçalho: **Cliente** e **Equipe**. A aba Equipe é um
  chat paralelo que ocupa o lugar do chat do cliente (o do cliente continua montado por baixo: rascunho e rolagem ficam
  como estavam). Um aviso âmbar fixa: "Conversa interna da equipe — o cliente não vê nada daqui."
- **Escrever:** o mesmo campo do chat principal: texto, emojis, fotos, documentos (também arrastando ou colando),
  mensagem de voz e localização, com o rascunho guardado. Clique direito (ou toque longo) numa mensagem abre
  **Responder**, **Copiar**, **Baixar** (arquivos), **Editar** (as suas, até 24 horas) e **Apagar** (as suas; gestor e
  administrador apagam qualquer uma). Não há tiques de entrega/leitura, encaminhar nem "dados da mensagem", que só fazem
  sentido no WhatsApp. Mensagem não enviada mostra "Tentar de novo".
- **Histórico:** abre nas 50 mensagens mais recentes; as anteriores carregam ao rolar para cima.
- **Demonstração:** a versão de demonstração tem uma sala de exemplo só de texto (sem anexos).

## Regras do servidor

- **Quem usa:** toda pessoa autenticada (com a verificação em duas etapas concluída), de qualquer perfil.
- **Uma sala só**, "Escritório". O banco já guarda o tipo da sala (`internal_rooms.kind`), então salas por equipe
  podem vir depois sem mudar as mensagens.
- **Quem escreveu:** cada mensagem traz `authorId`, `authorName`, `authorRole` (`admin`, `manager` ou `agent`) e
  `authorActive`. Os dados são lidos na hora, não gravados na mensagem: se o perfil ou o nome mudar, a conversa toda
  acompanha, e uma pessoa desativada aparece como inativa.
- **Tipos:** texto (até 4000 caracteres), imagem, áudio, documento, localização e cartão de conversa de cliente, com
  resposta citada (`replyTo`).
  Anexos passam pelo mesmo processamento e limite de tamanho do chat principal (bloqueio de executáveis, verificação,
  conversão de áudio) e ficam no mesmo armazenamento privado, sem URL pública. Não há sticker.
- **Editar:** só a autora, só texto, até 24 horas depois do envio. A mensagem ganha `editedAt`.
- **Apagar:** a autora apaga a própria; gestor e administrador apagam a de qualquer pessoa. O conteúdo e o anexo somem
  (fica a marca `deleted`), e quem apaga a mensagem de outra pessoa gera um registro de auditoria
  `internal_chat.message.moderate` com a autora, nunca com o texto. Uma mensagem citada que foi apagada aparece como apagada.
- **Menções:** quem escreve manda `mentions: [{ id, name }]`. O servidor confere cada uma: pessoa ativa, `name` igual ao
  nome atual dela e `@name` presente no texto (senão 422), no máximo 20 por mensagem; quem escreve nunca é mencionada
  e repetidas contam uma vez. Ficam em `internal_mentions` e na mensagem (`mentions`), e alimentam `room.mentions`.
- **Conversa compartilhada:** só compartilha quem já enxerga a conversa (senão 422, sem revelar se ela existe).
  `GET /api/v1/internal-chat/shared-conversations/{id}` devolve contato e situação, ou 404 para quem não pode ver.
- **Não lidas:** cada pessoa tem um marcador (`internal_reads.last_read_seq`). Só contam mensagens de outras pessoas
  que não foram apagadas. Quem entra no escritório, ou abre o chat pela primeira vez, começa sem não lidas: o histórico
  anterior não vira selo.

## API

Rotas autenticadas, com CSRF nas alterações.

| Rota | O que faz |
|---|---|
| `GET /api/v1/internal-chat/room` | Sala e estado de leitura: `{ id, name, unread, mentions, lastReadSeq, lastSeq }` (`mentions` = não lidas que citam a pessoa) |
| `GET /api/v1/internal-chat/messages?limit=&before=` | Até `limit` mensagens (padrão 50, máximo 100) em ordem cronológica; sem `before` as mais recentes, com `before=<seq>` as anteriores. `hasMore` indica mensagens mais antigas |
| `POST /api/v1/internal-chat/messages` | JSON `{ id?, text, replyTo?, mentions? }`, `{ kind: "conversation", sharedConversationId, text? }` (o texto é um comentário) ou `{ kind: "location", lat, lng, name?, address? }`; anexo em `multipart/form-data` (`id`, `kind`, `text`, `hd`, `waveform`, `replyTo`, `file`). 201 nova, 200 repetição do mesmo `id` (idempotente), 409 se o `id` é de outra pessoa |
| `PATCH /api/v1/internal-chat/messages/{id}` | `{ text, mentions? }` |
| `DELETE /api/v1/internal-chat/messages/{id}` | Apaga para todos (204) |
| `POST /api/v1/internal-chat/read` | Marca tudo como lido e devolve a sala |
| `GET /api/v1/internal-chat/attachments/{id}` | Arquivo do anexo; sessão conferida a cada pedido |
| `GET /api/v1/internal-chat/shared-conversations/{id}` | Contato e situação da conversa de um cartão; 404 para quem não pode vê-la |

As mensagens vêm no mesmo formato "achatado" do chat principal (`id`, `kind`, `text`/`caption`, `url`, `quoted`,
`sentAt`…), com `seq` (ordem e cursor) e sem `direction`: como o mesmo evento vai a todas as sessões, quem desenha
decide se a mensagem é sua comparando `authorId`. `conversationId` é o id da sala.

## Tempo real

| Evento | Quem recebe | Conteúdo |
|---|---|---|
| `internal.message.created` | todas as sessões | a mensagem |
| `internal.message.updated` | todas as sessões | a mensagem editada ou apagada |
| `internal.read` | só as abas da pessoa que leu | `{ unread, mentions, lastReadSeq }` |

## Dados

Migração `backend/migrations/00034_internal_chat.sql`: `internal_rooms`, `internal_messages` (com `seq` único e
crescente), `internal_attachments` e `internal_reads`. Migração `00035_internal_chat_mentions.sql`: `internal_mentions`
e o tipo de mensagem `conversation`. Todas as tabelas com RLS ativado e acesso direto revogado dos papéis públicos; o
acesso passa pela API.


## Conversa da equipe dentro do atendimento

Além do chat do escritório, **cada conversa de cliente tem a sua conversa da equipe**: um painel só dos atendentes para
discutirem aquele caso sem sair da tela.

- **Na tela:** botão **Conversa da equipe** (balões) no cabeçalho da conversa, ao lado de Pesquisar. Abre um painel ao lado do
  chat, no lugar dos dados do contato (um de cada vez; em telas pequenas ocupa a tela). O painel avisa: "Só a equipe vê. O
  cliente não recebe nada daqui."
- **Escrever:** texto de até 4000 caracteres, **@menção** (a lista só traz quem enxerga a conversa), **Responder**, **Editar**
  (as suas, até 24 horas) e **Apagar** (as suas; gestor e administrador apagam qualquer uma, com registro de auditoria sem o texto).
  Enter envia; Shift+Enter quebra linha. Anexos, voz e figurinhas não existem aqui (ainda).
- **Avisos:** a lista de conversas mostra um selo de balões com o número de mensagens novas da equipe naquela conversa (com
  "@" quando alguém citou você). O ícone ao lado da caixa de texto tem o mesmo selo (enquanto há não lidas e o modo equipe está desligado). O som segue o ajuste do chat interno
  (Configurações → Sons e notificações): por padrão, só quando você é mencionado.
- **Histórico:** fica junto da conversa; quem abrir o atendimento depois vê o que a equipe combinou.

### Regras do servidor
- **Quem vê:** só quem já enxerga a conversa (a mesma regra da lista: responsável, participantes, equipe do segmento, gestor e
  administrador). Quem não enxerga recebe 404, sem revelar que a conversa existe. Se a conversa mudar de mãos, o acesso acompanha.
- **Separação total do cliente:** tabelas próprias (`conversation_team_messages`, `_mentions`, `_reads`). Nada daqui entra na
  conversa do cliente, no WhatsApp, no MCP nem nas sugestões da IA. O texto é cifrado em repouso (AES-256-GCM, como as demais
  mensagens; AAD `conversation_team_messages.body`).
- **Menções:** a pessoa citada precisa estar ativa, enxergar a conversa, ter o nome atual e aparecer como `@Nome` no texto (senão 422).
- **Tempo real:** os eventos `team.message.created`, `team.message.updated` (edição e exclusão) e `team.read` (só as abas da própria
  pessoa) chegam apenas a quem enxerga a conversa naquele momento.

### Rotas
`GET /conversations/{id}/team/messages?before=&limit=` → `{messages, hasMore, summary}` · `POST /conversations/{id}/team/messages {id?, text, replyTo?, mentions}` ·
`GET /conversations/{id}/team/people` · `POST /conversations/{id}/team/read` · `GET /team-thread/unread` → `{unread:[{conversationId, unread, mentions}]}` ·
`PATCH /team-thread/messages/{id} {text, mentions}` · `DELETE /team-thread/messages/{id}`.
