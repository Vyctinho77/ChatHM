import { formatMessage, type FormattedPart } from "./messageFormatting";

/** Acima disto é um parágrafo em negrito, não um título. */
const MAX_TITLE = 90;
const letters = /[\p{L}\p{N}]/u;

const plain = (parts: FormattedPart[]): string => parts.map((p) => (p.type === "text" ? p.text : plain(p.children))).join("");

/**
 * Mensagem que abre com uma linha toda em negrito (emojis em volta não contam) e continua depois dela: separa o título do corpo.
 * `null` quando não há título: a mensagem aparece como sempre.
 */
export function splitTitle(text: string): { title: string; body: string; spaced: boolean } | null {
  const m = /^\s*([^\n]+?)[ \t\r]*\n([\s\S]*)$/.exec(text);
  if (!m) return null;
  const title = m[1]!;
  const rest = m[2]!;
  const parts = formatMessage(title);
  if (!parts.some((p) => p.type === "bold") || parts.some((p) => p.type !== "bold" && letters.test(plain([p])))) return null;
  if (plain(parts).length > MAX_TITLE) return null;
  const body = rest.replace(/^(?:[ \t\r]*\n)+/, "");
  if (!body.trim()) return null;
  return { title, body, spaced: body !== rest };
}
