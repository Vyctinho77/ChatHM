# Maturidade do ChatHM

Avaliação honesta do que está pronto, do que está em uso e do que ainda é frágil. Feita em **08/12/2026**, sobre o commit `53e954f`
(em produção, banco na migração 50). Baseada no código, nos testes e no que foi conferido na publicação de 07/12. Onde não houve medição, está dito.

## Resumo

| | |
|---|---|
| **Fase do produto** | Em produção em **um escritório**; pronto para um piloto controlado em outros, **uma instância por cliente**. Não é multi-escritório (SaaS). |
| **Tamanho** | ~41 mil linhas de Go (13,6 mil de testes), ~21 mil de TypeScript no front, 50 migrações, 22 pacotes no backend, 169 commits entre 07/11 e 07/12/2026. |
| **Testes** | ~322 testes Go (integração HTTP contra PostgreSQL real, com `-race` no CI) e 425 casos de front em 64 arquivos. Sem teste E2E em navegador. |
| **Maior risco** | Operacional, não de código: sem backup automático com restauração testada, sem métricas/alertas, e o WhatsApp é por integração **não oficial**. |
| **Maior novidade (menos madura)** | Agentes de IA v2, publicada em 07/12/2026: bem testada no servidor, mas **sem uso real medido depois da mudança** e provada só com o Grok. |

## Escala usada

- **Madura:** em produção, coberta por teste de integração, sem pendência conhecida que impeça o uso diário.
- **Em uso:** em produção e funcionando, com lacuna conhecida (teste, medição ou acabamento).
- **Nova:** publicada há pouco ou sem uso real suficiente para ter confiança.
- **Falta:** não existe.

## Por área

| Área | Nível | O que sustenta | O que falta ou preocupa |
|---|---|---|---|
| **Acesso e segurança** (login, sessões, MFA, CSRF, brute force, perfis admin/gestor/atendente) | Madura | Argon2id, cookie HttpOnly/Secure/SameSite, sessão renovável com teto de 90 dias, MFA TOTP obrigatório para admin em produção, autorização sempre no Go, recurso alheio responde 404. Testes de integração dedicados. | Sem códigos de recuperação de MFA (recuperação só pela CLI, com acesso ao servidor). Bloqueio por e-mail permite travar uma conta conhecida por 15 min. |
| **WhatsApp** (QR, sessão, eventos, envio) | Em uso | Interface `Provider` isola o resto do sistema; sessão cifrada com AES-256-GCM; dedupe por ID externo; adaptador falso para testes. | A integração por QR (whatsmeow) **não é oficial**: o número pode ser restringido. Não há teste automatizado contra o WhatsApp real. Só uma instância pode usar a mesma sessão. |
| **Conversas, filas e classificação** | Madura | Classificador determinístico, atribuição atômica (transação no PostgreSQL), tempo real por WebSocket, visibilidade por equipe. | Palavras-chave exigem curadoria humana; não há medição de acerto da classificação. |
| **Mídia** (áudio, imagem, documento, localização, figurinhas, reações, prévia de PDF, transcrição local) | Em uso | Validação de tipo real e tamanho, anexos cifrados em repouso, URLs de curta duração, whisper local. | Antivírus (ClamAV) é opcional e desligado por padrão. Aba de figurinhas próprias e tons de pele ainda não existem. |
| **Equipe e rotina** (presença, chat interno, agenda, adiar, lembretes, participantes, troca de perfil) | Em uso | Cada recurso tem documento próprio e testes. | Sem medição de uso real por recurso. |
| **Corretor de acentos** | Em uso | Quatro camadas, dicionário VERO em filtro de Bloom, medição no servidor. | Falta usar a medição com a equipe para podar regras; sem validação em teclado de celular (IME). |
| **Agentes de IA** (MCP, tokens, perfis, máscara de dados) | Nova | Egress único com teste que garante que toda saída passa pela máscara; S0 (segredos) e P1 (CPF, RG, CNH, nascimento…) sempre ocultos; perfis derivados dos escopos; teste de ponta a ponta do caminho do Grok. | Provado só com o **Grok**. Sem OAuth, ChatGPT e claude.ai (que exigem login) **não conectam**. Sem uso real medido após a v2 (3 tokens ativos na publicação de 07/12). |
| **Raias e atendente autônomo** | Nova | Paredes aplicadas pelo servidor a cada envio (limites, janela, links, passagem para humano, silêncio, presença). | Poucas semanas de uso. Nenhuma medição de qualidade das respostas (👍/👎 não existe). Dado secreto no texto (ex.: chave PIX em cobrança) só é barrado dentro de raia, não em token sem raia. |
| **Envios automáticos e cobranças** | Em uso | Fila persistente, ritmo, janela, opt-out (`PARAR`), recusa de pressão e valor digitado, link de pagamento conferido no gateway na hora do envio. | O uso real de cobrança por gateway ainda é pequeno; a recusa de cobrança abusiva funciona por palavras, não por entendimento do texto. |
| **Instalação e entrega da instância** | Em uso | Código de uso único, apagamento total com confirmação por MFA. | Sem painel central para várias instâncias (cada uma é gerida à mão). |
| **Operação** (deploy, backup, observabilidade) | **Falta / parcial** | Deploy por script com rollback automático e verificação (`DEPLOY_OK`, `readyz`, hash do asset); `readyz`/`healthz`; logs estruturados sem conteúdo sensível. | **Sem backup automático nem restauração testada**; sem métricas, alertas ou rastreamento de erro; sem política de retenção/exclusão (LGPD); uma VPS de 1 núcleo, sem alta disponibilidade (a troca de versão tem alguns segundos de indisponibilidade). |
| **Qualidade** | Parcial | CI com `gofmt`, `go vet`, ciclo completo de migrações (sobe/desce/sobe), testes com `-race`, ESLint, `tsc`, Vitest e `vite build`. | Sem E2E em navegador. O `tsc` não pegou um import inexistente em 07/12; só o `vite build` da imagem pegou (o build falhou antes de tocar a produção). |

