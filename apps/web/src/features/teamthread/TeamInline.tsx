import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from "react";
import { Image as ImageIcon, Pencil, Reply, SendHorizontal, Trash2, X } from "@/components/icons";
import { Alert, IconButton } from "@/components/ui";
import { RichText } from "@/components/RichText";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { LocalImage } from "@/features/conversations/AttachmentPreview";
import { MentionPopup } from "@/features/conversations/MentionPopup";
import { applyMention, extractMentions, filterPeople, findMentionQuery, mentionListId, mentionOptionId, type MentionPerson } from "@/features/conversations/mentions";
import { isTextField, pastedFiles } from "@/features/conversations/pastedFiles";
import { roleLabel } from "@/features/internal/roles";
import type { Role } from "@/features/auth/api";
import { useDeleteTeam, useEditTeam, useSendTeam, useTeamPeople, type TeamMessage } from "./api";
import { TEAM_IMAGE_ACCEPT, addTeamImages, type TeamImage } from "./images";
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

/** Tamanho da miniatura, reservado antes de a imagem baixar (senão a lista pula). Sem medidas, a imagem decide, dentro do limite. */
function thumbSize(img: { width: number; height: number }) {
  if (!img.width || !img.height) return { maxWidth: "100%", maxHeight: "9rem" };
  const w = img.width / 16;
  const h = img.height / 16;
  return { width: `${w * Math.min(1, 18 / w, 9 / h)}rem`, maxWidth: "100%", aspectRatio: `${img.width} / ${img.height}` };
}

