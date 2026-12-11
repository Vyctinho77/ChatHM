import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDown, Lock, MessagesSquare, Reply, SendHorizontal, X } from "lucide-react";
import { Alert, IconButton } from "@/components/ui";
import { Spinner } from "@/components/ui";
import { RichText } from "@/components/RichText";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/api";
import { formatDayDivider, formatTime, sameDay } from "@/lib/format";
import { useMe, canSupervise } from "@/features/auth/api";
import { MentionPopup } from "@/features/conversations/MentionPopup";
import { applyMention, extractMentions, filterPeople, findMentionQuery, mentionListId, mentionOptionId, type MentionPerson } from "@/features/conversations/mentions";
import { roleLabel } from "@/features/internal/roles";
import type { Role } from "@/features/auth/api";
import { useDeleteTeam, useEditTeam, useMarkTeamRead, useSendTeam, useTeamMessages, useTeamPeople, type TeamMessage } from "./api";
import { segments, startsGroup } from "./text";

function MessageText({ m, myId, mine }: { m: TeamMessage; myId: string; mine: boolean }) {
  return (
    <>
      {segments(m.text, m.mentions).map((s, i) =>
        s.mention ? (
          <span key={i} className={cn(mine ? "text-sky-200" : "text-[#027eb5]", s.mention.id === myId ? "font-semibold" : "font-medium")}>
            {s.text}
          </span>
        ) : (
          <RichText key={i} text={s.text} />
        ),
      )}
    </>
  );
}

/**
 * A conversa da equipe deste atendimento: só quem enxerga a conversa participa, o cliente nunca recebe nada daqui.
 * Abre ao lado do chat (como os dados do contato) e fica com o histórico junto da conversa.
 */