## O que mudou na última entrega (resumo)

A v2 dos agentes de IA (fases 0 a 6 do [blueprint v2](mcp-blueprint-v2.md)) **removeu** aprovação humana de envios, modo sombra, sugestões da IA,
biblioteca de PDFs, OAuth e webhook, e **acrescentou** perfis, política de presença, silenciar a IA por conversa, máscara única de saída e o guia de conexão do Grok.
Na produção, a migração 50 não encontrou envios pendentes de aprovação nem assuntos que exigissem aprovação; a 49 revogou os tokens OAuth.

## Riscos, em ordem

1. **Perda de dados.** Sem backup automático testado, uma falha do banco ou do volume de anexos é recuperável só se houver cópia manual recente.
   Os anexos ficam num volume Docker da própria VPS (`attachments`, `STORAGE_DRIVER=fs`), sem cópia automática; o banco está no Supabase e a política de cópia dele depende do plano contratado (não conferida aqui).
2. **Número de WhatsApp restringido** (integração não oficial). Mitigação: número secundário nos testes, interface `Provider` para migrar à API oficial.
3. **IA falando com cliente.** As paredes são do servidor, mas não há medição de qualidade; a primeira defesa é a equipe silenciar a IA numa conversa
   (sempre vence) e a pausa geral em Automação.
4. **Pessoa-chave e segredo.** `ENCRYPTION_KEY` perdida inutiliza a sessão do WhatsApp e os autenticadores; deve ficar fora do servidor.
5. **Lacuna de teste de interface.** Sem E2E, regressões de tela dependem de teste de componente e da conferência manual.

## Próximos passos para subir de nível

1. ~~Backup agendado do banco e dos anexos, com **um teste de restauração** registrado.~~ **Feito** (banco com restauração ensaiada; anexos copiados, teste de restauração dos anexos pendente; veja [`backup.md`](backup.md)).
2. ~~Métricas básicas e alerta de `readyz`, de fila parada e de erro de envio.~~ **Feito** (`/metrics`, `/alertz`; falta ligar o monitor gratuito, veja [`observabilidade.md`](observabilidade.md)).
3. E2E mínimo (login → mensagem → classificação → resposta → encerramento) rodando no CI, como pede a fase 5 do [blueprint](blueprint.md).
4. Política de retenção e procedimento de incidente (LGPD).
5. Duas a quatro semanas de uso dos agentes de IA, lendo a telemetria da aba Atividade, antes de abrir outro provedor.
