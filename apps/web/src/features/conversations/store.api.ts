// Implementação real: API REST + atualizações via WebSocket (ver features/realtime).
import { useMemo } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { del, get, isRejection, post, put, patch } from "@/lib/api";
import { withMyReaction } from "./reactions";
import { useMe } from "@/features/auth/api";
import { pendingFiles, type Capabilities } from "./store.types";
import { tagsKey } from "@/features/tags/api";
import type { Conversation, Message, SearchResult, SnoozeScope, TagInfo } from "./types";
import { playSentSound } from "@/lib/sounds";

export const capabilities: Capabilities = {
  send: true,
  tags: true,
  close: true,
  media: true,
};

export const conversationKeys = {
  list: ["conversations"] as const,
  messages: (id: string) => ["conversations", id, "messages"] as const,
};

export function useConversations() {
  return useQuery({
    queryKey: conversationKeys.list,
    queryFn: async () => (await get<{ conversations: Conversation[] }>("/conversations")).conversations,
  });
}

/** Quantas mensagens a conversa baixa de cada vez: as mais recentes ao abrir, e mais antigas só quando a pessoa pede ("carregar mais"). */
export const MESSAGES_PAGE = 50;

/** Há mensagens mais antigas no servidor do que as carregadas? (Guardado à parte para o array de mensagens continuar simples.) */
export const moreKey = (id: string) => ["messages-more", id] as const;

type MessagePage = { messages: Message[]; hasMore: boolean };

/**
 * Busca as mais recentes. Se a conversa já tinha mensagens mais antigas carregadas (por "carregar mais"), elas são mantidas:
 * uma nova busca (voltar à conversa, reconexão) não faz a lista perder o que a pessoa já abriu.
 */
export async function fetchMessages(qc: QueryClient, id: string): Promise<Message[]> {
  const page = await get<MessagePage>(`/conversations/${id}/messages?limit=${MESSAGES_PAGE}`);
  const prior = qc.getQueryData<Message[]>(conversationKeys.messages(id));
  const first = page.messages[0]?.sentAt;
  const older = first && prior ? prior.filter((m) => m.sentAt < first) : [];
  qc.setQueryData<boolean>(moreKey(id), older.length ? (qc.getQueryData<boolean>(moreKey(id)) ?? page.hasMore) : page.hasMore);
  return older.length ? [...older, ...page.messages] : page.messages;
}

export function useMessages(conversationId: string | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: conversationKeys.messages(conversationId ?? ""),
    enabled: !!conversationId,
    gcTime: 30 * 60_000, // conversas já abertas continuam na memória: voltar a elas é instantâneo
    queryFn: () => fetchMessages(qc, conversationId!),
  });
}

export function useHasMoreMessages(conversationId: string | undefined) {
  return useQuery({ queryKey: moreKey(conversationId ?? ""), enabled: false, initialData: false, staleTime: Infinity, queryFn: async () => false }).data;
}

/** Busca no servidor: contatos e o conteúdo de todas as mensagens que a pessoa pode ver. */
export function useMessageSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ["search", term],
    enabled: term.length >= 2,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    queryFn: () => get<SearchResult>(`/search?q=${encodeURIComponent(term)}`),
  });
}

/** Inicia o atendimento de um cliente (da lista de Clientes ou por telefone). */
export function useContactOpener() {
  const qc = useQueryClient();
  return useMemo(() => {
    const add = (c: Conversation) => {
      qc.setQueryData<Conversation[]>(conversationKeys.list, (old) => (old ? [c, ...old.filter((x) => x.id !== c.id)] : old));
      return c;
    };
    return {
      openContact: async (contactId: string) => add(await post<Conversation>(`/contacts/${contactId}/conversation`)),
      openPhone: async (phone: string, name = "") => add(await post<Conversation>("/conversations/open", { phone, name })),
    };
  }, [qc]);
}

