import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, FileText, Image, LoaderCircle, MapPin, Mic, Paperclip, Pencil, Reply, SendHorizontal, Smile, Sparkles, Trash2, X } from "@/components/icons";
import { Menu, MenuItem } from "@/components/Menu";
import { IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import { EmojiPicker } from "./Reactions";
import { useVoiceRecorder } from "./useVoiceRecorder";
import { recordingError } from "./voiceCapture";
import { getDraft, setDraft } from "./drafts";
import type { OutgoingDraft } from "./store";
import { hasKeyboard } from "@/lib/hasKeyboard";
import { isTextField, pastedFiles } from "./pastedFiles";
import { AttachmentPreview, type AttachmentSelection } from "./AttachmentPreview";
import { MentionPopup } from "./MentionPopup";
import { useAccentTextarea } from "./useAccentTextarea";
import { SpellBackdrop } from "./SpellCheck";
import { useSpellcheck } from "./useSpellcheck";
import { applyMention, extractMentions, filterPeople, findMentionQuery, mentionListId, mentionOptionId, type MentionPerson, type MentionRef } from "./mentions";


const MAX_FILE = 25 * 1024 * 1024; // padrão do servidor (MAX_ATTACHMENT_MB); a validação real é do backend

/** Forma de onda real (40 barras de 0 a 1) a partir do áudio gravado; aleatória se o navegador não decodificar. */
async function waveformOf(blob: Blob, bars = 40): Promise<number[]> {
  let ctx: AudioContext | undefined;
  try {
    ctx = new AudioContext();
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const data = buf.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / bars));
    const out = Array.from({ length: bars }, (_, i) => {
      let peak = 0;
      for (let j = i * step; j < Math.min(data.length, (i + 1) * step); j++) peak = Math.max(peak, Math.abs(data[j]!));
      return peak;
    });
    const max = Math.max(...out, 0.01);
    return out.map((v) => 0.15 + (v / max) * 0.85);
  } catch {
    return Array.from({ length: bars }, () => 0.25 + Math.random() * 0.75);
  } finally {
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => undefined);
  }
}