export function TeamThreadPanel({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  const { data: me } = useMe();
  const myId = me?.user.id ?? "";
  const moderator = canSupervise(me?.user.role);
  const { data: page, isPending, isError, refetch } = useTeamMessages(conversationId);
  const { data: people } = useTeamPeople(conversationId);
  const send = useSendTeam(conversationId);
  const edit = useEditTeam(conversationId);
  const del = useDeleteTeam(conversationId);
  const { mutate: markRead } = useMarkTeamRead(conversationId);

  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<TeamMessage | null>(null);
  const [editing, setEditing] = useState<TeamMessage | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const picked = useRef(new Map<string, string>());
  const field = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [showJump, setShowJump] = useState(false);

  const messages = page?.messages;
  const lastSeq = page?.summary.lastSeq ?? 0;
  const unread = page?.summary.unread ?? 0;

  // Com a conversa da equipe aberta, o que chegou conta como lido (se a rolagem está no fim).
  useEffect(() => {
    if (unread > 0 && atBottom.current) markRead();
  }, [unread, lastSeq, markRead]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !messages?.length) return;
    if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const mentionPeople: MentionPerson[] = useMemo(() => (people ?? []).map((p) => ({ id: p.id, name: p.name, subtitle: roleLabel[p.role as Role] })), [people]);
  const query = findMentionQuery(text, caret);
  const options = query ? filterPeople(mentionPeople, query.query, myId) : [];
  const mentionOpen = options.length > 0;

  function pick(p: MentionPerson) {
    if (!query) return;
    picked.current.set(p.name, p.id);
    const r = applyMention(text, query.start, caret, p.name);
    setText(r.text);
    setActive(0);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(r.caret, r.caret);
      setCaret(r.caret);
    });
  }

  async function submit() {
    const body = text.trim();
    if (!body || send.isPending || edit.isPending) return;
    setError("");
    const mentions = extractMentions(body, mentionPeople, picked.current);
    try {
      if (editing) await edit.mutateAsync({ id: editing.id, text: body, mentions });
      else await send.mutateAsync({ id: crypto.randomUUID(), text: body, replyTo: replyTo?.id, mentions });
      setText("");
      setReplyTo(null);
      setEditing(null);
      picked.current.clear();
      atBottom.current = true;
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (mentionOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setActive((i) => (i + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(options[Math.min(active, options.length - 1)]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setCaret(0); // fecha a lista sem apagar o texto
        return;
      }
    }
    if (e.key === "Escape" && (editing || replyTo)) {
      setEditing(null);
      setReplyTo(null);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  }

  function startEdit(m: TeamMessage) {
    setEditing(m);
    setReplyTo(null);
    setText(m.text);
    requestAnimationFrame(() => field.current?.focus());
  }

  return (
    <section aria-label="Conversa da equipe" className="flex h-full min-w-0 flex-col bg-panel">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3">
        <MessagesSquare className="size-5 text-muted" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[14.2px] font-semibold leading-tight">Conversa da equipe</p>
          <p className="flex items-center gap-1 truncate text-[11.5px] text-muted">
            <Lock className="size-3" aria-hidden /> Só a equipe vê. O cliente não recebe nada daqui.
          </p>
        </div>
        <IconButton label="Fechar a conversa da equipe" onClick={onClose}>
          <X className="size-5" />
        </IconButton>
      </header>

      <div
        ref={scroller}
        className="relative min-h-0 flex-1 overflow-y-auto px-3 py-3"
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          setShowJump(!atBottom.current);
          if (atBottom.current && unread > 0) markRead();
        }}
      >
        {isPending && (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        )}
        {isError && (
          <Alert>
            Não foi possível carregar.{" "}
            <button type="button" className="underline" onClick={() => void refetch()}>
              Tentar de novo
            </button>
          </Alert>
        )}
        {messages && messages.length === 0 && (
          <p className="mx-auto max-w-[16rem] py-10 text-center text-[13px] text-muted">
            Converse com a equipe sobre este atendimento. Use @ para chamar alguém.
          </p>
        )}
        {messages?.map((m, i) => {
          const prev = messages[i - 1];
          const mine = m.authorId === myId;
          const first = startsGroup(prev, m);
          const newDay = !prev || !sameDay(prev.sentAt, m.sentAt);
          return (
            <div key={m.id}>
              {newDay && <p className="my-3 text-center text-[11.5px] text-muted">{formatDayDivider(m.sentAt)}</p>}
              <div className={cn("group flex flex-col", mine ? "items-end" : "items-start", first ? "mt-2" : "mt-0.5")}>
                {first && !mine && (
                  <p className="mb-0.5 px-1 text-[11.5px] text-muted">
                    <span className="font-medium text-fg">{m.authorName}</span> · {roleLabel[m.authorRole as Role]}
                    {!m.authorActive && " (desativado)"}
                  </p>
                )}
                <div className={cn("relative max-w-[88%] rounded-2xl px-3 py-1.5 text-[13.5px] leading-snug", mine ? "bg-out text-out-fg" : "bg-in text-in-fg")}>
                  {m.deleted ? (
                    <p className="italic text-muted">Mensagem apagada</p>
                  ) : (
                    <>
                      {m.quoted && (
                        <p className={cn("mb-1 truncate rounded border-l-2 px-2 py-0.5 text-[11.5px]", mine ? "border-out-fg/50 bg-black/15 text-out-fg/80" : "border-line bg-black/5 text-muted")}>
                          {m.quoted.deleted ? "Mensagem apagada" : `${m.quoted.author ?? ""}: ${m.quoted.text ?? ""}`}
                        </p>
                      )}
                      <p className="whitespace-pre-wrap break-words">
                        <MessageText m={m} myId={myId} mine={mine} />
                      </p>
                      <p className={cn("mt-0.5 text-right text-[10.5px]", mine ? "text-out-fg/70" : "text-muted")}>
                        {m.editedAt && "editada · "}
                        {formatTime(m.sentAt)}
                      </p>
                    </>
                  )}
                </div>
                {!m.deleted && (
                  <div className="mt-0.5 flex gap-2 px-1 text-[11.5px] text-muted opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                    <button type="button" className="inline-flex items-center gap-1 hover:text-fg" onClick={() => (setReplyTo(m), setEditing(null), field.current?.focus())}>
                      <Reply className="size-3" aria-hidden /> Responder
                    </button>
                    {mine && (
                      <button type="button" className="hover:text-fg" onClick={() => startEdit(m)}>
                        Editar
                      </button>
                    )}
                    {(mine || moderator) &&
                      (confirmDelete === m.id ? (
                        <button
                          type="button"
                          className="font-medium text-danger"
                          onClick={() => {
                            setConfirmDelete(null);
                            del.mutate(m.id, { onError: (e) => setError(errorMessage(e)) });
                          }}
                        >
                          Confirmar apagar
                        </button>
                      ) : (
                        <button type="button" className="hover:text-fg" onClick={() => setConfirmDelete(m.id)} onBlur={() => setConfirmDelete(null)}>
                          Apagar
                        </button>
                      ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {showJump && (
          <button
            type="button"
            aria-label="Ir para as mensagens mais recentes"
            onClick={() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" })}
            className="sticky bottom-1 left-full flex size-8 items-center justify-center rounded-full border border-line bg-panel shadow"
          >
            <ArrowDown className="size-4" />
          </button>
        )}
      </div>

      <div className="relative shrink-0 border-t border-line p-2.5">
        {mentionOpen && <MentionPopup people={options} index={Math.min(active, options.length - 1)} onPick={pick} onHover={setActive} />}
        {(replyTo || editing) && (
          <div className="mb-1.5 flex items-center gap-2 rounded-lg bg-hover px-2.5 py-1 text-[12px]">
            <span className="min-w-0 flex-1 truncate text-muted">{editing ? "Editando a mensagem" : `Respondendo a ${replyTo!.authorName}: ${replyTo!.text}`}</span>
            <button type="button" aria-label="Cancelar" onClick={() => (setReplyTo(null), setEditing(null), setText(editing ? "" : text))}>
              <X className="size-3.5" />
            </button>
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        <div className="flex items-end gap-2">
          <textarea
            ref={field}
            value={text}
            rows={1}
            maxLength={4000}
            placeholder="Mensagem para a equipe…"
            aria-label="Mensagem para a equipe"
            {...(mentionPeople.length ? { role: "combobox", "aria-autocomplete": "list" as const, "aria-expanded": mentionOpen, "aria-controls": mentionOpen ? mentionListId : undefined, "aria-activedescendant": mentionOpen ? mentionOptionId(options[Math.min(active, options.length - 1)]!.id) : undefined } : {})}
            onChange={(e) => {
              setText(e.target.value);
              setCaret(e.target.selectionStart);
              setActive(0);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={onKeyDown}
            className="max-h-36 min-h-9 flex-1 resize-none rounded-xl border border-line bg-bg px-3 py-2 text-[13.5px] outline-none focus:border-accent"
          />
          <IconButton label={editing ? "Salvar edição" : "Enviar para a equipe"} disabled={!text.trim() || send.isPending || edit.isPending} onClick={() => void submit()} className="size-9 bg-accent text-accent-fg hover:bg-accent hover:text-accent-fg">
            <SendHorizontal className="size-4" />
          </IconButton>
        </div>
      </div>
    </section>
  );
}
