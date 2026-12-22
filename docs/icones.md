# Ícones do ChatHM

Conjunto próprio de 104 ícones, que substituiu a biblioteca `lucide-react`.

- **Figma:** [ChatHM – Ícones](https://www.figma.com/design/P58dt0voGxxmqT5I7wDpTd), um componente por ícone (`icone/Search`), com a folha clara e a escura.
- **Código:** `apps/web/src/components/icons.data.ts` (os desenhos) e `icons.tsx` (os componentes). É o que o app usa.
- **Uso:** `import { Search } from "@/components/icons"` e `<Search className="size-5" />`. Os nomes são os mesmos do Lucide, para a troca não mexer nas telas.

O Figma e o código não se atualizam sozinhos: quem mudar um lado precisa levar a mudança ao outro.

## Padrão do desenho

- Grade de 24 × 24, traço de 1,75, pontas e junções redondas. Conferir também a 16, 18 e 20 px.
- **Corpo suave:** a forma principal leva um preenchimento de 16% na cor do próprio ícone. Setas, vistos e outros sinais simples ficam só no traço.
- **Balão da marca:** todo ícone de conversa usa a silhueta do logo (quadrado de cantos redondos com o bico no meio). O bico fica embaixo, porque em cima, no tamanho pequeno, parecia uma prancheta.
- **Cheios:** só reproduzir, pausar e parar.
- Uma cor só, a do texto (`currentColor`). Claro/escuro, ativo/inativo e erro vêm do tema; não há um arquivo por cor.

## Criar um ícone novo

1. Desenhe no Figma, na grade de 24, com as camadas `tone` (corpo), `line` (traço) e `dot` (pontos).
2. Copie os caminhos para `icons.data.ts`, em ordem alfabética.
3. Exporte o componente em `icons.tsx`.

## Identidade e marcas existentes

| Recurso | Ação |
|---|---|
| Logotipo ChatHM | Já fornecido pelo usuário e integrado; manter os arquivos claro e escuro. |
| Símbolo do WhatsApp | Já integrado como símbolo de marca; manter sua forma, sem redesenhar como ícone genérico. O app aplica verde quando conectado e vermelho quando desconectado. |
| Favicon/ícone do ChatHM | Já extraído do logotipo; manter. |

## Estados especiais

- **WhatsApp:** uma forma, estados verde/conectado e vermelho/desconectado definidos pelo app.
- **Mensagens:** preservar um visto (enviada), dois vistos (entregue), dois vistos com o destaque de leitura (lida), relógio (pendente) e círculo de erro (falha).
- **Carregamento:** o SVG deve permitir animação de rotação pelo app.
- **Reprodução e visibilidade:** entregar arquivos separados para reproduzir/pausar e mostrar/ocultar, pois a forma muda.
- **Acessibilidade:** os nomes acessíveis vêm dos botões e controles; não colocar textos ou avisos dentro do desenho.