export function Composer({
  conversationId,
  disabled,
  disabledReason,
  mediaDisabledReason,
  incoming,
  paused = false,
  onSend,
  reply,
  onCancelReply,
  edit,
  onCancelEdit,
  onSaveEdit,
  mentionPeople,
  myId,
  attachExtras,
  leading,
}: {
  /** Mensagem sendo respondida: aparece como citação acima do campo e vai junto no envio. */
  reply?: { author: string; text: string } | null;
  onCancelReply?: () => void;
  /** Edição de uma mensagem enviada: o campo começa com o texto atual; Enter salva, Esc cancela. */
  edit?: { id: string; text: string } | null;
  onCancelEdit?: () => void;
  onSaveEdit?: (text: string, mentions?: MentionRef[]) => Promise<void>;
  /** Chat interno: quem pode ser mencionado com @ (liga o autocompletar e a lista de quem foi citado no envio). */
  mentionPeople?: MentionPerson[];
  /** Quem está escrevendo (não aparece na lista de menções). */
  myId?: string;
  /** Itens a mais no menu de anexar (o chat interno acrescenta "Conversa de cliente"). */
  attachExtras?: { label: string; icon: React.ReactNode; onClick: () => void }[];
  /** Botão a mais no começo da caixa de texto (o atendimento põe aqui o atalho das mensagens internas da equipe). */
  leading?: React.ReactNode;
  conversationId: string;
  disabled?: boolean;
  disabledReason?: string;
  /** Quando definido, anexos e gravação de áudio ficam desativados com esta explicação. */
  mediaDisabledReason?: string;
  /** Arquivos arrastados do computador para o chat: abrem a prévia de anexos (id muda a cada soltura). */
  incoming?: { id: number; files: File[] } | null;
  /** Escondido porque a pessoa está escrevendo para a equipe: não pega o que for colado fora de um campo (iria para o cliente). */
  paused?: boolean;
  onSend: (d: OutgoingDraft) => void;
}) {
  const [text, setText] = useState(() => (edit ? edit.text : getDraft(conversationId)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [attachments, setAttachments] = useState<AttachmentSelection | null>(null);
  // @menção: posição do cursor, item escolhido na lista, lista dispensada com Esc e quem foi escolhido (nome → id).
  const [caret, setCaret] = useState(0);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const picked = useRef(new Map<string, string>());
  const reducedMotion = useReducedMotion();
  const ta = useRef<HTMLTextAreaElement>(null);
  // Corretor de acentos (preferência em Configurações → Escrita): vale para o texto digitado neste campo.
  const accent = useAccentTextarea({ ref: ta, onValue: (v, caret) => { update(v); setCaret(caret); } });
  const docInput = useRef<HTMLInputElement>(null);
  const imgInput = useRef<HTMLInputElement>(null);
  const hdInput = useRef<HTMLInputElement>(null);

  const recorder = useVoiceRecorder((blob, durationSec) => {
    void waveformOf(blob).then((waveform) =>
      onSend({ kind: "audio", url: URL.createObjectURL(blob), durationSec, waveform, file: blob }),
    );
  }, setError);

  // Auto-altura do campo.
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  // O botão de gravar nasce no mesmo lugar do "Enviar" assim que o texto some. Um toque/clique duplo no Enviar caía nele
  // e abria o microfone: ignora cliques logo depois que ele aparece.
  const micVisible = !attachments && ((!text.trim() && !edit) || recorder.recording);
  const micReadyAt = useRef(0);
  useEffect(() => {
    if (micVisible) micReadyAt.current = performance.now() + 700;
  }, [micVisible]);

  // Sublinhado das palavras que não existem e cartão de sugestões no botão direito.
  const spell = useSpellcheck({
    ref: ta, text, caret,
    onReplace: (start, end, to) => {
      update(text.slice(0, start) + to + text.slice(end));
      const at = start + to.length;
      setCaret(at);
      requestAnimationFrame(() => { ta.current?.focus(); ta.current?.setSelectionRange(at, at); });
    },
  });

  const mentionQuery = mentionPeople ? findMentionQuery(text, caret) : null;
  if (!mentionQuery && dismissedAt !== null) setDismissedAt(null);
  const mentionOptions = mentionQuery && mentionQuery.start !== dismissedAt ? filterPeople(mentionPeople ?? [], mentionQuery.query, myId ?? "") : [];
  const mentionOpen = mentionOptions.length > 0;
  const activeMention = mentionOpen ? Math.min(mentionIdx, mentionOptions.length - 1) : 0;

  function pickMention(p: MentionPerson) {
    if (!mentionQuery) return;
    const next = applyMention(text, mentionQuery.start, caret, p.name);
    picked.current.set(p.name, p.id);
    update(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      ta.current?.focus();
      ta.current?.setSelectionRange(next.caret, next.caret);
    });
  }

  /** Coloca o emoji onde está o cursor (ou no lugar do trecho selecionado) e deixa o cursor depois dele. A cartela continua aberta para escolher mais. */
  function insertEmoji(emoji: string) {
    const el = ta.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    update(text.slice(0, start) + emoji + text.slice(end));
    const at = start + emoji.length;
    setCaret(at);
    requestAnimationFrame(() => ta.current?.setSelectionRange(at, at));
  }

  function update(v: string) {
    setText(v);
    setMentionIdx(0);
    if (!edit) setDraft(conversationId, v); // editar não mexe no rascunho da conversa
  }

  // Ao responder ou editar, o cursor já fica no campo.
  const focusKey = edit?.id ?? (reply ? "reply" : "");
  useEffect(() => {
    if (focusKey) ta.current?.focus();
  }, [focusKey]);

  async function saveEdit() {
    const t = accent.finish(text.trim());
    if (!edit || !t || saving) return;
    if (t === edit.text.trim()) return onCancelEdit?.();
    setSaving(true);
    setError("");
    try {
      await onSaveEdit?.(t, mentionPeople ? extractMentions(t, mentionPeople, picked.current) : undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível editar.");
    } finally {
      setSaving(false);
    }
  }

  function sendText() {
    if (edit) return void saveEdit();
    const t = accent.finish(text.trim());
    if (!t || disabled) return;
    const mentions = mentionPeople ? extractMentions(t, mentionPeople, picked.current) : [];
    onSend({ kind: "text", text: t, ...(mentions.length ? { mentions } : {}) });
    picked.current.clear();
    accent.reset();
    update("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (accent.onKeyDown(e)) return; // Backspace logo depois de uma correção de acento desfaz a correção
    if (mentionOpen && !e.nativeEvent.isComposing) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setMentionIdx((activeMention + (e.key === "ArrowDown" ? 1 : mentionOptions.length - 1)) % mentionOptions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pickMention(mentionOptions[activeMention]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDismissedAt(mentionQuery!.start);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      sendText();
    }
    if (e.key === "Escape") {
      if (edit) onCancelEdit?.();
      else if (reply) onCancelReply?.();
    }
  }

  function sendLocation() {
    if (!("geolocation" in navigator)) return setError("Localização indisponível neste navegador.");
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => onSend({ kind: "location", lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => setError("Não foi possível obter a localização (permissão negada?)."),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  // Arquivos soltos no chat: mesma checagem e mesma prévia de "Anexar".
  const [seenIncoming, setSeenIncoming] = useState(0);
  if (incoming && incoming.id !== seenIncoming) {
    setSeenIncoming(incoming.id);
    if (incoming.files.length > 10) setError("Selecione até 10 arquivos por envio.");
    else if (incoming.files.some((file) => file.size > MAX_FILE)) setError("Cada arquivo pode ter até 25 MB.");
    else {
      setError("");
      setAttachments({ files: incoming.files, kind: "image", hd: false }); // jpeg/png/webp viram foto; o resto vai como documento
    }
  }

  /** Colar aqui abre a prévia de anexos, a menos que anexar esteja bloqueado agora. */
  function filesToStage(data: DataTransfer | null): File[] {
    return disabled || mediaDisabledReason || recorder.recording || edit ? [] : pastedFiles(data);
  }

  function stagePasted(files: File[]): boolean {
    if (!files.length) return false;
    if (files.length > 10) setError("Selecione até 10 arquivos por envio.");
    else if (files.some((file) => file.size > MAX_FILE)) setError("Cada arquivo pode ter até 25 MB.");
    else if (files.some((file) => file.size === 0)) setError("O arquivo colado está vazio.");
    else {
      setError("");
      setAttachments({ files, kind: "image", hd: false });
    }
    return true;
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    if (stagePasted(filesToStage(e.clipboardData))) e.preventDefault();
  }

  // Ctrl+V com o foco fora de qualquer campo (por exemplo, depois de clicar na conversa): cola direto no chat.
  useEffect(() => {
    function onDocPaste(e: globalThis.ClipboardEvent) {
      if (paused || attachments || isTextField(e.target)) return; // com a prévia aberta, quem recebe é ela
      if (document.querySelector('[role="dialog"]')) return;
      if (stagePasted(filesToStage(e.clipboardData))) return void e.preventDefault();
      const txt = e.clipboardData?.getData("text/plain");
      if (txt && ta.current) {
        e.preventDefault();
        update(text + txt);
        ta.current.focus();
      }
    }
    document.addEventListener("paste", onDocPaste);
    return () => document.removeEventListener("paste", onDocPaste);
  });

  function onFile(kind: "document" | "image", hd = false) {
    return (e: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []);
      e.target.value = "";
      if (!files.length) return;
      if (files.length > 10) return setError("Selecione até 10 arquivos por envio.");
      if (files.some(file => file.size > MAX_FILE)) return setError("Cada arquivo pode ter até 25 MB.");
      setError("");
      setAttachments({ files, kind, hd });
    };
  }

  if (disabled) {
    return (
      <div className="flex shrink-0 items-center gap-2 px-3 pb-3 pt-2 sm:px-4">
        {leading}
        <div className="min-w-0 flex-1 rounded-2xl bg-panel px-4 py-3 text-center text-[length:calc(0.78125*var(--chat-rem))] text-muted shadow-sm">{disabledReason}</div>
      </div>
    );
  }

  return (
    <div className="shrink-0 px-3 pb-3 pt-2 sm:px-4">
      {attachments && <AttachmentPreview selection={attachments} onClose={() => { setAttachments(null); if (hasKeyboard()) requestAnimationFrame(() => ta.current?.focus()); }} onSend={onSend} />}
      {error && <p className="px-2 pb-1 text-xs text-danger">{error}</p>}
      <div className="flex items-end gap-2">
      {leading}
      <div className="relative min-w-0 flex-1">
      {mentionOpen && <MentionPopup people={mentionOptions} index={activeMention} onPick={pickMention} onHover={setMentionIdx} />}
      {(reply || edit) && !recorder.recording && (
        <div className="mb-1 flex items-start gap-2 rounded-2xl bg-panel px-3 py-2 shadow-sm">
          <span className="mt-0.5 text-brand-ink [&>svg]:size-4">{edit ? <Pencil /> : <Reply />}</span>
          <div className="min-w-0 flex-1 border-l-4 border-brand pl-2.5">
            <p className="truncate text-[length:calc(0.75*var(--chat-rem))] font-semibold text-brand-ink">{edit ? "Editando mensagem" : `Respondendo a ${reply?.author}`}</p>
            <p className="line-clamp-2 break-words text-[length:calc(0.78125*var(--chat-rem))] text-muted">{edit ? edit.text : reply?.text}</p>
          </div>
          <IconButton label={edit ? "Cancelar edição" : "Cancelar resposta"} onClick={edit ? onCancelEdit : onCancelReply} className="size-7 shrink-0">
            <X className="size-4" />
          </IconButton>
        </div>
      )}
      {recorder.recording ? (
        <div className="flex min-h-14 items-center gap-3 rounded-2xl bg-panel px-3 py-2 shadow-lg shadow-black/5">
          <IconButton label="Descartar gravação" onClick={() => recorder.stop(true)}>
            <Trash2 className="size-5 text-danger" />
          </IconButton>
          <span className="flex items-center gap-2 text-sm">
            <span className="size-2.5 animate-pulse rounded-full bg-danger" />
            Gravando {formatDuration(recorder.elapsed)}
          </span>
          <span aria-hidden="true" className="ml-auto size-8 shrink-0" />
        </div>
      ) : (
        <div className="flex items-end gap-1 rounded-2xl bg-panel px-2.5 py-2 shadow-lg shadow-black/5">
          <Menu
            align="left"
            placement="top"
            // A cartela traz a própria moldura: sem a borda, o fundo e a sombra padrão do menu.
            className="min-w-0 overflow-visible rounded-2xl border-0 bg-transparent p-0 shadow-none"
            trigger={({ toggle }) => (
              <IconButton label="Emojis" onClick={toggle}>
                <Smile className="size-5" />
              </IconButton>
            )}
          >
            {() => <EmojiPicker searchLabel="Pesquisar emoji" onPick={insertEmoji} />}
          </Menu>
          <Menu
            align="left"
            placement="top"
            trigger={({ toggle }) => (
              <IconButton
                label={mediaDisabledReason ?? "Anexar"}
                disabled={!!mediaDisabledReason || !!edit}
                onClick={toggle}
              >
                <Paperclip className="size-5" />
              </IconButton>
            )}
          >
            {(close) => (
              <>
                <MenuItem icon={<FileText />} onClick={() => (docInput.current?.click(), close())}>
                  Documento
                </MenuItem>
                <MenuItem icon={<Image />} onClick={() => (imgInput.current?.click(), close())}>
                  Fotos
                </MenuItem>
                <MenuItem icon={<Sparkles />} onClick={() => (hdInput.current?.click(), close())}>
                  Foto em HD (original)
                </MenuItem>
                <MenuItem icon={<MapPin />} onClick={() => (sendLocation(), close())}>
                  Localização atual
                </MenuItem>
                {attachExtras?.map((x) => (
                  <MenuItem key={x.label} icon={x.icon} onClick={() => (x.onClick(), close())}>
                    {x.label}
                  </MenuItem>
                ))}
              </>
            )}
          </Menu>
          <input ref={docInput} type="file" multiple hidden onChange={onFile("document")} />
          <input ref={imgInput} type="file" multiple accept="image/jpeg,image/png,image/webp" hidden onChange={onFile("image")} />
          <input ref={hdInput} type="file" multiple accept="image/jpeg,image/png,image/webp" hidden onChange={onFile("image", true)} />

          <div className="relative mx-1 min-w-0 flex-1">
          <SpellBackdrop text={text} unknown={spell.unknown} backdrop={spell.backdrop} className="px-2 py-2 text-[length:calc(0.8875*var(--chat-rem))] leading-[calc(1.1875*var(--chat-rem))]" />
          <textarea
            ref={ta}
            rows={1}
            value={text}
            onChange={accent.onChange}
            onKeyDown={onKeyDown}
            onKeyUp={(e) => setCaret(e.currentTarget.selectionStart)}
            onClick={(e) => setCaret(e.currentTarget.selectionStart)}
            onPaste={onPaste}
            {...(mentionPeople ? { role: "combobox", "aria-autocomplete": "list", "aria-expanded": mentionOpen, "aria-controls": mentionOpen ? mentionListId : undefined, "aria-activedescendant": mentionOpen ? mentionOptionId(mentionOptions[activeMention]!.id) : undefined } : {})}
            placeholder="Digite uma mensagem"
            aria-label="Mensagem"
            onScroll={spell.onScroll}
            onContextMenu={spell.onContextMenu}
            {...accent.attrs}
            spellCheck={false} // o sublinhado e o cartão de sugestões são do ChatHM (useSpellcheck); o do navegador ficaria duplicado
            className="relative z-10 block max-h-40 min-h-9 w-full min-w-0 resize-none bg-transparent px-2 py-2 text-[length:calc(0.8875*var(--chat-rem))] leading-[calc(1.1875*var(--chat-rem))] outline-none placeholder:text-muted focus-visible:outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          />
          {spell.card}
          </div>

          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={text.trim() || edit ? "send" : "mic"}
              initial={{ scale: 0.4, opacity: 0, rotate: -30 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              exit={{ scale: 0.4, opacity: 0, rotate: 30 }}
              transition={{ type: "spring", stiffness: 600, damping: 30 }}
              className="inline-flex"
            >
              {text.trim() || edit ? (
                <IconButton label={edit ? "Salvar edição" : "Enviar"} onClick={sendText} disabled={saving || (!!edit && !text.trim())} className="text-brand-ink hover:text-brand-ink">
                  {edit ? <Check className="size-5" /> : <SendHorizontal className="size-5" />}
                </IconButton>
              ) : (
                <span aria-hidden="true" className="size-8" />
              )}
            </motion.span>
          </AnimatePresence>
        </div>
      )}
      {micVisible && (
        <button
          type="button"
          aria-label={recorder.recording ? "Enviar áudio" : mediaDisabledReason ?? (recorder.starting ? "Preparando microfone" : recorder.supported ? "Gravar áudio" : "Gravação de áudio indisponível neste navegador")}
          disabled={!recorder.supported || recorder.starting || !!mediaDisabledReason}
          onClick={() => {
            if (recorder.recording) return recorder.stop();
            if (performance.now() < micReadyAt.current) return;
            setError("");
            void recorder.start().catch((error: unknown) => setError(recordingError(error)));
          }}
          className={cn("group/voice absolute bottom-0 right-0.5 isolate flex size-12 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand", !recorder.recording && "text-muted hover:text-fg disabled:opacity-50")}
        >
          <AnimatePresence>
            {recorder.recording && <motion.span
              key="recording-circle"
              aria-hidden="true"
              initial={{ scale: reducedMotion ? 1 : 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: reducedMotion ? 1 : 0, opacity: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.2, ease: "easeOut" }}
              className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-brand shadow-md"
            />}
          </AnimatePresence>
          <motion.span initial={false} animate={{ scale: recorder.recording ? 1.15 : 1 }} transition={{ duration: reducedMotion ? 0 : 0.18 }} className={cn("pointer-events-none inline-flex", recorder.recording && "text-accent-fg transition-opacity duration-150 group-hover/voice:opacity-0 group-focus-visible/voice:opacity-0 motion-reduce:transition-none")}>
            {recorder.starting ? <LoaderCircle className="size-5 animate-spin" /> : <Mic className="size-5" />}
          </motion.span>
          {recorder.recording && <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex scale-90 items-center justify-center text-accent-fg opacity-0 transition-[opacity,scale] duration-150 group-hover/voice:scale-100 group-hover/voice:opacity-100 group-focus-visible/voice:scale-100 group-focus-visible/voice:opacity-100 motion-reduce:transition-none"><SendHorizontal className="size-5" /></span>}
        </button>
      )}
      </div>
      </div>
    </div>
  );
}
