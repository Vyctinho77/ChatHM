import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Lock } from "@/components/icons";
import { QuietDivider } from "@/features/conversations/ChatDividers";
import { ImageViewer, type ViewableImage } from "@/features/conversations/ImageViewer";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDayHeading, sameDay } from "@/lib/format";
import { useLoadOlderTeam, useMarkTeamRead, useTeamMessages, useTeamUnreadFor, type TeamMessage } from "./api";
import { TeamBubble } from "./TeamInline";
import { badgeText } from "./text";

const COLLAPSED_KEY = "chathm:team-dock-collapsed";
const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
};

/**
 * Espaço da equipe, preso entre a conversa do cliente e o campo de texto: as mensagens internas têm rolagem própria e
 * continuam à vista por mais que a conversa do cliente ande. Some quando não há mensagens e ninguém está escrevendo para a equipe.
 */
export function TeamDock({
  conversationId,
  myId,
  moderator,
  writing,
  onReply,
  onEdit,
}: {
  conversationId: string;
  myId: string;
  moderator: boolean;
  /** O campo de texto está escrevendo para a equipe: o espaço fica aberto. */
  writing: boolean;
  onReply: (m: TeamMessage) => void;
  onEdit: (m: TeamMessage) => void;
}) {
  const { data: page, isError } = useTeamMessages(conversationId);
  const unread = useTeamUnreadFor(conversationId);
  const { mutate: markRead } = useMarkTeamRead(conversationId);
  const loadOlder = useLoadOlderTeam(conversationId);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [error, setError] = useState("");
  const [viewerId, setViewerId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const olderFrom = useRef(0); // altura antes de carregar as anteriores: mantém na tela o que a pessoa lia

  const messages = page?.messages;
  const open = writing || !collapsed;
  const unreadNow = Math.max(unread?.unread ?? 0, page?.summary.unread ?? 0);
  useEffect(() => {
    if (open && messages && unreadNow > 0) markRead();
  }, [open, messages, unreadNow, markRead]);

  const lastId = messages?.at(-1)?.id;
  const lastMine = messages?.at(-1)?.authorId === myId;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (open && el && (atEnd.current || lastMine)) el.scrollTop = el.scrollHeight;
  }, [open, lastId, lastMine]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && olderFrom.current) el.scrollTop += el.scrollHeight - olderFrom.current;
    olderFrom.current = 0;
  }, [messages?.length]);

  const images = useMemo(
    () =>
      (messages ?? []).flatMap((m) =>
        m.image && !m.deleted
          ? [{ id: m.id, conversationId: m.conversationId, kind: "image", url: m.image.url, caption: m.text, sentAt: m.sentAt, direction: m.authorId === myId ? "out" : "in", authorName: m.authorName } as ViewableImage]
          : [],
      ),
    [messages, myId],
  );

  if (!writing && !messages?.length && !isError) return null;

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    atEnd.current = true; // ao reabrir, mostra as mais recentes
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
    } catch {
      /* sem armazenamento: vale só agora */
    }
  }

  async function older() {
    setLoadingOlder(true);
    setError("");
    try {
      olderFrom.current = scroller.current?.scrollHeight ?? 0;
      await loadOlder();
    } catch (e) {
      olderFrom.current = 0;
      setError(errorMessage(e));
    } finally {
      setLoadingOlder(false);
    }
  }

  const last = messages?.at(-1);
  const badge = open ? "" : badgeText(unreadNow, unread?.mentions ?? 0);
  return (
    <section aria-label="Mensagens internas da equipe" className="shrink-0 border-t border-amber-400/50 bg-[#fdf6e3] dark:border-amber-400/25 dark:bg-[#211d13]">
      <button
        type="button"
        onClick={toggle}
        disabled={writing}
        aria-expanded={open}
        title={writing ? undefined : open ? "Recolher" : "Mostrar as mensagens da equipe"}
        className="flex h-9 w-full items-center gap-2 px-4 text-left text-[length:calc(0.78125*var(--chat-rem))] text-amber-900 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand dark:text-amber-200"
      >
        <Lock className="size-3.5 shrink-0" aria-hidden />
        <span className="shrink-0 font-semibold">Equipe</span>
        <span className="min-w-0 flex-1 truncate opacity-80">
          {open || !last ? "Só a equipe vê" : `${last.authorId === myId ? "Você" : last.authorName}: ${last.deleted ? "mensagem apagada" : last.text || "imagem"}`}
        </span>
        {badge && <span className="min-w-4 rounded-full bg-unread px-1.5 text-center text-[0.6875rem] font-semibold leading-[1.125rem] text-accent-fg">{badge}</span>}
        {!writing && <ChevronDown aria-hidden className={cn("size-4 shrink-0 transition-transform", !open && "rotate-180")} />}
      </button>
      {open && (
        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}
          // Imagem sem medidas conhecidas cresce ao baixar: quem estava no fim continua no fim.
          onLoadCapture={(e) => {
            if (atEnd.current) e.currentTarget.scrollTop = e.currentTarget.scrollHeight;
          }}
          className="flex max-h-[min(16rem,30dvh)] flex-col gap-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3 pb-3 sm:px-4 [overflow-anchor:none]"
        >
          {page?.hasMore && (
            <button type="button" onClick={() => void older()} disabled={loadingOlder} className="mx-auto shrink-0 px-3 py-1 text-xs text-muted hover:text-fg disabled:opacity-60">
              {loadingOlder ? "Carregando…" : "Carregar mensagens anteriores"}
            </button>
          )}
          {messages?.map((m, i) => {
            const prev = messages[i - 1];
            // Só mensagens de hoje: a data é óbvia e ocuparia uma linha.
            const newDay = prev ? !sameDay(prev.sentAt, m.sentAt) : !sameDay(m.sentAt, new Date().toISOString());
            const first = newDay || prev?.authorId !== m.authorId;
            return (
              <Fragment key={m.id}>
                {newDay && <QuietDivider>{formatDayHeading(m.sentAt)}</QuietDivider>}
                <div className={cn("shrink-0", first && !newDay && "mt-1.5")}>
                  <TeamBubble m={m} myId={myId} moderator={moderator} showAuthor={first} onReply={onReply} onEdit={onEdit} onError={setError} onOpenImage={setViewerId} />
                </div>
              </Fragment>
            );
          })}
          {messages?.length === 0 && <p className="py-2 text-center text-[length:calc(0.78125*var(--chat-rem))] text-muted">Combine aqui com a equipe. O cliente não recebe nada deste espaço.</p>}
          {isError && !messages && <p className="py-2 text-center text-xs text-danger">Não foi possível carregar as mensagens da equipe.</p>}
        </div>
      )}
      {error && <p className="px-4 pb-2 text-xs text-danger">{error}</p>}
      {viewerId && <ImageViewer images={images} startId={viewerId} contactName="Equipe" senderName={(m) => (m.direction === "out" ? "Você" : (m.authorName ?? "Equipe"))} onClose={() => setViewerId(null)} />}
    </section>
  );
}
