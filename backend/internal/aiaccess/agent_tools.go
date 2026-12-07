package aiaccess

import (
	"context"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/vyctinho77/chathm/backend/internal/automation"
	"github.com/vyctinho77/chathm/backend/internal/conversations"
)

// registerAgent: ferramentas que o agente usa sobre si mesmo e sobre o seu fluxo de trabalho (não alteram dados do cliente).
func (m *MCP) registerAgent(s *mcp.Server, p Principal, v conversations.Viewer) {
	m.registerReplies(s, p, v)
	m.registerDelivery(s, p, v)
	type none struct{}
	addTool(m, s, p, "my_access", "Mostra quem você é neste servidor e o que este token pode fazer: perfil, escopos, cada capacidade (disponível ou não, o motivo e como liberar), privacidade e limites. Chame no começo: a lista de ferramentas é a mesma para todos os tokens, e o que o token não pode usar é recusado.",
		func(ctx context.Context, _ none) (any, error) {
			access, err := m.accessFor(ctx, p)
			if err != nil {
				return nil, err
			}
			st, err := m.svc.Settings(ctx)
			if err != nil {
				return nil, err
			}
			webhookOn := false
			if wc, werr := m.svc.Webhook(ctx); werr == nil {
				webhookOn = wc.Enabled && wc.URL != ""
			}
			role := "agent"
			switch {
			case p.Admin:
				role = "admin"
			case p.Manager:
				role = "manager"
			}
			kind := "personal"
			if p.OAuth {
				kind = "oauth"
			}
			out := map[string]any{
				"serverVersion":    serverVersion,
				"toolListIsStable": true,
				"user":             map[string]any{"id": p.UserID, "name": p.Name, "role": role, "note": "Você age como esta pessoa: só vê o que ela vê."},
				"agent":            map[string]any{"profile": ProfileOf(p.Scopes, p.Lane, p.OAuth), "name": p.Agent, "tokenKind": kind, "provider": p.Provider, "app": p.App, "client": p.ClientName, "scopes": p.Scopes},
				"capabilities":     access,
				"presence":         map[string]any{"policy": p.Presence, "rule": presenceRule(p.Presence, p.Lane), "mute": "Se a equipe silenciar a IA numa conversa (ia_silenciada), nenhum agente escreve nela."},
				"privacy": map[string]any{
					"alwaysHidden":           "segredos (senhas, códigos, tokens, chaves, cartão, conta bancária, PIX, boleto) e dado pessoal sensível de pessoa física (CPF, RG, CNH, PIS, título, passaporte, data de nascimento)",
					"companyAndContact":      "CNPJ, dados da empresa, nome, telefone e e-mail aparecem normalmente",
					"personalDataInMessages": "texto seu com CPF, RG, CNH ou data de nascimento é recusado no envio (dado_pessoal)",
					"strictNames":            st.StrictPrivacy, "oauthClient": p.OAuth,
				},
				"limits": map[string]any{"readsPerMinute": m.svc.rateLimit(), "writesPerMinute": 20},
				"notifications": map[string]any{
					"webhookEnabled": webhookOn,
					"howItWorks":     "O ChatHM não empurra mensagens por este canal. Para ser avisado quando o cliente responde, o administrador liga o aviso por webhook em MCP → Avisos automáticos; o aviso diz quem respondeu e em qual conversa, e você lê o resto com list_pending_replies.",
				},
				"messageAuthors": map[string]any{
					"customer": "o cliente",
					"staff":    "uma pessoa do escritório; isTokenOwner = é a pessoa dona deste token (um teste dela, por exemplo)",
					"ai":       "uma IA (atendimento por IA ou envio automático); isYou = foi este mesmo agente",
				},
			}
			if p.Lane != "" && m.auto != nil {
				if l, lerr := m.auto.Lane(ctx, p.Lane); lerr == nil {
					out["lane"] = laneView(l)
				}
			}
			return out, nil
		})
}

// laneView: a raia do token, em palavras que a IA entende (as regras que o servidor aplica a cada envio).
func laneView(l automation.Lane) map[string]any {
	domains := "qualquer um"
	if len(l.AllowedDomains) > 0 {
		domains = strings.Join(l.AllowedDomains, ", ")
	}
	return map[string]any{
		"key": l.Key, "label": l.Label, "enabled": l.Enabled, "mode": l.Mode,
		"modeNote":    "shadow = o que você enviar vira rascunho e nada vai ao cliente; live = envia de verdade",
		"canInitiate": l.CanInitiate, "onlyInQueue": l.SegmentID != "",
		"limits":      map[string]any{"maxTurnsPerConversation": l.MaxTurns, "maxConsecutiveWithoutReply": l.MaxConsecutive, "perContactPerDay": l.ContactDaily, "humanQuietMinutes": l.HumanQuietMinutes},
		"ignoreHuman": l.IgnoreHuman,
		"staleHours":  l.StaleHours, "requireSources": l.RequireSources,
		"rules": []string{
			"Você é uma atendente mínima: responda com naturalidade, sem se apresentar como IA (o seu nome já aparece acima da mensagem).",
			"Responda só a conversas da raia (conversation_id). Para achar conversas paradas sem atendimento, use list_unattended; para ser avisada de respostas, wait_for_replies.",
			humanRule(l.IgnoreHuman),
			"Foto ou documento do cliente, pedido de atendente ou reclamação: use request_human.",
			"Dúvida que depende de informação de fora (regra do governo, lei, prazo, valor oficial): pesquise em fontes oficiais atuais, responda com o que encontrou e informe as páginas em sources" + map[bool]string{true: " (obrigatório nesta raia: sem sources a resposta é recusada, código fontes)", false: ""}[l.RequireSources] + ". Se não achar com segurança, diga que vai confirmar e use request_human.",
			"Nunca peça nem cite senhas, códigos de verificação, cartão ou chave PIX.",
			"Links só destes domínios: " + domains + ".",
		},
		"howToHandOff": "request_human(conversation_id, reason, summary)",
	}
}

// humanRule: a orientação sobre conversa com atendente, conforme a raia (ignoreHuman liberado pelo administrador).
func humanRule(ignoreHuman bool) string {
	if ignoreHuman {
		return "O administrador liberou esta raia para escrever mesmo com atendente na conversa: pode enviar quando a tarefa pedir. Só não escreva se a conversa foi passada para uma pessoa por você (passada_para_humano), está adiada ou encerrada."
	}
	return "Se um atendente está na conversa ou ela foi passada para uma pessoa, não escreva (humano_ativo, passada_para_humano)."
}

func presenceRule(policy, lane string) string {
	if lane != "" {
		return "Com raia, a presença humana segue a opção da raia (ignoreHuman)."
	}
	if policy == "respect" {
		return "Respeitar: com atendente na conversa (responsável ou resposta de uma pessoa na última hora) você não escreve (humano_ativo)."
	}
	return "Coexistir: você pode escrever mesmo com atendente na conversa."
}
