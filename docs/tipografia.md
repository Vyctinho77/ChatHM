# Tipografia

O ChatHM usa a mesma família do WhatsApp Web: **Roboto Variable** (pacote `@fontsource-variable/roboto`, licença SIL OFL 1.1), com 14,2 px no texto principal.

Origem: o painel "Font info" do DevTools no WhatsApp Web mostrou `"Roboto Variable", Roboto, "Helvetica Neue", Helvetica, sans-serif`, com 14,2 px (mensagens), 12 px, 13,33 px (padrão de campos), 14 px e 11 px.
Antes o app usava Inter 13,5 px com espaçamento negativo (`-0,003em`), `cv11` e a suavização forçada (`antialiased`). Num teste lado a lado na tela do dono (Windows, zoom 100%), a Roboto 14,2 px com linha de 19 px
ficou mais nítida que a Inter (com ou sem tamanho inteiro) e que a fonte do sistema.

## O que vale hoje (src/index.css)
- `--font-sans`: Roboto Variable, Roboto, Helvetica Neue, Helvetica, depois a fonte do sistema (só se a Roboto não carregar).
- `body`: 14,2 px, linha 1,34 (≈19 px). Textos de mensagem e campo de escrever: 0,8875 e 1,1875 × `--chat-rem`.
- Sem espaçamento entre letras, sem `font-feature-settings` e sem forçar a suavização: a nitidez fica por conta da fonte e do sistema.
- Os outros tamanhos (13, 12,5, 12, 11,5, 11 px...) continuam como estavam, escritos em `rem` (px ÷ 16).
- **Telas grandes** (janela de 1680 px ou mais, ex.: 1920 x 1080 a 100%): o `html` passa a 17,5 px, e letras, ícones, espaços e painéis crescem
  juntos cerca de 9% (ícone: 16 → 17,5 px; nome na lista: 14,2 → 15,5 px). Notebooks e celulares ficam em 100%. Para ajustar a escala, mude só essa
  porcentagem em `src/index.css`. Por isso, não use `px` em texto, ícone ou largura de painel: não acompanharia a escala.
- **Textos da conversa** (mensagens, áudio, contato e campo de escrever) usam `--chat-rem`, que nas telas grandes cresce só cerca de 2,5%
  (mensagem: 14,2 → 14,5 px). Use `text-[length:calc(0.8125*var(--chat-rem))]` em vez de `text-[0.8125rem]` nesses componentes.
- Só o pedaço "latin" da fonte (43 KB) é baixado para textos em português; os outros (cirílico, grego etc.) só se aparecerem caracteres deles.
- Os emojis usam a fonte própria (docs/emojis.md), não a Roboto.

## Se quiser ajustar
Mudar o tamanho principal: `body` e as classes `text-[0.8875rem]` (um `sed` troca todas). Voltar à Inter: `pnpm add @fontsource-variable/inter` e trocar o `@import` e o `--font-sans`.
