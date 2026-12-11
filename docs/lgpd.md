# LGPD: retenção de dados e procedimento de incidente

Rascunho operacional (11/12/2026). Não é parecer jurídico; revise com quem cuida da conformidade do escritório.

## 1. O que guardamos e por quê

| Dado | Onde | Para quê | Proteção |
|---|---|---|---|
| Texto das mensagens | `messages.body`, `internal_messages.body` | Atendimento e histórico | AES-256-GCM (chave fora do banco) |
| Anexos (áudio, imagem, documento) | disco/S3 | Atendimento | Cifrados em repouso, URL de curta duração |
| Contatos (nome, telefone, empresa, CPF/CNPJ) | `contacts` | Identificar o cliente | Banco privado, acesso só pela API (ainda sem cifra de campo: Etapa 2b) |
| Equipe (nome, e-mail, MFA, sessões) | `users`, `sessions` | Acesso | MFA cifrado; sessão com cookie httpOnly |
| Auditoria | `audit_logs` | Prestar contas | Cadeia de hash; sem conteúdo de mensagens |

## 2. Retenção (proposta — decisão do escritório)

Nada é apagado automaticamente hoje. Recomendação, para o dono aprovar antes de implementar:

- **Conversas encerradas**: manter texto e anexos por **24 meses** após o último contato; depois anonimizar o contato e apagar mídia.
- **Auditoria**: **5 anos** (prova em caso de incidente).
- **Sessões expiradas**: já são descartadas; manter assim.
- **Contato que pede exclusão**: apagar contato, conversas e anexos dele em até 15 dias (art. 18 da LGPD), registrando a operação na auditoria.
- **Backups**: ao apagar um dado, ele some dos backups conforme o ciclo deles (30 dias); informar isso ao titular.

Implementar a rotina só depois do "de acordo" do dono: apagar é irreversível. Quando aprovado, fica como tarefa própria, com teste e execução primeiro em modo "só contar o que seria apagado".

## 3. Pedido do titular (acesso, correção, exclusão)

1. Confirmar quem pede (o telefone do WhatsApp que ele usa com o escritório).
2. Localizar pelo telefone em Contatos; exportar a conversa (já existe exportação) para o acesso.
3. Corrigir ou excluir; registrar quem fez e quando.
4. Responder em até 15 dias.

## 4. Incidente de segurança (uma página)

**Gatilhos**: login que ninguém reconhece (Configurações → Meus aparelhos), alerta em `/alertz`, `GET /admin/audit/verify` com `ok:false`, vazamento de chave, celular de atendente perdido, anexo malicioso aberto.

**Primeiras 2 horas — conter**
1. Quem notou avisa o administrador e anota hora e o que viu. Não apague nada.
2. Encerrar sessões suspeitas (Meus aparelhos → Encerrar) e, se houver dúvida, redefinir o MFA do usuário em Equipe.
3. Chave ou token exposto: **girar** (token do escritório, tokens MCP, chave do backup; `ENCRYPTION_KEYS` troca por adição de chave nova, veja `docs/seguranca.md` seção 6).
4. WhatsApp comprometido: desconectar o aparelho no celular (Aparelhos conectados) e reconectar.

**Em até 24 horas — entender**
5. Conferir `audit_logs` (quem abriu qual anexo: `attachment.download`) e `GET /admin/audit/verify`.
6. Definir quais dados e quantos titulares foram atingidos (contatos, mensagens, anexos).

**Em até 72 horas — comunicar**
7. Se houver risco relevante aos titulares, comunicar a **ANPD** e os titulares (art. 48 da LGPD; prazo razoável, a ANPD orienta 3 dias úteis).
8. Registrar: o que houve, impacto, medidas, e o que muda para não repetir.

**Depois**: restaurar de backup só se houver corrupção (lembre: após a Etapa 2 o histórico cifrado exige a mesma `ENCRYPTION_KEY`), e revisar este documento.
