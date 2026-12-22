import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Lock, Reply, SendHorizontal, X } from "@/components/icons";
import { Alert, IconButton } from "@/components/ui";
import { RichText } from "@/components/RichText";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { MentionPopup } from "@/features/conversations/MentionPopup";
import { applyMention, extractMentions, filterPeople, findMentionQuery, mentionListId, mentionOptionId, type MentionPerson } from "@/features/conversations/mentions";
import { roleLabel } from "@/features/internal/roles";
import type { Role } from "@/features/auth/api";
import { useDeleteTeam, useEditTeam, useSendTeam, useTeamPeople, type TeamMessage } from "./api";
import { segments } from "./text";

function MessageText({ m, myId }: { m: TeamMessage; myId: string }) {
  return (
    <>
      {segments(m.text, m.mentions).map((s, i) =>
        s.mention ? (
          <span key={i} className={cn("text-amber-700 dark:text-amber-300", s.mention.id === myId ? "font-bold" : "font-semibold")}>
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
 * Mensagem interna dentro do histórico do cliente: uma bolha "fantasma" (âmbar, tracejada, com cadeado) que só a equipe vê.
 * O cliente nunca recebe nada disto; a cor diferente evita confundir com o que foi enviado a ele.
 */
export function TeamBubble({
  m,
  myId,
  moderator,
  showAuthor,
  onReply,
  onEdit,
  onError,
}: {
  m: TeamMessage;
  myId: string;
  moderator: boolean;
  showAuthor: boolean;
  onReply: (m: TeamMessage) => void;
  onEdit: (m: TeamMessage) => void;
  onError: (message: string) => void;
}) {
  const mine = m.authorId === myId;
  const del = useDeleteTeam(m.conversationId);
  const [confirm, setConfirm] = useState(false);
  return (
    <div aria-label="Mensagem interna da equipe" className={cn("group flex flex-col", mine ? "items-end" : "items-start")}>
      {showAuthor && (
        <p className="mb-0.5 flex items-center gap-1 px-1 text-[length:calc(0.71875*var(--chat-rem))] text-amber-800 dark:text-amber-300">
          <Lock className="size-3" aria-hidden />
          <span className="font-medium">Interna · {mine ? "você" : m.authorName}</span>
          {!mine && <span className="opacity-80">· {roleLabel[m.authorRole as Role]}{!m.authorActive && " (desativado)"}</span>}
        </p>
      )}
      <div className="relative max-w-[85%] rounded-2xl border border-dashed border-amber-400/70 bg-amber-100/90 px-3 py-1.5 text-[length:calc(0.875*var(--chat-rem))] leading-snug text-amber-950 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-50">
        {m.deleted ? (
          <p className="italic opacity-70">Mensagem interna apagada</p>
        ) : (
          <>
            {m.quoted && (
              <p className="mb-1 truncate rounded border-l-2 border-amber-500/70 bg-amber-500/10 px-2 py-0.5 text-[length:calc(0.71875*var(--chat-rem))] opacity-80">
                {m.quoted.deleted ? "Mensagem apagada" : `${m.quoted.author ?? ""}: ${m.quoted.text ?? ""}`}
              </p>
            )}
            <p className="whitespace-pre-wrap wrap-anywhere">
              <MessageText m={m} myId={myId} />
            </p>
            <p className="mt-0.5 text-right text-[length:calc(0.65625*var(--chat-rem))] opacity-70">
              {m.editedAt && "editada · "}
              {formatTime(m.sentAt)}
            </p>
          </>
        )}
      </div>
      {!m.deleted && (
        <div className="mt-0.5 flex gap-2 px-1 text-[length:calc(0.71875*var(--chat-rem))] text-muted opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          <button type="button" className="inline-flex items-center gap-1 hover:text-fg" onClick={() => onReply(m)}>
            <Reply className="size-3" aria-hidden /> Responder
          </button>
          {mine && (
            <button type="button" className="hover:text-fg" onClick={() => onEdit(m)}>
              Editar
            </button>
          )}
          {(mine || moderator) &&
            (confirm ? (
              <button
                type="button"
                className="font-medium text-danger"
                onClick={() => {
                  setConfirm(false);
                  del.mutate(m.id, { onError: (e) => onError(errorMessage(e)) });
                }}
              >
                Confirmar apagar
              </button>
            ) : (
              <button type="button" className="hover:text-fg" onClick={() => setConfirm(true)} onBlur={() => setConfirm(false)}>
                Apagar
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

/** Campo para escrever a mensagem interna (no lugar do campo do cliente enquanto o destino for "Equipe"). */
export function TeamComposer({
  conversationId,
  replyTo,
  editing,
  onClear,
  onSent,
  initialText = "",
  leading,
}: {
  conversationId: string;
  replyTo: TeamMessage | null;
  editing: TeamMessage | null;
  onClear: () => void;
  onSent: () => void;
  initialText?: string;
  leading?: React.ReactNode;
}) {
  const { data: people } = useTeamPeople(conversationId);
  const send = useSendTeam(conversationId);
  const edit = useEditTeam(conversationId);
  const [text, setText] = useState(initialText);
  const [error, setError] = useState("");
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const picked = useRef(new Map<string, string>());
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    field.current?.focus();
  }, [replyTo, editing]);

  const mentionPeople: MentionPerson[] = useMemo(() => (people ?? []).map((p) => ({ id: p.id, name: p.name, subtitle: roleLabel[p.role as Role] })), [people]);
  const query = findMentionQuery(text, caret);
  const options = query ? filterPeople(mentionPeople, query.query, "") : [];
  const mentionOpen = options.length > 0;
  const idx = Math.min(active, Math.max(options.length - 1, 0));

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
      picked.current.clear();
      onSent();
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
        pick(options[idx]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setCaret(0); // fecha a lista sem apagar o texto
        return;
      }
    }
    if (e.key === "Escape" && (editing || replyTo)) {
      onClear();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  }

  return (
    <div className="relative shrink-0 px-3 pb-3 pt-2 sm:px-4">
      {mentionOpen && <MentionPopup people={options} index={idx} onPick={pick} onHover={setActive} />}
      {(replyTo || editing) && (
        <div className="mb-1 flex items-center gap-2 rounded-2xl bg-amber-100 px-3 py-2 text-[length:calc(0.75*var(--chat-rem))] text-amber-900 dark:bg-amber-400/20 dark:text-amber-100">
          <span className="min-w-0 flex-1 truncate">{editing ? "Editando a mensagem interna" : `Respondendo a ${replyTo!.authorName}: ${replyTo!.text}`}</span>
          <button type="button" aria-label="Cancelar" onClick={() => (setText(editing ? "" : text), onClear())}>
            <X className="size-3.5" />
          </button>
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      <div className="flex items-end gap-2">
      {leading}
      <div className="flex min-w-0 flex-1 items-end gap-1 rounded-2xl border border-dashed border-amber-400/70 bg-amber-100 px-2.5 py-2 shadow-lg shadow-black/5 dark:border-amber-400/40 dark:bg-[#3a3118]">
        <textarea
          ref={field}
          value={text}
          rows={1}
          maxLength={4000}
          placeholder="Mensagem interna — o cliente não vê…"
          aria-label="Mensagem interna para a equipe"
          {...(mentionPeople.length ? { role: "combobox", "aria-autocomplete": "list" as const, "aria-expanded": mentionOpen, "aria-controls": mentionOpen ? mentionListId : undefined, "aria-activedescendant": mentionOpen ? mentionOptionId(options[idx]!.id) : undefined } : {})}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            setActive(0);
            e.target.style.height = "auto";
            e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          className="max-h-36 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-[length:calc(0.8875*var(--chat-rem))] leading-[calc(1.1875*var(--chat-rem))] text-amber-950 outline-none placeholder:text-amber-900/60 dark:text-amber-50 dark:placeholder:text-amber-200/60"
        />
        <IconButton label={editing ? "Salvar edição" : "Enviar mensagem interna"} disabled={!text.trim() || send.isPending || edit.isPending} onClick={() => void submit()} className="text-amber-700 hover:text-amber-800 dark:text-amber-300">
          <SendHorizontal className="size-4" />
        </IconButton>
      </div>
      </div>
    </div>
  );
}
