package aiaccess

// Perfil do agente (blueprint v2, Fase 2): um nome e uma frase derivados dos escopos do token e da raia, sem tabela nova e sem
// reemitir token. É só descrição; quem decide continua sendo o servidor (escopos, raia, paredes).
type Profile struct {
	Key     string `json:"key"`
	Label   string `json:"label"`
	Summary string `json:"summary"`
}

const privacyTail = " Nunca vê CPF nem outros dados de pessoa física."

// ProfileOf deduz o perfil. OAuth (ChatGPT, claude.ai) é sempre leitura protegida.
func ProfileOf(scopes []string, lane string, oauth bool) Profile {
	has := func(s string) bool { return contains(scopes, s) }
	switch {
	case oauth:
		return Profile{"leitor", "Leitor", "Só consulta conversas, com telefones e e-mails protegidos." + privacyTail}
	case has(ScopeAttend) && has(ScopeAutomate):
		return Profile{"completo", "Completo", "Atende clientes e cobra com autonomia, dentro das paredes do servidor." + privacyTail}
	case has(ScopeAttend):
		s := "Responde e inicia conversas como atendente."
		if lane != "" {
			s = "Atende dentro da raia “" + lane + "”: responde e, se a raia permitir, inicia conversas."
		}
		return Profile{"atendente", "Atendente", s + privacyTail}
	case has(ScopeAutomate):
		return Profile{"financeiro", "Financeiro", "Avisa e cobra clientes sob a autonomia de cada assunto." + privacyTail}
	case has(ScopeWrite) || has(ScopeSend):
		return Profile{"operador", "Operador", "Lê e organiza o atendimento (etiquetas, observações, fila, agenda)." + privacyTail}
	}
	return Profile{"leitor", "Leitor", "Só consulta conversas e contatos." + privacyTail}
}
