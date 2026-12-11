import { describe, expect, it } from "vitest";
import { badgeText, segments, startsGroup } from "./text";
import { upsertTeamMessage, type TeamMessage, type TeamPage } from "./api";

const msg = (id: string, over: Partial<TeamMessage> = {}): TeamMessage => ({ id, conversationId: "c", text: id, sentAt: "2026-12-11T10:00:00Z", authorId: "a", authorName: "Ana", authorRole: "agent", authorActive: true, ...over });

describe("badgeText", () => {
  it("mostra o total, 99+ e o @ de menção", () => {
    expect(badgeText(0, 0)).toBe("");
    expect(badgeText(3, 0)).toBe("3");
    expect(badgeText(120, 0)).toBe("99+");
    expect(badgeText(2, 1)).toBe("@ 2");
  });
});

describe("startsGroup", () => {
  it("agrupa a mesma pessoa em até 5 minutos", () => {
    const a = { authorId: "a", sentAt: "2026-12-11T10:00:00Z" };
    expect(startsGroup(undefined, a)).toBe(true);
    expect(startsGroup(a, { authorId: "a", sentAt: "2026-12-11T10:04:00Z" })).toBe(false);
    expect(startsGroup(a, { authorId: "a", sentAt: "2026-12-11T10:06:00Z" })).toBe(true);
    expect(startsGroup(a, { authorId: "b", sentAt: "2026-12-11T10:01:00Z" })).toBe(true);
  });
});

describe("segments", () => {
  it("separa o trecho da menção", () => {
    const s = segments("oi @Ana Paula, veja", [{ id: "1", name: "Ana Paula" }]);
    expect(s.map((x) => x.text)).toEqual(["oi ", "@Ana Paula", ", veja"]);
    expect(s[1]!.mention?.id).toBe("1");
  });
});

describe("upsertTeamMessage", () => {
  const page: TeamPage = { messages: [msg("1"), msg("2")], hasMore: false, summary: { unread: 0, mentions: 0, lastReadSeq: 0, lastSeq: 0 } };
  it("troca a mensagem existente e acrescenta a nova no fim", () => {
    expect(upsertTeamMessage(page, msg("2", { text: "editada" }))!.messages.map((m) => m.text)).toEqual(["1", "editada"]);
    expect(upsertTeamMessage(page, msg("3"))!.messages.map((m) => m.id)).toEqual(["1", "2", "3"]);
  });
  it("não cria página onde ela não foi carregada", () => {
    expect(upsertTeamMessage(undefined, msg("1"))).toBeUndefined();
  });
});
