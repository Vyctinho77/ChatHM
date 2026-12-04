package aiaccess

import (
	"context"
	"encoding/json"
)

// egress é o ÚNICO ponto por onde dado do ChatHM chega à IA (ferramentas de leitura, de escrita e o aviso HTTP /mcp/replies).
// Aplica as classes de dado (mask.go): S0 e P1 sempre ocultos; empresa e contato ocultos só para OAuth. Todo caminho novo de saída
// passa por aqui: o teste TestEveryOutputGoesThroughEgress barra mcp.AddTool fora dos dois invólucros (addTool e addWrite).
func (m *MCP) egress(ctx context.Context, p Principal, out any, untrusted bool) (any, error) {
	st, err := m.svc.Settings(ctx)
	if err != nil {
		return nil, err
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, err
	}
	var g any
	if err := json.Unmarshal(b, &g); err != nil {
		return nil, err
	}
	if mp, ok := g.(map[string]any); ok && untrusted {
		mp["aviso"] = untrustedNote
	}
	return MaskerFor(st, p).Walk(g, p.OAuth), nil
}
