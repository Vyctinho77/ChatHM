import { describe, expect, it } from "vitest";
import { pastedFiles } from "./pastedFiles";

const png = (name: string) => new File(["x"], name, { type: "image/png" });
const clip = (files: File[], text = "") => ({ files: files as unknown as FileList, getData: () => text });

describe("arquivos colados", () => {
  it("aceita várias imagens de uma vez, cada uma com seu nome", () => {
    const names = pastedFiles(clip([png("image.png"), png("image.png"), png("recibo.png")]), new Date("2026-12-22T13:30:05Z")).map((f) => f.name);
    expect(names).toEqual(["imagem-2026-12-22-13-30-05.png", "imagem-2026-12-22-13-30-05-2.png", "recibo.png"]);
  });

  it("com texto junto, cola o texto e não a figura", () => {
    expect(pastedFiles(clip([png("image.png")], "R$ 10,00"))).toEqual([]);
    expect(pastedFiles(null)).toEqual([]);
  });
});
