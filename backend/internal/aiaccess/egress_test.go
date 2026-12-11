package aiaccess

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Toda ferramenta MCP é registrada por addTool (leitura) ou addWrite (escrita): os dois passam a saída por egress. Registrar uma
// ferramenta direto com mcp.AddTool furaria o filtro de privacidade.
func TestEveryOutputGoesThroughEgress(t *testing.T) {
	files, _ := filepath.Glob("*.go")
	var hits []string
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		b, _ := os.ReadFile(f)
		if n := strings.Count(string(b), "mcp.AddTool("); n > 0 {
			hits = append(hits, f)
		}
	}
	if len(hits) != 2 || hits[0] != "tools.go" || hits[1] != "write.go" {
		t.Fatalf("mcp.AddTool só pode aparecer em tools.go (addTool) e write.go (addWrite): %v", hits)
	}
	for _, f := range hits {
		b, _ := os.ReadFile(f)
		if !strings.Contains(string(b), "m.egress(") {
			t.Fatalf("%s registra ferramentas sem passar por egress", f)
		}
	}
}
