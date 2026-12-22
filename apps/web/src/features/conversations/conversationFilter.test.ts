import { describe, expect, it } from "vitest";
import { countsByTab, filterConversations } from "./conversationFilter";
import type { Conversation } from "./types";

const conversation = (id: string, overrides: Partial<Conversation> = {}): Conversation => ({
  id, contact: { id, name: id, phone: "", note: "" }, segment: "geral", status: "in_progress",
  assignee: { id: "me", name: "Eu" }, unreadCount: 0, tags: [], ...overrides,
});

describe("postponed conversation filters", () => {
  const active = conversation("active");
  const snoozed = conversation("snoozed", { snoozedUntil: "2030-01-01T09:00:00-04:00" });

  it("keeps postponed work out of every active tab, including mine", () => {
    for (const filter of ["all", "mine"] as const) {
      expect(filterConversations([active, snoozed], filter, "me", null).map((c) => c.id)).toEqual(["active"]);
    }
    // Sem responsável, a conversa adiada também fica fora da aba Não atribuídos.
    const waiting = conversation("waiting", { assignee: undefined, status: "new" });
    const waitingSnoozed = conversation("waiting-snoozed", { assignee: undefined, status: "new", snoozedUntil: "2030-01-01T09:00:00-04:00" });
    expect(filterConversations([waiting, waitingSnoozed], "general", "me", null).map((c) => c.id)).toEqual(["waiting"]);
    expect(filterConversations([active, snoozed], "snoozed", "me", null).map((c) => c.id)).toEqual(["snoozed"]);
  });

  it("orders by the actual return time and respects the segment", () => {
    const earlier = conversation("earlier", { segment: "folha", snoozedUntil: "2030-01-01T12:00:00Z" });
    const otherQueue = conversation("other", { segment: "notas", snoozedUntil: "2030-01-01T10:00:00Z" });
    const later = conversation("later", { segment: "folha", snoozedUntil: "2030-01-02T12:00:00Z" });
    expect(filterConversations([later, otherQueue, earlier], "snoozed", "me", "folha").map((c) => c.id)).toEqual(["earlier", "later"]);
  });

  it("waits for the server to confirm return and excludes closed conversations", () => {
    const overdue = conversation("overdue", { snoozedUntil: "2000-01-01T10:00:00Z" });
    const closed = conversation("closed", { status: "closed" });
    expect(filterConversations([overdue, closed], "all", "me", null)).toEqual([]);
    expect(filterConversations([{ ...overdue, snoozedUntil: undefined }, closed], "all", "me", null).map((c) => c.id)).toEqual(["overdue"]);
  });
});

describe("não atribuídos", () => {
  const waiting = conversation("waiting", { assignee: undefined, status: "new" });
  const started = conversation("started", { assignee: { id: "me", name: "Eu" }, status: "in_progress" });
  const startedByOther = conversation("other", { assignee: { id: "ana", name: "Ana" }, status: "in_progress" });
  const folhaWaiting = conversation("folha", { segment: "folha", assignee: undefined, status: "new" });

  it("atendimento iniciado (com responsável) sai da aba, meu ou de outra pessoa", () => {
    const all = [waiting, started, startedByOther, folhaWaiting];
    expect(filterConversations(all, "general", "me", null).map((c) => c.id)).toEqual(["waiting", "folha"]);
    // continua nas outras abas
    expect(filterConversations(all, "mine", "me", null).map((c) => c.id)).toEqual(["started"]);
    expect(filterConversations(all, "all", "me", null).map((c) => c.id)).toEqual(["waiting", "started", "other", "folha"]);
  });

  it("o chip da fila geral (Não atribuídos) segue a mesma regra", () => {
    expect(filterConversations([waiting, started], "all", "me", "geral").map((c) => c.id)).toEqual(["waiting"]);
    expect(filterConversations([waiting, started, folhaWaiting], "all", "me", "folha").map((c) => c.id)).toEqual(["folha"]);
  });

  it("assumir a conversa tira da aba na hora", () => {
    const before = [waiting];
    expect(filterConversations(before, "general", "me", null)).toHaveLength(1);
    const after = [{ ...waiting, assignee: { id: "me", name: "Eu" }, status: "in_progress" as const }];
    expect(filterConversations(after, "general", "me", null)).toHaveLength(0);
  });
});