export function useConversationActions() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const myId = me?.user.id ?? "";
  const myName = me?.user.name ?? "";

  return useMemo(() => {
    const list = () => qc.getQueryData<Conversation[]>(conversationKeys.list) ?? [];
    const patchConv = (id: string, fn: (c: Conversation) => Conversation) =>
      qc.setQueryData<Conversation[]>(conversationKeys.list, (old) => old?.map((c) => (c.id === id ? fn(c) : c)));
    const resync = () => qc.invalidateQueries({ queryKey: conversationKeys.list });

    const markRead = (id: string) => {
      const c = list().find((x) => x.id === id);
      if (!c || c.unreadCount === 0) return;
      patchConv(id, (x) => ({ ...x, unreadCount: 0 })); // otimista; o servidor confirma via WebSocket
      post(`/conversations/${id}/read`).catch(resync);
    };

    return {
      markRead,
      async snooze(id: string, until: string, scope: SnoozeScope = "all") {
        await post(`/conversations/${id}/snooze`, { until, scope });
        await resync();
      },
      async resume(id: string, scope: SnoozeScope = "all") {
        await post(`/conversations/${id}/resume`, { scope });
        await resync();
      },
      async setAIMuted(id: string, muted: boolean) {
        patchConv(id, (x) => ({ ...x, aiMuted: muted }));
        try {
          await put(`/conversations/${id}/ai-mute`, { muted });
        } catch (e) {
          await resync();
          throw e;
        }
      },
      markAllRead() {
        list()
          .filter((c) => c.unreadCount > 0)
          .forEach((c) => markRead(c.id));
      },
      /** Encerra para todos (padrão) ou só a parte de quem pede; neste caso a conversa segue para quem ficou. */
      async close(id: string, opts?: { scope?: "all" | "me"; passTo?: string; shareReminder?: boolean }) {
        const scope = opts?.scope ?? "all";
        if (scope === "all") patchConv(id, (x) => ({ ...x, status: "closed" }));
        try {
          await post(`/conversations/${id}/close`, { scope, ...(opts?.passTo ? { passTo: opts.passTo } : {}), ...(opts?.shareReminder ? { shareReminder: true } : {}) });
        } catch (e) {
          await resync();
          throw e;
        }
        // Só a lista (exact): a chave dela é prefixo da das mensagens, e quem saiu pode já não enxergar a conversa aberta.
        if (scope === "me") await qc.invalidateQueries({ queryKey: conversationKeys.list, exact: true });
      },
      /** Desfaz um encerramento recente. `before` é a conversa como estava: o adiamento, que o servidor apaga ao encerrar, é refeito. */
      async reopen(before: Conversation) {
        await post(`/conversations/${before.id}/reopen`);
        if (before.snoozedUntil && Date.parse(before.snoozedUntil) > Date.now()) {
          await post(`/conversations/${before.id}/snooze`, { until: before.snoozedUntil, scope: before.snoozedFor ?? "all" }).catch(() => undefined);
        }
        await qc.invalidateQueries({ queryKey: conversationKeys.list, exact: true });
      },
      transfer(id: string, person: { id: string; name: string }, shareReminder = false) {
        patchConv(id, (x) => ({ ...x, status: "in_progress", assignee: { id: person.id, name: person.name } }));
        post(`/conversations/${id}/transfer`, { userId: person.id, ...(shareReminder ? { shareReminder: true } : {}) }).then(resync, resync);
      },
      /** Inclui a pessoa no atendimento (vê e responde sem assumir); se já participa, tira. */
      toggleParticipant(id: string, person: { id: string; name: string }) {
        const c = list().find((x) => x.id === id);
        const included = !!c?.participants?.some((p) => p.id === person.id);
        patchConv(id, (x) => ({ ...x, participants: included ? (x.participants ?? []).filter((p) => p.id !== person.id) : [...(x.participants ?? []), person] }));
        (included ? del(`/conversations/${id}/participants/${person.id}`) : post(`/conversations/${id}/participants`, { userId: person.id })).then(resync, resync);
      },
      /** Aplica a diferença entre as etiquetas atuais e as desejadas. */
      setTags(id: string, names: string[]) {
        const c = list().find((x) => x.id === id);
        if (!c) return;
        const catalog = qc.getQueryData<TagInfo[]>(tagsKey) ?? [];
        const idOf = new Map(catalog.map((t) => [t.name, t.id]));
        const add = names.filter((n) => !c.tags.includes(n) && idOf.has(n));
        const remove = c.tags.filter((n) => !names.includes(n) && idOf.has(n));
        patchConv(id, (x) => ({ ...x, tags: [...names].sort() }));
        Promise.all([
          ...add.map((n) => put<void>(`/conversations/${id}/tags/${idOf.get(n)}`)),
          ...remove.map((n) => del<void>(`/conversations/${id}/tags/${idOf.get(n)}`)),
        ]).catch(resync);
      },
      /** Renomeia o contato; nome vazio volta a seguir o nome do WhatsApp. Falhas voltam para quem chamou. */
      async setName(id: string, name: string) {
        const c = list().find((x) => x.id === id);
        if (!c) return;
        await patch(`/contacts/${c.contact.id}`, { name });
        await Promise.all([qc.invalidateQueries({ queryKey: conversationKeys.list }), qc.invalidateQueries({ queryKey: ["contacts"] })]);
      },
      /** Edita o texto de uma mensagem enviada (até 20 min depois do envio). */
      async editMessage(conversationId: string, messageId: string, text: string) {
        const updated = await patch<Message>(`/messages/${messageId}`, { text });
        qc.setQueryData<Message[]>(conversationKeys.messages(conversationId), (old) => old?.map((m) => (m.id === messageId ? updated : m)));
        void qc.invalidateQueries({ queryKey: conversationKeys.list });
      },
      /** Reage à mensagem com um emoji ("" remove a reação). A tela muda na hora; o servidor confirma (e, se falhar, volta ao que era). */
      async reactToMessage(conversationId: string, messageId: string, emoji: string) {
        const key = conversationKeys.messages(conversationId);
        const before = qc.getQueryData<Message[]>(key);
        qc.setQueryData<Message[]>(key, (old) => old?.map((m) => (m.id === messageId ? { ...m, reactions: withMyReaction(m.reactions, emoji) } : m)));
        try {
          const updated = await put<Message>(`/messages/${messageId}/reaction`, { emoji });
          qc.setQueryData<Message[]>(key, (old) => old?.map((m) => (m.id === messageId ? updated : m)));
        } catch (e) {
          qc.setQueryData<Message[]>(key, before);
          throw e;
        }
      },
      /** "me" esconde só para você; "everyone" apaga no WhatsApp (mensagens do escritório, até 2 dias). */
      async deleteMessage(conversationId: string, messageId: string, scope: "me" | "everyone") {
        await del<void>(`/messages/${messageId}?scope=${scope}`);
        qc.setQueryData<Message[]>(conversationKeys.messages(conversationId), (old) =>
          scope === "me"
            ? old?.filter((m) => m.id !== messageId)
            : old?.map((m) => (m.id === messageId ? ({ id: m.id, conversationId: m.conversationId, direction: m.direction, sentAt: m.sentAt, status: m.status, authorName: m.authorName, kind: "text", text: "", deleted: true } as Message) : m)),
        );
        void qc.invalidateQueries({ queryKey: conversationKeys.list });
      },
      /** Reenvia a mensagem para outras conversas; devolve o resultado de cada uma. */
      async forwardMessage(messageId: string, conversationIds: string[]) {
        const res = await post<{ results: { conversationId: string; ok: boolean; error?: string }[] }>(`/messages/${messageId}/forward`, { conversationIds });
        void qc.invalidateQueries({ queryKey: conversationKeys.list });
        for (const id of conversationIds) void qc.invalidateQueries({ queryKey: conversationKeys.messages(id) });
        return res.results;
      },
      setNote(id: string, note: string) {
        const c = list().find((x) => x.id === id);
        if (!c) return;
        patchConv(id, (x) => ({ ...x, contact: { ...x.contact, note } }));
        patch(`/contacts/${c.contact.id}`, { note }).catch(resync);
      },
      /** Grava o CNPJ/CPF e/ou o id do Asaas do contato. Falha com os erros de campo da API (documento inválido, id fora do formato). */
      async setReferences(id: string, refs: { taxId?: string; asaasId?: string }) {
        const c = list().find((x) => x.id === id);
        if (!c) return;
        await patch(`/contacts/${c.contact.id}`, refs);
        void qc.invalidateQueries({ queryKey: conversationKeys.list });
      },
      /** "Carregar mais": traz as mensagens anteriores às que já estão na tela (só quando a pessoa pede). */
      async loadOlderMessages(id: string) {
        const cur = qc.getQueryData<Message[]>(conversationKeys.messages(id)) ?? [];
        const oldest = cur[0]?.sentAt;
        if (!oldest) return;
        const page = await get<MessagePage>(`/conversations/${id}/messages?limit=${MESSAGES_PAGE}&before=${encodeURIComponent(oldest)}`);
        const have = new Set(cur.map((m) => m.id));
        qc.setQueryData<Message[]>(conversationKeys.messages(id), (old) => [...page.messages.filter((m) => !have.has(m.id)), ...(old ?? cur)]);
        qc.setQueryData<boolean>(moreKey(id), page.hasMore);
      },
      /** Carrega o histórico completo (a busca na conversa e o salto a uma mensagem antiga precisam de tudo). */
      async loadAllMessages(id: string) {
        const all = (await get<MessagePage>(`/conversations/${id}/messages?limit=5000`)).messages;
        qc.setQueryData<Message[]>(conversationKeys.messages(id), all);
        qc.setQueryData<boolean>(moreKey(id), false);
        return all;
      },
      me: { id: myId, name: myName },
    };
  }, [qc, myId, myName]);
}

