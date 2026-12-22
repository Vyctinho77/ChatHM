import type { Conversation } from "./types";

/** Abaixo disso a espera é normal e não aparece na lista. */
export const WAIT_SHOW_MIN = 5;
/** A partir daqui a espera aparece em destaque. */
export const WAIT_LATE_MIN = 30;

/** Espera do cliente por resposta, ou null se não há o que mostrar (respondida, adiada, grupo ou recente). */
export function waiting(c: Conversation, now: number): { label: string; late: boolean } | null {
  if (!c.waitingSince || c.snoozedUntil || c.status === "closed" || c.contact.kind === "group") return null;
  const min = Math.floor((now - Date.parse(c.waitingSince)) / 60_000);
  if (!(min >= WAIT_SHOW_MIN)) return null;
  const hours = Math.floor(min / 60);
  const days = Math.floor(hours / 24);
  const span = min < 60 ? `${min} min` : hours < 24 ? `${hours} h` : `${days} ${days === 1 ? "dia" : "dias"}`;
  return { label: `Esperando há ${span}`, late: min >= WAIT_LATE_MIN };
}
