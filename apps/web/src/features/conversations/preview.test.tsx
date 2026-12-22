import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MessagePreview } from "./preview";
import type { Message } from "./types";

const base = { id: "m", conversationId: "c", status: "sent", sentAt: "2026-11-12T13:00:00Z", kind: "text", text: "segredo", deleted: true } as unknown as Message;
const html = (m: Message) => renderToStaticMarkup(<MessagePreview m={m} />);

describe("MessagePreview de mensagem apagada", () => {
  it("diz quem apagou e esconde o conteúdo antigo", () => {
    expect(html({ ...base, direction: "out" } as Message)).toContain("Você apagou esta mensagem");
    expect(html({ ...base, direction: "out" } as Message)).not.toContain("segredo");
    expect(html({ ...base, direction: "in" } as Message)).toContain("Esta mensagem foi apagada");
  });
  it("vale para qualquer tipo, inclusive contato sem conteúdo", () => {
    expect(html({ ...base, kind: "contact", text: "", direction: "in" } as unknown as Message)).toContain("Esta mensagem foi apagada");
  });
});
