import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { meKey, type Me } from "@/features/auth/api";
import { applyTeamEvent, teamKeys, type TeamMessage, type TeamPage, type TeamUnread } from "./api";
import { TeamThreadPanel } from "./TeamThreadPanel";

const ME = "me";
const me: Me = { user: { id: ME, name: "Victor", email: "v@example.test", role: "agent", theme: "dark", mfaEnabled: true }, csrfToken: "", mfaRequired: false, mfaSetupRequired: false };
const msg = (id: string, authorId: string, authorName: string, text: string, sentAt: string, extra: Partial<TeamMessage> = {}): TeamMessage =>
  ({ id, conversationId: "c1", seq: Number(id), text, sentAt, authorId, authorName, authorRole: "agent", authorActive: true, ...extra });

function seeded(messages: TeamMessage[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(meKey, me);
  qc.setQueryData<TeamPage>(teamKeys.messages("c1"), { messages, hasMore: false, summary: { unread: 0, mentions: 0, lastReadSeq: 0, lastSeq: messages.length } });
  qc.setQueryData(teamKeys.people("c1"), []);
  return qc;
}
const html = (qc: QueryClient) => renderToStaticMarkup(<QueryClientProvider client={qc}><MemoryRouter><TeamThreadPanel conversationId="c1" onClose={() => {}} /></MemoryRouter></QueryClientProvider>);

describe("TeamThreadPanel", () => {
  it("diz que só a equipe vê e mostra quem escreveu, uma vez por sequência", () => {
    const out = html(seeded([
      msg("1", "bia", "Bia", "Posso parcelar em 3x?", "2026-12-11T13:00:00Z"),
      msg("2", "bia", "Bia", "O cliente insiste.", "2026-12-11T13:01:00Z"),
      msg("3", ME, "Victor", "Pode sim.", "2026-12-11T13:02:00Z"),
    ]));
    expect(out).toContain("Conversa da equipe");
    expect(out).toContain("O cliente não recebe nada daqui");
    expect(out).toContain("Posso parcelar em 3x?");
    expect(out.match(/>Bia</g)).toHaveLength(1);
    expect(out).toContain("Pode sim.");
  });

  it("mostra a mensagem apagada sem o conteúdo e a citação", () => {
    const out = html(seeded([
      msg("1", "bia", "Bia", "texto original", "2026-12-11T13:00:00Z", { deleted: true, text: "" }),
      msg("2", ME, "Victor", "respondendo", "2026-12-11T13:01:00Z", { quoted: { id: "1", deleted: true } }),
    ]));
    expect(out).toContain("Mensagem apagada");
    expect(out).not.toContain("texto original");
  });

  it("avisa quando a conversa da equipe ainda está vazia", () => {
    expect(html(seeded([]))).toContain("Use @ para chamar alguém");
  });
});

describe("applyTeamEvent", () => {
  const unread = (qc: QueryClient) => qc.getQueryData<Map<string, TeamUnread>>(teamKeys.unread)?.get("c1");

  it("mensagem de outra pessoa sobe o selo, e a minha não", () => {
    const qc = seeded([]);
    applyTeamEvent(qc, { type: "team.message.created", data: msg("1", "bia", "Bia", "oi", "2026-12-11T13:00:00Z") });
    applyTeamEvent(qc, { type: "team.message.created", data: msg("2", "bia", "Bia", "oi @Victor", "2026-12-11T13:01:00Z", { mentions: [{ id: ME, name: "Victor" }] }) });
    applyTeamEvent(qc, { type: "team.message.created", data: msg("3", ME, "Victor", "ok", "2026-12-11T13:02:00Z") });
    expect(unread(qc)).toEqual({ conversationId: "c1", unread: 2, mentions: 1 });
    expect(qc.getQueryData<TeamPage>(teamKeys.messages("c1"))!.messages.map((m) => m.id)).toEqual(["1", "2", "3"]);
  });

  it("o aviso de leitura zera o selo", () => {
    const qc = seeded([]);
    applyTeamEvent(qc, { type: "team.message.created", data: msg("1", "bia", "Bia", "oi", "2026-12-11T13:00:00Z") });
    applyTeamEvent(qc, { type: "team.read", data: { conversationId: "c1", unread: 0, mentions: 0, lastReadSeq: 1 } });
    expect(unread(qc)).toBeUndefined();
  });
});
