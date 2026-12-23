// Conversa da equipe dentro de cada atendimento: dados de /api/v1/conversations/{id}/team, mantidos em dia pelo tempo real.
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { meKey, type Me } from "@/features/auth/api";
import { del, get, patch, post } from "@/lib/api";
import type { MentionRef } from "@/features/conversations/mentions";
import { INTERNAL_SOUND_CONVERSATION, getInternalChatSound, playIncomingSound } from "@/lib/sounds";

export type TeamQuoted = { id: string; author?: string; text?: string; deleted?: boolean; image?: boolean };
export type TeamMessage = {
  id: string;
  conversationId: string;
  seq?: number;
  /** Texto, ou a legenda quando há imagem (pode ser vazia). */
  text: string;
  image?: { url: string; width: number; height: number };
  sentAt: string;
  editedAt?: string;
  deleted?: boolean;
  authorId: string;
  authorName: string;
  authorRole: string;
  authorActive: boolean;
  mentions?: MentionRef[];
  quoted?: TeamQuoted;
  /** Local: ainda não confirmada pelo servidor / falhou. */
  pending?: boolean;
  failed?: boolean;
};
export type TeamSummary = { unread: number; mentions: number; lastReadSeq: number; lastSeq: number };
export type TeamPage = { messages: TeamMessage[]; hasMore: boolean; summary: TeamSummary };
export type TeamPerson = { id: string; name: string; role: string };
export type TeamUnread = { conversationId: string; unread: number; mentions: number };

export const teamKeys = {
  messages: (convId: string) => ["team-thread", "messages", convId] as const,
  people: (convId: string) => ["team-thread", "people", convId] as const,
  unread: ["team-thread", "unread"] as const,
};

/** Coloca (ou troca) uma mensagem na página, mantendo a ordem do servidor. */
export function upsertTeamMessage(page: TeamPage | undefined, m: TeamMessage): TeamPage | undefined {
  if (!page) return page;
  const i = page.messages.findIndex((x) => x.id === m.id);
  if (i >= 0) {
    const messages = page.messages.slice();
    messages[i] = m;
    return { ...page, messages };
  }
  return { ...page, messages: [...page.messages, m] };
}

export function useTeamMessages(convId: string, enabled = true) {
  return useQuery({
    queryKey: teamKeys.messages(convId),
    enabled,
    queryFn: () => get<TeamPage>(`/conversations/${convId}/team/messages`),
    staleTime: 30_000,
  });
}

export function useTeamPeople(convId: string, enabled = true) {
  return useQuery({
    queryKey: teamKeys.people(convId),
    enabled,
    staleTime: 60_000,
    queryFn: async () => (await get<{ people: TeamPerson[] }>(`/conversations/${convId}/team/people`)).people,
  });
}

/** Selo da lista de conversas: quantas mensagens da equipe a pessoa ainda não leu em cada conversa. */
export function useTeamUnread() {
  return useQuery({
    queryKey: teamKeys.unread,
    staleTime: 30_000,
    queryFn: async () => {
      const list = (await get<{ unread: TeamUnread[] }>("/team-thread/unread")).unread;
      return new Map(list.map((u) => [u.conversationId, u]));
    },
  });
}

/** O selo de uma conversa só: a linha da lista só se atualiza quando o dela muda. */
export function useTeamUnreadFor(convId: string) {
  return useQuery({
    queryKey: teamKeys.unread,
    staleTime: 30_000,
    queryFn: async () => new Map((await get<{ unread: TeamUnread[] }>("/team-thread/unread")).unread.map((u) => [u.conversationId, u])),
    select: (m) => m.get(convId),
  }).data;
}

export function useSendTeam(convId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; text: string; replyTo?: string; mentions: MentionRef[]; file?: File }) => {
      const path = `/conversations/${convId}/team/messages`;
      const { file, ...msg } = v;
      if (!file) return post<TeamMessage>(path, msg);
      const fd = new FormData();
      fd.set("id", msg.id);
      fd.set("text", msg.text);
      if (msg.replyTo) fd.set("replyTo", msg.replyTo);
      if (msg.mentions.length) fd.set("mentions", JSON.stringify(msg.mentions));
      fd.set("file", file, file.name || "imagem");
      return post<TeamMessage>(path, fd);
    },
    onSuccess: (m) => qc.setQueryData<TeamPage>(teamKeys.messages(convId), (old) => upsertTeamMessage(old, m)),
  });
}

