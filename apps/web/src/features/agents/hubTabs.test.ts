import { describe, expect, it } from "vitest";
import { hubTab, hubTabs } from "./hubTabs";

describe("abas do hub Agentes de IA", () => {
  it("administrador vê as quatro; os demais só Agentes e Conexão", () => {
    expect(hubTabs(true).map(([k]) => k)).toEqual(["agentes", "regras", "atividade", "conexao"]);
    expect(hubTabs(false).map(([k]) => k)).toEqual(["agentes", "conexao"]);
  });
  it("aba pedida que não existe para o usuário cai em Agentes", () => {
    expect(hubTab("regras", true)).toBe("regras");
    expect(hubTab("regras", false)).toBe("agentes");
    expect(hubTab(null, true)).toBe("agentes");
    expect(hubTab("docs", true)).toBe("agentes");
  });
});
