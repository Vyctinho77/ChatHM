# Troca rápida de perfil (computador compartilhado)

Ao clicar no usuário, no rodapé do menu lateral, o card mostra no topo uma fileira de perfis (como Netflix ou YouTube): quem está
logado (destacado), os colegas que já entraram **neste navegador** e o botão **Adicionar**.

- **Trocar é um clique, sem código.** Quem já entrou neste navegador volta direto: o servidor guarda a sessão de cada pessoa em um
  segundo cookie `httpOnly` (`<cookie da sessão>_parked`, até 5 pessoas; o JavaScript nunca vê o segredo) e `POST /auth/switch` troca o cookie
  da sessão. A página recarrega limpa. Se a sessão guardada venceu (validade, inatividade ou revogada), o app abre o campo do
  código do autenticador **da pessoa** (`401 no_profile`).
- **Entrar pela primeira vez** (botão **Adicionar**): e-mail + código de quem vai entrar. A sessão que estava aberta **não é encerrada**:
  fica guardada para voltar com um clique. Entrar de novo como alguém que já estava guardado encerra a sessão guardada dele.
- **Sair** (menu) encerra só a sessão atual; as guardadas continuam. **Remover** (o x ao passar o mouse no perfil) encerra a sessão guardada
  daquela pessoa e a tira do navegador (`POST /auth/profiles/forget`).
- **Atenção:** quem usa o navegador pode abrir qualquer perfil guardado nele, como na Netflix. Em computador compartilhado, cada pessoa
  deve usar **Remover** no próprio perfil (ou **Sair** + remover) ao terminar o turno. As sessões guardadas seguem as regras normais
  (validade, inatividade, usuário ativo).
- **O que o navegador guarda** (`localStorage`, `chathm:profiles`): nome, e-mail e papel, no máximo 6 pessoas. Nunca senha, código nem token.
- **Cache e rascunhos:** a troca responde `Clear-Site-Data: "cache"` (fotos e áudios em cache não passam para o próximo) e apaga os
  rascunhos de mensagem. Na demonstração (`VITE_DEMO=1`) não recarrega, porque o estado vive na memória da página.

Código: `apps/web/src/features/shell/ProfileSwitcher.tsx`, `apps/web/src/features/auth/profiles.ts`.
Servidor: `backend/internal/auth/profiles.go` (`handleSwitch`, `handleForgetProfile`, `handleParkedList`) e `handleLogin`. Teste: `TestProfileSwitchWithoutCode`.
