import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { meKey, type Me } from "@/features/auth/api";
import { TeamBubble } from "./TeamInline";
import { applyTeamEvent, teamKeys, type TeamMessage, type TeamPage, type TeamUnread } from "./api";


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
const bubble = (m: TeamMessage) =>
  renderToStaticMarkup(
    <QueryClientProvider client={seeded([])}>
      <MemoryRouter>
        <TeamBubble m={m} myId={ME} moderator={false} showAuthor onReply={() => {}} onEdit={() => {}} onError={() => {}} onOpenImage={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("TeamBubble", () => {
  it("marca como interna e mostra quem escreveu", () => {
    const out = bubble(msg("1", "bia", "Bia", "Posso parcelar em 3x?", "2026-12-11T13:00:00Z"));
    expect(out).toContain("Mensagem interna da equipe");
    expect(out).toContain("Interna · Bia");
    expect(out).toContain("Posso parcelar em 3x?");
    expect(out).toContain("border-dashed");
  });

  it("só o autor edita; mensagem minha aparece como 'você'", () => {
    expect(bubble(msg("1", "bia", "Bia", "oi", "2026-12-11T13:00:00Z"))).not.toContain("Editar");
    const mine = bubble(msg("2", ME, "Victor", "ok", "2026-12-11T13:01:00Z"));
    expect(mine).toContain("Editar");
    expect(mine).toContain("Interna · você");
  });

  it("mostra a mensagem apagada sem o conteúdo", () => {
    const out = bubble(msg("1", "bia", "Bia", "texto original", "2026-12-11T13:00:00Z", { deleted: true, text: "" }));
    expect(out).toContain("apagada");
    expect(out).not.toContain("texto original");
  });
});

describe("imagem", () => {
  const image = { url: "/api/v1/team-thread/attachments/x", width: 300, height: 200 };

  it("aparece com a legenda, ou sozinha quando não há legenda", () => {
    const out = bubble(msg("1", "bia", "Bia", "a tabela", "2026-12-11T13:00:00Z", { image }));
    expect(out).toContain(image.url);
    expect(out).toContain("a tabela");
    expect(bubble(msg("1", "bia", "Bia", "", "2026-12-11T13:00:00Z", { image }))).toContain("Abrir imagem de Bia");
  });

  it("some quando a mensagem é apagada, e a citação diz que era imagem", () => {
    expect(bubble(msg("1", "bia", "Bia", "", "2026-12-11T13:00:00Z", { image, deleted: true }))).not.toContain(image.url);
    expect(bubble(msg("2", "bia", "Bia", "essa", "2026-12-11T13:00:00Z", { quoted: { id: "1", author: "Bia", text: "", image: true } }))).toContain("Bia: Imagem");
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