describe("números ao lado das abas", () => {
  it("separam contatos da fila e notificações, incluindo as adiadas", () => {
    const list = [
      conversation("m1", { unreadCount: 3 }),
      conversation("m2", { unreadCount: 1 }),
      conversation("m0", { unreadCount: 0 }),
      conversation("u1", { assignee: undefined, status: "new", unreadCount: 2 }),
      conversation("u2", { assignee: undefined, status: "new", unreadCount: 1 }),
      conversation("u3", { assignee: undefined, status: "new", unreadCount: 0 }),
      conversation("g1", { assignee: undefined, status: "new", unreadCount: 4, contact: { id: "g1", name: "Grupo", phone: "", note: "", kind: "group" } }),
      conversation("s1", { unreadCount: 5, snoozedUntil: "2030-01-01T09:00:00Z" }),
      conversation("c1", { unreadCount: 5, status: "closed" }),
      conversation("o1", { assignee: { id: "ana", name: "Ana" }, unreadCount: 1 }),
    ];
    expect(countsByTab(list, "me")).toEqual({
      mine: { contacts: 3, unread: 2 }, general: { contacts: 4, unread: 3 },
      groups: { contacts: 1, unread: 1 }, all: { contacts: 8, unread: 6 }, snoozed: { contacts: 1, unread: 1 },
    });
  });

  it("ler ou marcar tudo como lido remove só as notificações", () => {
    const list = [conversation("a", { unreadCount: 7 }), conversation("b", { unreadCount: 2 }), conversation("s", { unreadCount: 1, snoozedUntil: "2030-01-01T09:00:00Z" })];
    const before = countsByTab(list, "me");
    const after = countsByTab(list.map((c) => ({ ...c, unreadCount: 0 })), "me");
    expect(before.mine).toEqual({ contacts: 2, unread: 2 });
    expect(after.mine).toEqual({ contacts: 2, unread: 0 });
    expect(before.snoozed).toEqual({ contacts: 1, unread: 1 });
    expect(after.snoozed).toEqual({ contacts: 1, unread: 0 });
  });

  it("encerra Minhas e move Não atribuídos ao assumir, mesmo depois de ler", () => {
    const mine = conversation("mine");
    const waiting = conversation("waiting", { assignee: undefined, status: "new" });
    expect(countsByTab([mine, waiting], "me").general.contacts).toBe(1);
    const assigned = { ...waiting, assignee: { id: "me", name: "Eu" }, status: "in_progress" as const };
    expect(countsByTab([mine, assigned], "me").general.contacts).toBe(0);
    expect(countsByTab([mine, assigned], "me").mine.contacts).toBe(2);
    expect(countsByTab([{ ...mine, status: "closed" }, assigned], "me").mine.contacts).toBe(1);
    expect(countsByTab([mine, { ...assigned, assignee: { id: "ana", name: "Ana" } }], "me").general.contacts).toBe(0);
  });

  it("conta cada contato uma vez, independentemente da quantidade de mensagens", () => {
    const first = conversation("a", { unreadCount: 20 });
    const duplicate = conversation("b", { contact: first.contact, unreadCount: 4 });
    expect(countsByTab([first, duplicate], "me").mine).toEqual({ contacts: 1, unread: 1 });
  });

  it("acompanha adiamento e retorno confirmado pelo servidor, respeitando a fila selecionada", () => {
    const active = conversation("a", { segment: "folha" });
    const snoozed = { ...active, snoozedUntil: "2000-01-01T09:00:00Z", unreadCount: 1 };
    const other = conversation("b", { segment: "notas" });
    expect(countsByTab([active, other], "me", "folha").mine.contacts).toBe(1);
    expect(countsByTab([snoozed, other], "me", "folha").snoozed).toEqual({ contacts: 1, unread: 1 });
    expect(countsByTab([snoozed, other], "me", "folha").mine.contacts).toBe(0);
    expect(countsByTab([{ ...snoozed, snoozedUntil: undefined }, other], "me", "folha").snoozed.contacts).toBe(0);
    expect(countsByTab([], "me").mine).toEqual({ contacts: 0, unread: 0 });
  });
});

describe("rótulo da fila geral", () => {
  it("só diz Não atribuídos enquanto ninguém atende", async () => {
    const { segmentLabel } = await import("./types");
    expect(segmentLabel({ segment: "geral" })).toBe("Não atribuídos");
    expect(segmentLabel({ segment: "geral", assignee: { id: "ana", name: "Ana" } })).toBe("Fila geral");
    expect(segmentLabel({ segment: "folha", segmentName: "Folha de pagamento", assignee: { id: "ana" } })).toBe("Folha de pagamento");
  });
});

