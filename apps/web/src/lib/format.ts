const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const date = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "long" });

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export const formatTime = (iso: string) => time.format(new Date(iso));

/** Horário para hoje, "Ontem", dia da semana na última semana, senão data. */
export function formatListTime(iso: string, now = new Date()) {
  const d = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days <= 0) return time.format(d);
  if (days === 1) return "Ontem";
  if (days < 7) return weekday.format(d);
  return date.format(d);
}

export function formatDayDivider(iso: string, now = new Date()) {
  const d = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days === 0) return "Hoje";
  if (days === 1) return "Ontem";
  return date.format(d);
}

const dayMonth = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });

/** Data por extenso para separar os dias no chat: "Hoje", "Ontem", "Quarta-feira, 9 de dezembro" (com o ano, se não for o atual). */
export function formatDayHeading(iso: string, now = new Date()) {
  const d = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days === 0) return "Hoje";
  if (days === 1) return "Ontem";
  const w = weekday.format(d);
  const year = d.getFullYear() === now.getFullYear() ? "" : ` de ${d.getFullYear()}`;
  return `${w[0]!.toUpperCase()}${w.slice(1)}, ${dayMonth.format(d)}${year}`;
}

export type DayAge = "week" | "month" | "quarter" | "older";

/** Faixa de antiguidade de um dia, para a cor da data no chat: até 7 dias, até 30, até 90 e mais antigo. */
export function dayAge(iso: string, now = new Date()): DayAge {
  const days = Math.round((startOfDay(now) - startOfDay(new Date(iso))) / 86_400_000);
  return days <= 7 ? "week" : days <= 30 ? "month" : days <= 90 ? "quarter" : "older";
}

export const sameDay = (a: string, b: string) => startOfDay(new Date(a)) === startOfDay(new Date(b));

export function formatDuration(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0).replace(".", ",")} MB`;
}

export function initials(name: string) {
  const parts = name.replace(/[^\p{L}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "#";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}