/**
 * Envio com atualização otimista. O `id` da mensagem é gerado no cliente e vai ao
 * servidor, então repetir a requisição (duplo clique, "tentar de novo") nunca duplica.
 * Responder uma conversa sem responsável a assume — o servidor decide quem vence.
 */
export function useSendMessage(conversationId: string) {
  const qc = useQueryClient();
  const key = conversationKeys.messages(conversationId);
  const replace = (id: string, fn: (m: Message) => Message | null) =>
    qc.setQueryData<Message[]>(key, (old) =>
      old?.flatMap((m) => {
        if (m.id !== id) return [m];
        const next = fn(m);
        return next ? [next] : [];
      }),
    );

  return useMutation({
    mutationFn: async ({ msg }: { msg: Message }) => {
      const path = `/conversations/${conversationId}/messages`;
      switch (msg.kind) {
        case "text":
          return post<Message>(path, { id: msg.id, text: msg.text, replyTo: msg.quoted?.id });
        case "location":
          return post<Message>(path, { id: msg.id, kind: "location", lat: msg.lat, lng: msg.lng, name: msg.name ?? "", address: msg.address ?? "" });
        case "contact":
          return post<Message>(path, { id: msg.id, kind: "contact", contacts: msg.contacts, replyTo: msg.quoted?.id });
        case "image":
        case "audio":
        case "document": {
          // Reenvio depois de recarregar a página: o arquivo volta do armazenamento do servidor.
          const blob = pendingFiles.get(msg.id) ?? (msg.url ? await (await fetch(msg.url, { credentials: "include" })).blob() : undefined);
          if (!blob) throw new Error("Arquivo indisponível para reenviar.");
          const fd = new FormData();
          fd.set("id", msg.id);
          fd.set("kind", msg.kind);
          if (msg.quoted?.id) fd.set("replyTo", msg.quoted.id);
          if (msg.kind !== "audio" && msg.caption) fd.set("text", msg.caption);
          if (msg.kind === "image" && msg.hd) fd.set("hd", "true");
          if (msg.kind === "audio" && msg.waveform) fd.set("waveform", JSON.stringify(msg.waveform));
          fd.set("file", blob, msg.kind === "document" ? msg.fileName : msg.kind === "audio" ? "audio" : "imagem");
          return post<Message>(path, fd);
        }
        default:
          throw new Error("Tipo de mensagem não suportado.");
      }
    },
    onMutate: ({ msg }) => {
      qc.setQueryData<Message[]>(key, (old = []) =>
        old.some((m) => m.id === msg.id)
          ? old.map((m) => (m.id === msg.id ? ({ ...m, status: "pending" } as Message) : m))
          : [...old, msg],
      );
    },
    onSuccess: (server) => {
      void playSentSound(server.id, server.status);
      pendingFiles.delete(server.id);
      replace(server.id, () => server);
      void qc.invalidateQueries({ queryKey: conversationKeys.list });
    },
    onError: (err, { msg }) => {
      if (isRejection(err) && msg.status !== "failed") {
        pendingFiles.delete(msg.id);
        replace(msg.id, () => null); // nunca chegou a existir: remove a bolha
      } else {
        replace(msg.id, (m) => ({ ...m, status: "failed" }) as Message);
      }
      void qc.invalidateQueries({ queryKey: conversationKeys.list });
    },
  });
}