/** Mensagem interna, só da equipe. O âmbar evita confundir com o que foi enviado ao cliente. */
export function TeamBubble({
  m,
  myId,
  moderator,
  showAuthor,
  onReply,
  onEdit,
  onError,
  onOpenImage,
}: {
  m: TeamMessage;
  myId: string;
  moderator: boolean;
  showAuthor: boolean;
  onReply: (m: TeamMessage) => void;
  onEdit: (m: TeamMessage) => void;
  onError: (message: string) => void;
  onOpenImage: (id: string) => void;
}) {
  const mine = m.authorId === myId;
  const del = useDeleteTeam(m.conversationId);
  const [confirm, setConfirm] = useState(false);
  return (
    <div aria-label="Mensagem interna da equipe" className={cn("group flex flex-col", mine ? "items-end" : "items-start")}>
      {showAuthor && (
        <p className="mb-0.5 flex items-center gap-1 px-1 text-[length:calc(0.71875*var(--chat-rem))] text-amber-800 dark:text-amber-300">
          <span className="font-medium">{mine ? "Você" : m.authorName}</span>
          {!mine && <span className="opacity-80">· {roleLabel[m.authorRole as Role]}{!m.authorActive && " (desativado)"}</span>}
        </p>
      )}
      <div className={cn("flex w-full items-center gap-1", mine && "flex-row-reverse")}>
      <div className="relative min-w-0 max-w-[min(85%,36rem)] rounded-2xl border border-amber-400/50 bg-amber-100/90 px-3 py-1.5 text-[length:calc(0.875*var(--chat-rem))] leading-snug text-amber-950 dark:border-amber-400/25 dark:bg-amber-400/15 dark:text-amber-50">
        {m.deleted ? (
          <p className="italic opacity-70">Mensagem interna apagada</p>
        ) : (
          <>
            {m.quoted && (
              <p className="mb-1 truncate rounded border-l-2 border-amber-500/70 bg-amber-500/10 px-2 py-0.5 text-[length:calc(0.71875*var(--chat-rem))] opacity-80">
                {m.quoted.deleted ? "Mensagem apagada" : `${m.quoted.author ?? ""}: ${m.quoted.text || (m.quoted.image ? "Imagem" : "")}`}
              </p>
            )}
            {m.image && (
              <button type="button" aria-label={`Abrir imagem de ${mine ? "você" : m.authorName}`} onClick={() => onOpenImage(m.id)} className="-mx-1.5 my-0.5 block overflow-hidden rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-brand">
                <img src={m.image.url} alt={m.text || "Imagem"} decoding="async" style={thumbSize(m.image)} className="object-cover" />
              </button>
            )}
            <div className="flow-root whitespace-pre-wrap wrap-anywhere">
              <MessageText m={m} myId={myId} />
              <span className="float-right ml-2.5 mt-1 text-[length:calc(0.65625*var(--chat-rem))] leading-none opacity-70">
                {m.editedAt && "editada · "}
                {formatTime(m.sentAt)}
              </span>
            </div>
          </>
        )}
      </div>
      {!m.deleted && (
        <div className="flex shrink-0 items-center text-muted opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
          {confirm ? (
            <button
              type="button"
              autoFocus
              className="rounded-md px-2 py-1 text-xs font-medium text-danger outline-none focus-visible:ring-2 focus-visible:ring-danger"
              onBlur={() => setConfirm(false)}
              onClick={() => {
                setConfirm(false);
                del.mutate(m.id, { onError: (e) => onError(errorMessage(e)) });
              }}
            >
              Confirmar apagar
            </button>
          ) : (
            <>
              <IconButton label="Responder" className="size-7" onClick={() => onReply(m)}>
                <Reply className="size-3.5" />
              </IconButton>
              {mine && (
                <IconButton label="Editar" className="size-7" onClick={() => onEdit(m)}>
                  <Pencil className="size-3.5" />
                </IconButton>
              )}
              {(mine || moderator) && (
                <IconButton label="Apagar" className="size-7" onClick={() => setConfirm(true)}>
                  <Trash2 className="size-3.5" />
                </IconButton>
              )}
            </>
          )}
        </div>
      )}
      </div>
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
  images,
  onImages,
}: {
  conversationId: string;
  replyTo: TeamMessage | null;
  editing: TeamMessage | null;
  onClear: () => void;
  onSent: () => void;
  initialText?: string;
  leading?: React.ReactNode;
  /** Imagens escolhidas e ainda não enviadas (ficam fora daqui para também aceitar as arrastadas para o chat). */
  images: TeamImage[];
  onImages: (images: TeamImage[]) => void;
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
  const picker = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const canSend = !sending && !edit.isPending && (editing ? !!text.trim() || !!editing.image : !!text.trim() || images.length > 0);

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
    if (!canSend) return;
    setError("");
    setSending(true);
    const mentions = extractMentions(body, mentionPeople, picked.current);
    try {
      if (editing) await edit.mutateAsync({ id: editing.id, text: body, mentions });
      else if (!images.length) await send.mutateAsync({ id: crypto.randomUUID(), text: body, replyTo: replyTo?.id, mentions });
      else {
        // Uma mensagem por imagem, em ordem; o texto vai como legenda da primeira. Se uma falhar, ela e as seguintes continuam aqui.
        for (const [i, img] of images.entries()) {
          await send.mutateAsync(i === 0 ? { id: img.id, text: body, replyTo: replyTo?.id, mentions, file: img.file } : { id: img.id, text: "", mentions: [], file: img.file });
          onImages(images.slice(i + 1));
          if (i === 0) {
            setText("");
            onClear();
          }
        }
      }
      setText("");
      picked.current.clear();
      onSent();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  function add(files: File[]) {
    if (editing) return setError("Termine a edição para enviar imagens.");
    if (sending) return;
    const r = addTeamImages(images, files);
    setError(r.problem);
    onImages(r.images);
    field.current?.focus();
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) add(files);
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = pastedFiles(e.clipboardData);
    if (!files.length) return;
    e.preventDefault();
    add(files);
  }

  // Ctrl+V com o foco fora de qualquer campo: a imagem vem para a equipe, que é para quem a pessoa está escrevendo.
  useEffect(() => {
    function onDocPaste(e: globalThis.ClipboardEvent) {
      if (isTextField(e.target) || document.querySelector('[role="dialog"]')) return;
      const files = pastedFiles(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      add(files);
    }
    document.addEventListener("paste", onDocPaste);
    return () => document.removeEventListener("paste", onDocPaste);
  });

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
          <span className="min-w-0 flex-1 truncate">{editing ? "Editando a mensagem interna" : `Respondendo a ${replyTo!.authorName}: ${replyTo!.text || "Imagem"}`}</span>
          <button type="button" aria-label="Cancelar" onClick={() => (setText(editing ? "" : text), onClear())}>
            <X className="size-3.5" />
          </button>
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      <div className="flex items-end gap-2">
      {leading}
      <div className="min-w-0 flex-1 rounded-2xl border border-dashed border-amber-400/70 bg-amber-100 px-2.5 py-2 shadow-lg shadow-black/5 dark:border-amber-400/40 dark:bg-[#3a3118]">
        {images.length > 0 && (
          <ul aria-label="Imagens para enviar" className="mb-1.5 flex gap-2 overflow-x-auto px-1 pt-1.5">
            {images.map((img) => (
              <li key={img.id} className="relative shrink-0">
                <LocalImage file={img.file} alt={img.file.name} className="size-16 rounded-lg object-cover" />
                <button type="button" aria-label={`Remover ${img.file.name}`} disabled={sending} onClick={() => onImages(images.filter((x) => x.id !== img.id))} className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-fg text-panel shadow disabled:opacity-40">
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-1">
        <input ref={picker} type="file" multiple accept={TEAM_IMAGE_ACCEPT} hidden onChange={onFile} />
        {!editing && (
          <IconButton label="Enviar imagem para a equipe" disabled={sending} onClick={() => picker.current?.click()} className="text-amber-700 hover:text-amber-800 dark:text-amber-300">
            <ImageIcon className="size-5" />
          </IconButton>
        )}
        <textarea
          ref={field}
          value={text}
          rows={1}
          maxLength={4000}
          placeholder={images.length ? "Legenda (opcional)…" : "Mensagem interna, o cliente não vê…"}
          readOnly={sending}
          onPaste={onPaste}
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
        <IconButton label={editing ? "Salvar edição" : "Enviar mensagem interna"} disabled={!canSend} onClick={() => void submit()} className="text-amber-700 hover:text-amber-800 dark:text-amber-300">
          <SendHorizontal className="size-4" />
        </IconButton>
        </div>
      </div>
      </div>
    </div>
  );
}
