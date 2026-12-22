import { describe, expect, it } from "vitest";
import { grokRequest, grokTool } from "./connect";

describe("conexão com o Grok", () => {
  it("limita as ferramentas quando a lista existe", () => {
    expect(grokTool("https://x/mcp", "chm_a", ["search"]).allowed_tools).toEqual(["search"]);
    expect(grokTool("https://x/mcp", "chm_a", []).allowed_tools).toBeUndefined();
  });
  it("a requisição só traz a ferramenta do ChatHM (sem busca na web/X)", () => {
    const r = JSON.parse(grokRequest("https://x/mcp", "chm_a", ["search"]));
    expect(r.tools).toHaveLength(1);
    expect(r.tools[0]).toMatchObject({ type: "mcp", server_label: "chathm", server_url: "https://x/mcp", authorization: "chm_a" });
  });
});