/** Busca as mensagens anteriores às já carregadas e as põe no começo. */
export function useLoadOlderTeam(convId: string) {
  const qc = useQueryClient();
  return async function loadOlder() {
    const first = qc.getQueryData<TeamPage>(teamKeys.messages(convId))?.messages.find((m) => m.seq !== undefined)?.seq;
    if (first === undefined) return;
    const older = await get<TeamPage>(`/conversations/${convId}/team/messages?before=${first}`);
    qc.setQueryData<TeamPage>(teamKeys.messages(convId), (old) => {
      if (!old) return old;
      const have = new Set(old.messages.map((m) => m.id));
      return { ...old, messages: [...older.messages.filter((m) => !have.has(m.id)), ...old.messages], hasMore: older.hasMore };
    });
  };
}

export function useEditTeam(convId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; text: string; mentions: MentionRef[] }) => patch<TeamMessage>(`/team-thread/messages/${v.id}`, { text: v.text, mentions: v.mentions }),
    onSuccess: (m) => qc.setQueryData<TeamPage>(teamKeys.messages(convId), (old) => upsertTeamMessage(old, m)),
  });
}

export function useDeleteTeam(convId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => del(`/team-thread/messages/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: teamKeys.messages(convId) }),
  });
}

export function useMarkTeamRead(convId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => post<TeamSummary>(`/conversations/${convId}/team/read`),
    onSuccess: (s) => {
      qc.setQueryData<TeamPage>(teamKeys.messages(convId), (old) => old && { ...old, summary: s });
      qc.setQueryData<Map<string, TeamUnread>>(teamKeys.unread, (old) => {
        if (!old?.has(convId)) return old;
        const next = new Map(old);
        next.delete(convId);
        return next;
      });
    },
  });
}

/** Eventos do servidor (ver useRealtime). */
export function applyTeamEvent(qc: QueryClient, ev: { type: string; data: unknown }) {
  const meId = qc.getQueryData<Me | null>(meKey)?.user.id;
  if (!meId) return;
  switch (ev.type) {
    case "team.message.created": {
      const m = ev.data as TeamMessage;
      qc.setQueryData<TeamPage>(teamKeys.messages(m.conversationId), (old) => upsertTeamMessage(old, m));
      if (m.authorId !== meId) {
        const mentionsMe = !!m.mentions?.some((x) => x.id === meId);
        qc.setQueryData<Map<string, TeamUnread>>(teamKeys.unread, (old) => {
          const next = new Map(old ?? []);
          const cur = next.get(m.conversationId);
          next.set(m.conversationId, { conversationId: m.conversationId, unread: (cur?.unread ?? 0) + 1, mentions: (cur?.mentions ?? 0) + (mentionsMe ? 1 : 0) });
          return next;
        });
        // Som: o mesmo ajuste do chat interno (só quando me mencionam, em toda mensagem, ou nunca).
        const mode = getInternalChatSound();
        if (mode === "all" || (mode === "mentions" && mentionsMe)) void playIncomingSound({ id: m.id, conversationId: INTERNAL_SOUND_CONVERSATION, direction: "in", sentAt: m.sentAt });
      }
      break;
    }
    case "team.message.updated": {
      const m = ev.data as TeamMessage;
      qc.setQueryData<TeamPage>(teamKeys.messages(m.conversationId), (old) => upsertTeamMessage(old, m));
      // Apagar ou editar menções muda a conta de quem não escreveu, e o evento não diz quem: o servidor refaz.
      void qc.invalidateQueries({ queryKey: teamKeys.unread });
      break;
    }
    case "team.read": {
      const d = ev.data as { conversationId: string; unread: number; mentions: number };
      qc.setQueryData<Map<string, TeamUnread>>(teamKeys.unread, (old) => {
        const next = new Map(old ?? []);
        if (d.unread > 0) next.set(d.conversationId, { conversationId: d.conversationId, unread: d.unread, mentions: d.mentions });
        else next.delete(d.conversationId);
        return next;
      });
      break;
    }
  }
}
