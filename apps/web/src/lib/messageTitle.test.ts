import { describe, expect, it } from "vitest";
import { splitTitle } from "./messageTitle";

describe("splitTitle", () => {
  it("separa a primeira linha em negrito do resto", () => {
    expect(splitTitle("*HM Contabilidade*\n\nOlá, Camila!\n\nTudo bem?")).toEqual({ title: "*HM Contabilidade*", body: "Olá, Camila!\n\nTudo bem?", spaced: true });
    expect(splitTitle("*Aviso*\nAmanhã não abrimos")).toEqual({ title: "*Aviso*", body: "Amanhã não abrimos", spaced: false });
  });

  it("aceita emoji antes ou depois do negrito", () => {
    expect(splitTitle("📋 *CRONOGRAMA*\n\nSegue")?.title).toBe("📋 *CRONOGRAMA*");
    expect(splitTitle("*CRONOGRAMA* ✅\nSegue")?.title).toBe("*CRONOGRAMA* ✅");
  });

  it("não inventa título", () => {
    expect(splitTitle("Olá!\nTudo bem?")).toBeNull();
    expect(splitTitle("*Atenção:* amanhã não abrimos\nAté segunda")).toBeNull(); // negrito só em parte da linha
    expect(splitTitle("*Só o negrito*")).toBeNull();
    expect(splitTitle("*Só o negrito*\n\n ")).toBeNull();
    expect(splitTitle(`*${"palavra ".repeat(15).trim()}*\nresto`)).toBeNull(); // parágrafo inteiro em negrito
    expect(splitTitle("*abre aqui\ne fecha aqui*\nresto")).toBeNull();
  });
});
