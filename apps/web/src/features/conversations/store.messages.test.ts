import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";

const get = vi.fn();
vi.mock("@/lib/api", () => ({ get: (...a: unknown[]) => get(...a), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn(), isRejection: () => false }));

import { conversationKeys, fetchMessages, moreKey, MESSAGES_PAGE } from "./store.api";
import type { Message } from "./types";

const msg = (n: number): Message => ({ id: `m${n}`, conversationId: "c", direction: "in", kind: "text", text: `t${n}`, sentAt: `2026-12-01T10:${String(n).padStart(2, "0")}:00Z` }) as Message;

describe("histórico da conversa em páginas", () => {
  beforeEach(() => get.mockReset());

  it("abre com só as mais recentes e guarda se há anteriores", async () => {
    const qc = new QueryClient();
    get.mockResolvedValueOnce({ messages: [msg(10), msg(11)], hasMore: true });
    const out = await fetchMessages(qc, "c");
    expect(get).toHaveBeenCalledWith(`/conversations/c/messages?limit=${MESSAGES_PAGE}`);
    expect(MESSAGES_PAGE).toBe(50);
    expect(out.map((m) => m.id)).toEqual(["m10", "m11"]);
    expect(qc.getQueryData(moreKey("c"))).toBe(true);
  });

  it("uma nova busca não faz perder as mensagens antigas já carregadas", async () => {
    const qc = new QueryClient();
    qc.setQueryData(conversationKeys.messages("c"), [msg(1), msg(2), msg(10)]);
    qc.setQueryData(moreKey("c"), false);
    get.mockResolvedValueOnce({ messages: [msg(10), msg(11)], hasMore: true });
    const out = await fetchMessages(qc, "c");
    expect(out.map((m) => m.id)).toEqual(["m1", "m2", "m10", "m11"]);
    expect(qc.getQueryData(moreKey("c"))).toBe(false); // continua valendo o que a pessoa já abriu
  });
});
