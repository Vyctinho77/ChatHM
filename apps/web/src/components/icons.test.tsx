import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as icons from "./icons";
import { iconShapes } from "./icons.data";

describe("ícones", () => {
  it("exporta um componente para cada desenho", () => {
    expect(Object.keys(icons).sort()).toEqual(Object.keys(iconShapes).sort());
  });

  it("some para o leitor de tela, a menos que tenha nome", () => {
    expect(renderToStaticMarkup(<icons.Search />)).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<icons.Search aria-label="Buscar" />)).not.toContain("aria-hidden");
  });

  it("aceita classe e espessura de quem usa", () => {
    const html = renderToStaticMarkup(<icons.Mic className="size-3" strokeWidth={2.75} />);
    expect(html).toContain('class="size-3"');
    expect(html).toContain('stroke-width="2.75"');
  });
});
