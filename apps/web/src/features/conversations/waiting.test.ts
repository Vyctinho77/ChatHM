import { describe, expect, it } from "vitest";
import type { Conversation } from "./types";
import { waiting } from "./waiting";

const now = Date.parse("2026-12-22T12:00:00Z");
const conv = (minutes: number | null, extra: Partial<Conversation> = {}): Conversation => ({
  id: "c", contact: { id: "p", name: "Cliente", phone: "", note: "" }, segment: "geral", status: "new", tags: [], unreadCount: 0,
  waitingSince: minutes === null ? undefined : new Date(now - minutes * 60_000).toISOString(), ...extra,
});

describe("waiting", () => {
  it("só aparece depois de 5 minutos; amarela aos 15 e vermelha com 3 horas", () => {
    expect(waiting(conv(4), now)).toBeNull();
    expect(waiting(conv(5), now)).toEqual({ label: "Esperando há 5 min", level: "recent" });
    expect(waiting(conv(14), now)?.level).toBe("recent");
    expect(waiting(conv(15), now)?.level).toBe("attention");
    expect(waiting(conv(179), now)?.level).toBe("attention");
    expect(waiting(conv(180), now)?.level).toBe("late");
  });

  it("arredonda para horas e dias", () => {
    expect(waiting(conv(125), now)?.label).toBe("Esperando há 2 h");
    expect(waiting(conv(24 * 60), now)?.label).toBe("Esperando há 1 dia");
    expect(waiting(conv(3 * 24 * 60), now)?.label).toBe("Esperando há 3 dias");
  });

  it("ignora respondidas, adiadas, encerradas e grupos", () => {
    expect(waiting(conv(null), now)).toBeNull();
    expect(waiting(conv(60, { snoozedUntil: new Date(now + 1).toISOString() }), now)).toBeNull();
    expect(waiting(conv(60, { status: "closed" }), now)).toBeNull();
    expect(waiting(conv(60, { contact: { id: "g", name: "Grupo", phone: "", note: "", kind: "group" } }), now)).toBeNull();
  });
});
