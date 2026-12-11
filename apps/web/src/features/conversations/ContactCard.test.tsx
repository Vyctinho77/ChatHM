import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { MessageBubble } from "./MessageBubble";
import { MessagePreview } from "./preview";
import { copyText } from "./messageCaps";
import type { Message } from "./types";

const msg = (contacts: { name: string; phones: string[] }[]) =>
  ({ id: "m1", conversationId: "c", direction: "out", status: "sent", sentAt: "2026-11-12T13:00:00Z", kind: "contact", contacts }) as Message;

const bubble = (m: Message) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MessageBubble m={m} showAuthor={false} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("contact cards", () => {
  it("shows '17 contatos' and 'Ver todos' like WhatsApp when several are shared", () => {
    const many = Array.from({ length: 17 }, (_, i) => ({ name: `Pessoa ${i}`, phones: ["+5592999990000"] }));
    const html = bubble(msg(many));
    expect(html).toContain("17 contatos");
    expect(html).toContain("Ver todos");
    expect(html).not.toContain("tipo novo");
  });

  it("shows the name and phone for one contact, with 'Ver contato'", () => {
    const html = bubble(msg([{ name: "Maria Souza", phones: ["+55 92 99999-1234"] }]));
    expect(html).toContain("Maria Souza");
    expect(html).toContain("+55 92 99999-1234");
    expect(html).toContain("Ver contato");
    expect(html).not.toContain("Ver todos");
  });

  it("summarises in the conversation list and copies names with phones", () => {
    const one = msg([{ name: "Maria", phones: ["1"] }]);
    const two = msg([{ name: "Maria", phones: ["1"] }, { name: "João", phones: ["2", "3"] }]);
    expect(renderToStaticMarkup(<MessagePreview m={one} />)).toContain("Maria");
    expect(renderToStaticMarkup(<MessagePreview m={two} />)).toContain("2 contatos");
    expect(copyText(two)).toBe("Maria 1\nJoão 2 3");
  });
});
