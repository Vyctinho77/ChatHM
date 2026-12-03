# Troca rápida de perfil (computador compartilhado)

Ao clicar no usuário, no rodapé do menu lateral, o card mostra no topo uma fileira de perfis (como Netflix ou YouTube): quem está
logado (destacado), os colegas que já entraram **neste navegador** e o botão **Adicionar**.

- **Trocar pede o código.** Clicar no perfil de um colega abre um campo para o código de 6 dígitos do autenticador **dele**; ao digitar
  o sexto dígito a troca acontece, sem sair e sem digitar o e-mail. Nenhuma conta abre sem o celular do dono. O código de recuperação
  continua só na tela de entrada normal.
- **Adicionar** pede e-mail e código de quem vai entrar; depois ele fica na fileira.
- **O que o navegador guarda** (`localStorage`, chave `chathm:profiles`): nome, e-mail e papel, no máximo 6 pessoas (o mais antigo sai).
  Nunca senha, código nem sessão. O **x** que aparece ao passar o mouse remove a pessoa deste computador.
- **Servidor:** `POST /auth/login` por cima de uma sessão aberta no mesmo navegador **encerra a sessão anterior** (registra `auth.logout`
  dela) e responde `Clear-Site-Data: "cache"`, como o logout: fotos e áudios em cache não ficam para o próximo.
- **Tela:** depois de trocar, a página recarrega para que conversas, tempo real e estado em memória sejam só da nova pessoa. Os rascunhos de
  mensagem também são apagados na troca e no logout. Na demonstração (`VITE_DEMO=1`) não recarrega, porque o estado vive na memória da página.

Código: `apps/web/src/features/shell/ProfileSwitcher.tsx`, `apps/web/src/features/auth/profiles.ts`.
Servidor: `handleLogin` e `revokeReplaced` em `backend/internal/auth`. Teste: `TestLoginOverOpenSessionRevokesIt`.