describe("Não atribuídos inclui as filas de equipe", () => {
  it("mostra a conversa sem responsável mesmo classificada em um segmento, e a tira quando alguém assume", () => {
    const fiscal = conversation("fiscal", { assignee: undefined, status: "new", segment: "nota", segmentName: "Notas" });
    const geral = conversation("geral", { assignee: undefined, status: "new" });
    const taken = conversation("taken", { segment: "nota", segmentName: "Notas" });
    expect(filterConversations([fiscal, geral, taken], "general", "me", null).map((c) => c.id)).toEqual(["fiscal", "geral"]);
    expect(filterConversations([fiscal, geral, taken], "general", "me", "nota").map((c) => c.id)).toEqual(["fiscal"]);
    expect(countsByTab([fiscal, geral, taken], "me").general.contacts).toBe(2);
  });
});

describe("participants", () => {
  it("shows a conversation I was included in under Mine, but not under Unassigned", () => {
    const other = conversation("c1", { assignee: { id: "ana", name: "Ana" }, participants: [{ id: "me", name: "Eu" }] });
    const notMine = conversation("c2", { assignee: { id: "ana", name: "Ana" } });
    expect(filterConversations([other, notMine], "mine", "me", null).map((c) => c.id)).toEqual(["c1"]);
    expect(filterConversations([other], "general", "me", null)).toEqual([]);
  });
});

describe("filtro padrão da tela principal", () => {
  it("abre em Não atribuídos; Todas é uma escolha", async () => {
    const { DEFAULT_FILTER, filterParam, parseFilter } = await import("./conversationFilter");
    expect(DEFAULT_FILTER).toBe("general");
    expect(parseFilter(null)).toBe("general");
    expect(parseFilter("")).toBe("general");
    expect(parseFilter("qualquer")).toBe("general");
    for (const f of ["mine", "general", "groups", "all", "snoozed"] as const) expect(parseFilter(f)).toBe(f);
    expect(filterParam("general")).toBeNull(); // o padrão não vai na URL
    for (const f of ["mine", "groups", "all", "snoozed"] as const) expect(filterParam(f)).toBe(f); // Todas precisa ir na URL
  });
});

describe("abrir uma fila de equipe", () => {
  it("mostra a fila inteira (aguardando e em atendimento); trocar de fila mantém a aba escolhida", async () => {
    const { defaultFilterFor, filterParam, parseFilter } = await import("./conversationFilter");
    expect(parseFilter(null, "nota")).toBe("all");
    expect(parseFilter(null, "geral")).toBe("general");
    expect(parseFilter("general", "nota")).toBe("general");
    expect(defaultFilterFor(null)).toBe("general");
    expect(filterParam("all", "nota")).toBeNull();
    expect(filterParam("general", "nota")).toBe("general");
    expect(filterParam("all", null)).toBe("all");
    const waiting = conversation("w", { assignee: undefined, status: "new", segment: "nota" });
    const active = conversation("a", { segment: "nota" });
    expect(filterConversations([waiting, active], "all", "me", "nota").map((c) => c.id)).toEqual(["w", "a"]);
  });
});

describe("ordem de chegada", () => {
  const at = (h: number) => `2026-12-22T${String(h).padStart(2, "0")}:00:00Z`;
  const ids = (list: Conversation[], filter: "all" | "general" | "groups" = "all") => filterConversations(list, filter, "me", null).map((c) => c.id);

  it("quem espera há mais tempo fica no topo; as respondidas vêm depois, na ordem recebida", () => {
    const list = [
      conversation("respondida-nova"),
      conversation("chegou-agora", { waitingSince: at(12) }),
      conversation("respondida-antiga"),
      conversation("espera-mais", { waitingSince: at(8) }),
      conversation("espera-media", { waitingSince: at(10) }),
    ];
    expect(ids(list)).toEqual(["espera-mais", "espera-media", "chegou-agora", "respondida-nova", "respondida-antiga"]);
  });

  it("insistir não muda o lugar: vale a primeira mensagem sem resposta, não a última", () => {
    const last = (sentAt: string) => ({ id: "m", conversationId: "c", direction: "in", kind: "text", text: "oi", sentAt }) as Conversation["lastMessage"];
    const list = [
      conversation("insistiu", { waitingSince: at(8), lastMessage: last(at(13)) }),
      conversation("quieto", { waitingSince: at(7), lastMessage: last(at(7)) }),
    ];
    expect(ids(list)).toEqual(["quieto", "insistiu"]);
  });

  it("grupos não passam na frente de clientes", () => {
    const group = conversation("grupo", { waitingSince: at(1), contact: { id: "g", name: "Grupo", phone: "", note: "", kind: "group" } });
    expect(ids([group, conversation("cliente", { waitingSince: at(12) })])).toEqual(["cliente", "grupo"]);
  });
});
