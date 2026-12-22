import { splitMentions, type MentionRef, type Segment } from "@/features/conversations/mentions";

/** Agrupa mensagens seguidas da mesma pessoa (até 5 minutos entre elas), para o nome aparecer só na primeira. */
export function startsGroup(prev: { authorId: string; sentAt: string } | undefined, cur: { authorId: string; sentAt: string }): boolean {
  if (!prev || prev.authorId !== cur.authorId) return true;
  return new Date(cur.sentAt).getTime() - new Date(prev.sentAt).getTime() > 5 * 60_000;
}

/** O texto em trechos, destacando quem foi mencionado. */
export function segments(text: string, mentions: MentionRef[] | undefined): Segment[] {
  return splitMentions(text, mentions);
}

/** Selo: "3", "99+" e "@" quando alguém me citou. */
export function badgeText(unread: number, mentions: number): string {
  if (unread <= 0) return "";
  const n = unread > 99 ? "99+" : String(unread);
  return mentions > 0 ? `@ ${n}` : n;
}
