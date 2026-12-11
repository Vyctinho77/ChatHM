/** Configuração pronta para o Grok (API da xAI, Responses API). Só texto: quem decide o que o agente pode é o servidor. */
export function grokTool(url: string, token: string, tools?: string[]) {
  const t: Record<string, unknown> = { type: "mcp", server_label: "chathm", server_url: url, authorization: token };
  if (tools && tools.length > 0) t.allowed_tools = tools;
  return t;
}

/** Requisição completa de exemplo. Sem `web_search`/`x_search` em `tools`: o agente só enxerga o que o ChatHM oferece. */
export function grokRequest(url: string, token: string, tools?: string[], prompt = "Resuma o que está pendente na fila.") {
  return JSON.stringify({ model: "grok-4", input: prompt, tools: [grokTool(url, token, tools)] }, null, 2);
}

export function grokCurl(url: string, token: string, xaiKey = "SUA_CHAVE_XAI", tools?: string[]) {
  return `curl -s https://api.x.ai/v1/responses \\\n  -H "Authorization: Bearer ${xaiKey}" \\\n  -H "Content-Type: application/json" \\\n  -d '${grokRequest(url, token, tools)}'`;
}
