import type { Conversation } from "./types";

export type ConversationFilter = "mine" | "general" | "groups" | "all" | "snoozed";

/** A tela principal abre em "Não atribuídos": quem ainda não tem atendente é o que a equipe precisa ver primeiro; "Todas" é uma escolha. */
export const DEFAULT_FILTER: ConversationFilter = "general";
const FILTERS: readonly ConversationFilter[] = ["mine", "general", "groups", "all", "snoozed"];

/** Ao abrir uma fila de equipe (Filas → Notas), a lista mostra a fila inteira (aguardando e em atendimento); nas demais telas vale o padrão. */
export const defaultFilterFor = (queue: string | null): ConversationFilter => (queue && queue !== "geral" ? "all" : DEFAULT_FILTER);

/** O filtro pedido na URL (?vista=); sem pedido ou com valor desconhecido, o padrão (que depende da fila aberta, ?fila=). */
export function parseFilter(v: string | null, queue: string | null = null): ConversationFilter {
  return FILTERS.find((f) => f === v) ?? defaultFilterFor(queue);
}

/** O que vai na URL para o filtro: nada quando é o padrão. */
export const filterParam = (f: ConversationFilter, queue: string | null = null): string | null => (f === defaultFilterFor(queue) ? null : f);

// Grupos não entram na fila de espera: ninguém "responde" um grupo, e ele ficaria no topo para sempre.
const queuedSince = (c: Conversation) => (c.waitingSince && c.contact.kind !== "group" ? Date.parse(c.waitingSince) : null);

/**
 * Ordem de chegada: primeiro quem espera resposta, do que espera há mais tempo ao mais recente (insistir não muda o lugar);
 * depois as respondidas e os grupos, na ordem em que vieram do servidor (a última mensagem mais nova primeiro).
 */
function byQueue(a: Conversation, b: Conversation) {
  const x = queuedSince(a);
  const y = queuedSince(b);
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  return x - y;
}

export function filterConversations(conversations: Conversation[], filter: ConversationFilter, myId: string, segment: string | null) {
  return conversations.filter((c) => {
    if (c.status === "closed") return false;
    // Only the server clears the deadline, so a pending return never appears in both tabs.
    if (filter === "snoozed" ? !c.snoozedUntil : !!c.snoozedUntil) return false;
    // "Minhas": as que eu atendo e as em que fui incluída como participante.
    if (filter === "mine" && c.assignee?.id !== myId && !c.participants?.some((p) => p.id === myId)) return false;
    // "Não atribuídos" = ninguém atende ainda, em qualquer fila (geral ou de equipe): o que a classificação por palavras-chave
    // encaminhou a uma equipe continua aqui até alguém assumir. Atendimento iniciado (com responsável) sai desta aba.
    if (filter === "general" && c.assignee) return false;
    if (filter === "groups" && c.contact.kind !== "group") return false;
    if (segment === "geral" && c.assignee) return false; // o chip "Não atribuídos" da fila geral segue a mesma regra
    return !segment || c.segment === segment;
  }).sort(filter === "snoozed" ? (a, b) => Date.parse(a.snoozedUntil!) - Date.parse(b.snoozedUntil!) : byQueue);
}

export type TabCounts = Record<ConversationFilter, { contacts: number; unread: number }>;

/** O total acompanha os contatos da fila; ler mensagens muda somente a notificação. */
export function countsByTab(conversations: Conversation[], myId: string, segment: string | null = null): TabCounts {
  const count = (filter: ConversationFilter) => {
    const visible = filterConversations(conversations, filter, myId, segment);
    return {
      contacts: new Set(visible.map((c) => c.contact.id)).size,
      unread: new Set(visible.filter((c) => c.unreadCount > 0).map((c) => c.contact.id)).size,
    };
  };
  return { mine: count("mine"), general: count("general"), groups: count("groups"), all: count("all"), snoozed: count("snoozed") };
}
