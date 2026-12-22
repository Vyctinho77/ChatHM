import type { Conversation } from "./types";

/** Abaixo disso a espera é normal e não aparece na lista. */
export const WAIT_SHOW_MIN = 5;
/** A partir daqui a espera fica amarela. */
export const WAIT_ATTENTION_MIN = 15;
/** A partir daqui (3 horas) a espera fica vermelha. */
export const WAIT_LATE_MIN = 3 * 60;

export type WaitLevel = "recent" | "attention" | "late";

/** Espera do cliente por resposta, ou null se não há o que mostrar (respondida, adiada, grupo ou recente). */
export function waiting(c: Conversation, now: number): { label: string; level: WaitLevel } | null {
  if (!c.waitingSince || c.snoozedUntil || c.status === "closed" || c.contact.kind === "group") return null;
  const min = Math.floor((now - Date.parse(c.waitingSince)) / 60_000);
  if (!(min >= WAIT_SHOW_MIN)) return null;
  const hours = Math.floor(min / 60);
  const days = Math.floor(hours / 24);
  const span = min < 60 ? `${min} min` : hours < 24 ? `${hours} h` : `${days} ${days === 1 ? "dia" : "dias"}`;
  return { label: `Esperando há ${span}`, level: min >= WAIT_LATE_MIN ? "late" : min >= WAIT_ATTENTION_MIN ? "attention" : "recent" };
}
