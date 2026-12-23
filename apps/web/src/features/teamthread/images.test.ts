import { describe, expect, it } from "vitest";
import { addTeamImages } from "./images";

const png = (name = "a.png", content = "x") => new File([content], name, { type: "image/png" });

describe("addTeamImages", () => {
  it("junta as imagens às já escolhidas, cada uma com o seu id", () => {
    const first = addTeamImages([], [png()]);
    const { images, problem } = addTeamImages(first.images, [png("b.png"), png("c.png")]);
    expect(problem).toBe("");
    expect(images.map((i) => i.file.name)).toEqual(["a.png", "b.png", "c.png"]);
    expect(new Set(images.map((i) => i.id)).size).toBe(3);
  });

  it("recusa o que não é imagem, arquivo vazio e mais de 10, sem perder o que já estava", () => {
    const { images } = addTeamImages([], [png()]);
    for (const files of [[new File(["x"], "a.pdf", { type: "application/pdf" })], [png("v.png", "")], Array.from({ length: 10 }, () => png())]) {
      const r = addTeamImages(images, files);
      expect(r.problem).not.toBe("");
      expect(r.images).toBe(images);
    }
  });
});
