package aiaccess

import "sort"

// Perfil do agente (blueprint v2, Fase 2): um nome e uma frase derivados dos escopos do token e da raia, sem tabela nova e sem
// reemitir token. É só descrição; quem decide continua sendo o servidor (escopos, raia, paredes).
type Profile struct {
	Key     string `json:"key"`
	Label   string `json:"label"`
	Summary string `json:"summary"`
	// Tools é a lista para `allowed_tools` do cliente (Grok e outros): só o que este perfil usa, para não gastar contexto com o resto.
	Tools []string `json:"tools"`
}

const privacyTail = " Nunca vê CPF nem outros dados de pessoa física."

// ProfileOf deduz o perfil.
func ProfileOf(scopes []string, lane string) Profile {
	p := profileOf(scopes, lane)
	p.Tools = ToolsFor(scopes)
	return p
}

// ToolsFor lista, em ordem alfabética, as ferramentas que os escopos permitem usar.
func ToolsFor(scopes []string) []string {
	has := func(s string) bool { return contains(scopes, s) }
	var out []string
	for name, c := range toolCapabilities {
		ok := false
		switch c {
		case capRead:
			ok = true
		case capWrite:
			ok = has(ScopeWrite)
		case capAttend:
			ok = has(ScopeAttend)
		case capAutomate:
			ok = has(ScopeAutomate)
		case capAutomateOrAttend:
			ok = has(ScopeAutomate) || has(ScopeAttend)
		}
		if ok {
			out = append(out, name)
		}
	}
	sort.Strings(out)
	return out
}

func profileOf(scopes []string, lane string) Profile {
	has := func(s string) bool { return contains(scopes, s) }
	switch {
	case has(ScopeAttend) && has(ScopeAutomate):
		return Profile{Key: "completo", Label: "Completo", Summary: "Atende clientes e cobra com autonomia, dentro das paredes do servidor." + privacyTail}
	case has(ScopeAttend):
		s := "Responde e inicia conversas como atendente."
		if lane != "" {
			s = "Atende dentro da raia “" + lane + "”: responde e, se a raia permitir, inicia conversas."
		}
		return Profile{Key: "atendente", Label: "Atendente", Summary: s + privacyTail}
	case has(ScopeAutomate):
		return Profile{Key: "financeiro", Label: "Financeiro", Summary: "Avisa e cobra clientes sob a autonomia de cada assunto." + privacyTail}
	case has(ScopeWrite) || has(ScopeSend):
		return Profile{Key: "operador", Label: "Operador", Summary: "Lê e organiza o atendimento (etiquetas, observações, fila, agenda)." + privacyTail}
	}
	return Profile{Key: "leitor", Label: "Leitor", Summary: "Só consulta conversas e contatos." + privacyTail}
}
