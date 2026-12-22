import { useRef, useState } from "react";
import { ProviderLogo } from "@/components/ProviderLogo";
import { providerLabel } from "@/lib/providers";
import { motion } from "motion/react";
import { Ban, Download, FileText, Image as ImageIcon, LoaderCircle, MapPin, Mic, SmilePlus, Sticker, UserRound } from "@/components/icons";
import { cn } from "@/lib/cn";
import { previewUrl } from "@/lib/media";
import { formatBytes, formatTime } from "@/lib/format";
import { AudioPlayer } from "./AudioPlayer";
import { DocBadge } from "./DocBadge";
import { docKind, docKindLabel, invoiceLabel, isInvoiceXml, officeApp } from "./docKind";
import { receiptDetails } from "./receipts";
import { Highlight } from "@/components/Highlight";
import { MessageText } from "@/components/MessageText";
import { FormattedText } from "@/components/FormattedText";
import { Ticks } from "./Ticks";
import { ContactCard } from "./ContactCard";
import type { Message, Quoted } from "./types";
import { ownsGesture } from "./menuGesture";
import { ReactionChips } from "./Reactions";
import { nextReaction } from "./reactions";

/** Os tipos que esta versão sabe desenhar; os outros (de uma versão mais nova do servidor) ganham um aviso em vez de um balão vazio. */
const KNOWN_KINDS = new Set(["text", "audio", "document", "image", "sticker", "unsupported", "location", "contact", "conversation"]);

/** Corpos com largura própria: a citação, o autor e os avisos se ajustam a eles em vez de alargar o balão e deixar espaço sobrando. */
const FIXED_WIDTH_KINDS = new Set(["audio", "document", "image", "sticker", "location", "contact", "conversation"]);
/** Ocupa a largura que o balão já tem, sem participar do cálculo dela. */
const FIT = "w-0 min-w-full";

function Meta({ m }: { m: Message }) {
  return (
    <span
      className="ml-auto flex shrink-0 items-center gap-1 self-end pl-2.5 text-[length:calc(0.65625*var(--chat-rem))] tabular-nums opacity-70"
      title={m.direction === "out" && !m.noReceipts ? receiptDetails(m) : undefined}
    >
      {m.editedAt && <span className="italic">editada</span>}
      {formatTime(m.sentAt)}
      {m.direction === "out" && !m.noReceipts && <Ticks status={m.status} />}
    </span>
  );
}

const quotedKind: Record<string, { label: string; icon: React.ReactNode }> = {
  sticker: { label: "Figurinha", icon: <Sticker className="size-3.5" /> },
  image: { label: "Foto", icon: <ImageIcon className="size-3.5" /> },
  audio: { label: "Mensagem de voz", icon: <Mic className="size-3.5" /> },
  document: { label: "Documento", icon: <FileText className="size-3.5" /> },
  location: { label: "Localização", icon: <MapPin className="size-3.5" /> },
  contact: { label: "Contato", icon: <UserRound className="size-3.5" /> },
};

/** Prévia da mensagem respondida; clique leva até a original (quando ela está na conversa). */
function QuotedBlock({ q, onJump }: { q: Quoted; onJump?: (id: string) => void }) {
  const kind = quotedKind[q.kind];
  const body = (
    <>
      {/* Cor do texto do balão: contrasta com qualquer cor escolhida em "Aparência do chat". */}
      <span className="block truncate text-[length:calc(0.75*var(--chat-rem))] font-semibold">{q.fromMe ? q.author || "Você" : q.author || "Cliente"}</span>
      <span className="flex items-center gap-1 text-[length:calc(0.78125*var(--chat-rem))] opacity-80">
        {kind && q.kind !== "text" && <span className="shrink-0">{kind.icon}</span>}
        <span className="line-clamp-2 min-w-0 wrap-anywhere"><FormattedText text={q.text || kind?.label || "Mensagem"} /></span>
      </span>
    </>
  );
  const cls = "mb-1 block w-full min-w-0 rounded-md border-l-4 border-brand bg-black/15 px-2 py-1 text-left";
  return q.id && onJump ? (
    <button type="button" aria-label="Ir para a mensagem respondida" onClick={() => onJump(q.id!)} className={cn(cls, "cursor-pointer hover:bg-black/25")}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Hora e status sobre a imagem, quando não há legenda abaixo dela. */
function MetaOverlay({ m }: { m: Message }) {
  return (
    <span
      className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-full bg-black/50 px-1.5 py-0.5 text-[length:calc(0.65625*var(--chat-rem))] tabular-nums text-white"
      title={m.direction === "out" && !m.noReceipts ? receiptDetails(m) : undefined}
    >
      {formatTime(m.sentAt)}
      {m.direction === "out" && !m.noReceipts && <Ticks status={m.status} className="size-3.5" />}
    </span>
  );
}

/** Situação de um documento sem arquivo: histórico antigo (só metadados), limite de espaço, apagado no WhatsApp, bloqueado ou baixando. */
function historicalDocLabel(m: Message) {
  if (m.mediaState === "blocked") return "bloqueado por segurança";
  if (m.mediaState === "retrying") return "pedindo o arquivo ao celular…";
  if (m.mediaState === "expired") return "o arquivo não está mais disponível";
  if (m.historical && m.mediaState === "failed") return "o WhatsApp não tem mais o arquivo";
  if (m.historical && m.mediaState === "skipped") return "histórico · não importado (limite de espaço)";
  if (m.historical) return "arquivo do histórico não importado";
  return m.mediaState === "failed" ? "download falhou" : "baixando…";
}

/** Texto do espaço de uma mídia cujo arquivo ainda não chegou ou não pode ser exibido. */
function mediaStateLabel(m: Message, what: string) {
  if (m.mediaState === "blocked") return `${what} bloqueada por segurança`;
  if (m.mediaState === "retrying") return `${what} · pedindo o arquivo ao celular…`;
  if (m.mediaState === "expired") return `${what} · o arquivo não está mais disponível (nem no celular)`;
  if (m.historical && m.mediaState === "failed") return `${what} do histórico · o WhatsApp não tem mais o arquivo`;
  if (m.historical && m.mediaState === "skipped") return `${what} do histórico · não importado (limite de espaço)`;
  if (m.historical) return `${what} do histórico · arquivo não importado`;
  if (m.mediaState === "failed") return `Não foi possível baixar ${what.toLowerCase() === "imagem" ? "a imagem" : "o arquivo"}`;
  return `${what} recebida · baixando…`;
}

function StickerBody({ m }: { m: Extract<Message, { kind: "sticker" }> }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const unavailable = !m.url || failedUrl === m.url;
  return (
    <div className="flex w-56 max-w-full flex-col gap-1">
      {unavailable ? (
        <div role="status" className="flex aspect-square flex-col items-center justify-center gap-2 rounded-xl bg-panel/80 px-4 text-center text-xs text-muted">
          {!m.url && !m.historical && !m.mediaState ? <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" /> : <Sticker className="size-8" />}
          <span>{failedUrl === m.url && m.url ? "Não foi possível exibir a figurinha" : mediaStateLabel(m, "Figurinha")}</span>
        </div>
      ) : (
        <img src={m.url} alt="Figurinha" draggable={false} onError={() => setFailedUrl(m.url)} className="aspect-square w-full object-contain" />
      )}
      <div className="flex justify-end">
        <span className={cn("flex rounded-full px-2 py-1 shadow-sm", m.direction === "out" ? "bg-out text-out-fg" : "bg-panel text-fg")}>
          <Meta m={m} />
        </span>
      </div>
    </div>
  );
}

/**
 * Como no WhatsApp: a miniatura minúscula (vem junto com a mensagem) aparece desfocada na hora, a versão média carrega só quando o
 * balão chega perto da tela e entra suavemente. O original só é baixado ao abrir a foto.
 */
function ProgressiveImage({ m, alt }: { m: Extract<Message, { kind: "image" }>; alt: string }) {
  const [loaded, setLoaded] = useState(false);
  const ratio = m.width && m.height ? m.width / m.height : undefined;
  return (
    <span className="relative block w-full overflow-hidden bg-black/10 dark:bg-black/25" style={ratio ? { aspectRatio: String(ratio), maxHeight: 320 } : { minHeight: 120, maxHeight: 320 }}>
      {m.thumb && <img src={m.thumb} alt="" aria-hidden="true" draggable={false} className="absolute inset-0 size-full scale-110 object-cover blur-md" />}
      <img
        ref={(el) => { if (el?.complete && el.naturalWidth > 0) setLoaded(true); }}
        src={previewUrl(m.url)}
        alt={alt}
        width={m.width}
        height={m.height}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        className={cn("relative block size-full max-h-80 object-cover transition-opacity duration-200", loaded ? "opacity-100" : "opacity-0")}
      />
    </span>
  );
}

function ImageBody({
  m,
  showAuthor,
  hideCaption,
  onOpen,
  term,
  renderAuthor,
}: {
  m: Extract<Message, { kind: "image" }>;
  showAuthor: boolean;
  /** A legenda aparece no último arquivo da sequência (ver repeatedCaptions.ts). */
  hideCaption?: boolean;
  onOpen?: (id: string) => void;
  term?: string;
  renderAuthor?: (m: Message) => React.ReactNode;
}) {
  const wantsAuthor = m.direction === "in" && m.group && showAuthor;
  const author = wantsAuthor ? (renderAuthor ? renderAuthor(m) : m.authorName ? <p className="mb-0.5 text-[length:calc(0.75*var(--chat-rem))] font-medium opacity-75">{m.authorName}:</p> : null) : null;
  const caption = hideCaption ? undefined : m.caption;
  const hasText = !!caption || !!author;
  return (
    <div className="w-72 max-w-full">
      {/* Imagem de ponta a ponta: o balão só tem uma borda fina em volta. */}
      <div className="relative overflow-hidden rounded-[5px]">
        {m.url ? (
          <button
            type="button"
            onClick={() => (onOpen ? onOpen(m.id) : window.open(m.url, "_blank", "noopener"))}
            aria-label="Abrir imagem"
            data-menu-surface
            className="block w-full cursor-zoom-in"
          >
            <ProgressiveImage m={m} alt={caption ?? "Imagem"} />
          </button>
        ) : (
          <div
            className="flex h-40 w-full flex-col items-center justify-center gap-1.5 bg-black/10 text-[length:calc(0.71875*var(--chat-rem))] opacity-80 dark:bg-black/25"
          >
            <ImageIcon className="size-6" />
            {mediaStateLabel(m, "Imagem")}
          </div>
        )}
        {m.hd && (
          <span className="absolute left-1.5 top-1.5 rounded bg-black/50 px-1 text-[length:calc(0.625*var(--chat-rem))] font-semibold text-white">HD</span>
        )}
        {!hasText && <MetaOverlay m={m} />}
      </div>
      {hasText && (
        // w-0 min-w-full: o texto quebra na largura da imagem em vez de alargar o balão.
        <div className="w-0 min-w-full px-2 pb-1 pt-1.5">
          {author}
          <div className="flex flex-wrap items-end">
            {caption && (
              <p className="whitespace-pre-wrap wrap-anywhere">
                <MessageText text={caption} term={term} />
              </p>
            )}
            <Meta m={m} />
          </div>
        </div>
      )}
    </div>
  );
}

/** Baixa o arquivo com o nome certo: o navegador oferece abrir no Word/Excel/PowerPoint instalados no computador. */
function saveFile(url: string, fileName: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Balão: animado só quando a mensagem é nova; as do histórico são um <div> simples (centenas de componentes animados travavam a abertura). */
function Pop({ animate, children, ...rest }: { animate?: boolean; children: React.ReactNode; style?: React.CSSProperties; className?: string }) {
  if (!animate) return <div {...rest}>{children}</div>;
  return (
    <motion.div initial={{ opacity: 0, y: 14, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 480, damping: 32, mass: 0.8 }} {...rest}>
      {children}
    </motion.div>
  );
}

/** Prévia de um PDF no alto do cartão (o alto da primeira página, feito pelo servidor). Some se o servidor não conseguiu desenhá-la (PDF com senha, quebrado). */
function PdfPreview({ url }: { url: string }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  if (state === "failed") return null;
  return (
    <div className="relative h-[7.25rem] w-full overflow-hidden bg-black/10 dark:bg-white/5">
      <img
        ref={(el) => { if (el?.complete && el.naturalWidth > 0) setState("ready"); }}
        src={previewUrl(url)}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onLoad={() => setState("ready")}
        onError={() => setState("failed")}
        className={cn("size-full object-cover object-top transition-opacity duration-200", state === "ready" ? "opacity-100" : "opacity-0")}
      />
    </div>
  );
}

function pagesLabel(pages?: number) {
  return pages && pages > 0 ? `${pages} ${pages === 1 ? "página" : "páginas"} • ` : "";
}

/**
 * Documento como no WhatsApp: o cartão ocupa o balão quase de ponta a ponta (a borda do balão é fina) e, nos PDFs, a prévia da primeira
 * página fica em cima. Abaixo, o ícone do tipo, o nome (até duas linhas), "N páginas • PDF • tamanho" e o botão de baixar.
 */
function DocumentCard({ m, onOpen, term }: { m: Extract<Message, { kind: "document" }>; onOpen?: (id: string) => void; term?: string }) {
  const fileName = m.fileName || "Documento";
  const kind = docKind(m.fileName, m.mimeType, m.docType);
  const isPdf = kind === "pdf";
  const app = officeApp[kind];
  const ext = m.fileName?.includes(".") ? m.fileName.split(".").pop()!.toUpperCase() : "ARQ";
  // PDF abre no visualizador do app; Word/Excel/PowerPoint baixam e abrem no próprio Office do computador.
  const isCert = kind === "certificate" || kind === "xml"; // sem aplicativo que abra: baixa
  const action = m.url ? (isPdf && onOpen ? () => onOpen(m.id) : app || isCert ? () => saveFile(m.url!, fileName) : null) : null;
  const preview = isPdf && !!m.url && m.url.startsWith("/api/v1/attachments/");
  return (
    <div className="w-72 max-w-full">
      <div
        className={cn(
          "overflow-hidden rounded-[5px] bg-black/10 dark:bg-black/20",
          action && "cursor-pointer hover:bg-black/15 dark:hover:bg-black/30",
        )}
        {...(action && {
          role: "button",
          tabIndex: 0,
          title: isPdf ? "Abrir PDF" : isCert ? "Baixar arquivo" : `Abrir no ${app}`,
          onClick: action,
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              action();
            }
          },
        })}
      >
        {preview && <PdfPreview url={m.url!} />}
        <div className="flex items-start gap-3 p-2.5">
          <DocBadge kind={kind} />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 break-all text-[length:calc(0.8125*var(--chat-rem))] font-medium leading-snug" title={fileName}>
              <Highlight text={fileName} term={term} />
            </p>
            <p className="text-[length:calc(0.6875*var(--chat-rem))] opacity-70">
              {pagesLabel(m.pages)}
              {(m.docType && invoiceLabel[m.docType]) || (kind === "xml" && isInvoiceXml(m.fileName) ? "Nota fiscal (XML)" : docKindLabel(kind, ext))}{m.sizeBytes ? ` • ${formatBytes(m.sizeBytes)}` : ""}
              {!m.url && ` • ${historicalDocLabel(m)}`}
            </p>
          </div>
          {m.url && (
            <a
              href={m.url}
              download={fileName}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Baixar ${fileName}`}
              className="rounded-md p-1 opacity-70 hover:opacity-100"
            >
              <Download className="size-4" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

const TILE = 256;
const ZOOM = 16;
const MAP_W = 288;
const MAP_H = 144;

/** Mapinha como no WhatsApp: usa a miniatura enviada pelo celular; senão monta os blocos do OpenStreetMap (via servidor). */
function LocationMap({ lat, lng, thumb }: { lat: number; lng: number; thumb?: string }) {
  const [failed, setFailed] = useState(false);
  const n = 2 ** ZOOM;
  const fx = ((lng + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const tx = Math.floor(fx);
  const ty = Math.floor(fy);
  const left = MAP_W / 2 - (fx - tx) * TILE;
  const top = MAP_H / 2 - (fy - ty) * TILE;
  return (
    <div className="relative h-36 w-full overflow-hidden bg-[rgb(128_128_128/.18)]">
      {thumb ? (
        <img src={thumb} alt="" className="size-full object-cover" />
      ) : (
        !failed &&
        [-1, 0, 1].flatMap((dy) =>
          [-1, 0, 1].map((dx) => (
            <img
              key={`${dx},${dy}`}
              src={`/api/v1/map-tiles/${ZOOM}/${tx + dx}/${ty + dy}`}
              alt=""
              draggable={false}
              loading="lazy"
              onError={() => setFailed(true)}
              className="absolute max-w-none select-none dark:[filter:invert(1)_hue-rotate(180deg)_brightness(.85)_contrast(.9)]"
              style={{ width: TILE, height: TILE, left: left + dx * TILE, top: top + dy * TILE }}
            />
          )),
        )
      )}
      <MapPin className="absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-full fill-red-500 text-red-700 drop-shadow" />
    </div>
  );
}

function LocationCard({ m }: { m: Extract<Message, { kind: "location" }> }) {
  const href = `https://www.google.com/maps?q=${m.lat},${m.lng}`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Abrir no mapa${m.name ? `: ${m.name}` : ""}`}
      className="block w-72 max-w-full"
    >
      <div className="overflow-hidden rounded-lg">
        <LocationMap lat={m.lat} lng={m.lng} thumb={m.thumb} />
      </div>
      {(m.name || m.address) && (
        <div className="px-0.5 pt-1.5">
          {m.name && <p className="text-[length:calc(0.8125*var(--chat-rem))] font-semibold">{m.name}</p>}
          {m.address && <p className="text-[length:calc(0.75*var(--chat-rem))] opacity-80">{m.address}</p>}
        </div>
      )}
    </a>
  );
}

export function MessageBubble({
  m,
  showAuthor,
  hideCaption,
  startsGroup = false,
  animateIn,
  onOpenImage,
  onOpenPdf,
  term,
  emphasis,
  onMenu,
  onReact,
  onJump,
  contact,
  me,
  renderAuthor,
  renderText,
  renderCard,
}: {
  m: Message;
  /** Como mostrar quem escreveu nas mensagens recebidas de grupo (o chat interno acrescenta o perfil); padrão: só o nome. */
  renderAuthor?: (m: Message) => React.ReactNode;
  /** Como desenhar o texto das mensagens de texto (o chat interno destaca as @menções); padrão: texto com links. */
  renderText?: (m: Extract<Message, { kind: "text" }>) => React.ReactNode;
  /** Corpo do cartão de conversa compartilhada (só existe no chat interno). */
  renderCard?: (m: Extract<Message, { kind: "conversation" }>) => React.ReactNode;
  /** Contato da conversa: a foto dele aparece nos áudios recebidos. */
  contact?: { name: string; avatarUrl?: string };
  /** Nome de quem está usando o ChatHM (áudios enviados sem atendente identificado). */
  me?: string;
  showAuthor: boolean;
  /** Arquivo enviado junto com outros de mesma legenda: o texto aparece só no último (ver repeatedCaptions.ts). */
  hideCaption?: boolean;
  /** A primeira mensagem de cada sequência ganha uma cauda no lado do remetente. */
  startsGroup?: boolean;
  /** Abre o menu de ações com o botão direito (ou, com "react", só a barra de reações, pelo botão ao lado do balão). */
  onMenu?: (m: Message, x: number, y: number, mode?: "react") => void;
  /** Reage à mensagem ("" remove a reação). Sem isto não há reações (chat interno). */
  onReact?: (m: Message, emoji: string) => void;
  /** Vai até a mensagem original de uma resposta. */
  onJump?: (id: string) => void;
  animateIn?: boolean;
  onOpenImage?: (id: string) => void;
  onOpenPdf?: (id: string) => void;
  /** Trecho buscado, destacado no texto. */
  term?: string;
  /** Mensagem em foco (resultado atual da busca ou destino de um link). */
  emphasis?: boolean;
}) {
  const out = m.direction === "out";
  const sticker = m.kind === "sticker" && !m.deleted;
  const fit = FIXED_WIDTH_KINDS.has(m.kind) && FIT;
  // Toque (celular/tablet): clicar e segurar abre o mesmo menu do botão direito.
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const longPressed = useRef(false);
  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  return (
    <div
      className={cn("msg-row group/row flex", out ? "justify-end" : "justify-start")}
      onPointerDown={onMenu ? (e) => {
        if (e.pointerType === "mouse" || ownsGesture(e.target as HTMLElement, "a, button, input, textarea, audio")) return;
        cancelPress();
        longPressed.current = false;
        const { clientX: x, clientY: y } = e;
        press.current = {
          x,
          y,
          timer: window.setTimeout(() => {
            longPressed.current = true;
            press.current = null;
            navigator.vibrate?.(12);
            onMenu(m, x, y);
          }, 450),
        };
      } : undefined}
      onPointerMove={(e) => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) cancelPress(); // virou rolagem
      }}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onPointerLeave={cancelPress}
      onContextMenu={onMenu ? (e) => {
        if (longPressed.current) {
          // O toque longo já abriu o nosso menu: o navegador não mostra o dele.
          e.preventDefault();
          longPressed.current = false;
          return;
        }
        // Links, botões, campos e textos selecionados mantêm o menu do navegador. A imagem é um botão (abre o visualizador), mas
        // também é a mensagem: clicar com o botão direito nela abre o nosso menu, como no resto do balão.
        if (ownsGesture(e.target as HTMLElement, "a, button, input, textarea") || window.getSelection()?.toString()) return;
        e.preventDefault();
        onMenu(m, e.clientX, e.clientY);
      } : undefined}
    >
      <Pop
        // Mensagens novas "brotam" do lado de quem enviou; o histórico é um <div> comum (sem componente animado por balão).
        animate={animateIn}
        style={{ transformOrigin: out ? "100% 100%" : "0% 100%" }}
        // A cauda fica dentro dos limites da camada animada, evitando recorte ao escalar.
        className={cn("relative -mx-2 max-w-[min(29rem,calc(75%+1rem))] px-2", !sticker && "drop-shadow-sm")}
      >
      <div
        className={cn(
          "group/msg relative rounded-lg text-[length:calc(0.8875*var(--chat-rem))] leading-[calc(1.1875*var(--chat-rem))] transition-shadow duration-300",
          sticker ? "p-0" : (m.kind === "image" || m.kind === "document") && !m.deleted ? "p-[3px]" : "px-2.5 py-[5px]",
          !sticker && (startsGroup ? "bubble-with-tail" : out ? "bg-out" : "bg-in"),
          !sticker && startsGroup && (out ? "bubble-with-tail-out" : "bubble-with-tail-in"),
          startsGroup && (out ? "rounded-tr-none" : "rounded-tl-none"),
          // A busca destaca o balão sem alterar o contraste do texto.
          sticker ? "text-fg" : out ? "text-out-fg" : "text-in-fg",
          emphasis && "ring-2 ring-brand-ink ring-offset-2 ring-offset-chat",
          m.status === "failed" && "ring-1 ring-danger",
        )}
      >
        {m.deleted ? (
          <div className="flex flex-wrap items-end">
            <p className="flex items-center gap-1.5 italic opacity-80">
              <Ban className="size-3.5" /> {out && !m.noReceipts ? "Você apagou esta mensagem" : "Esta mensagem foi apagada"}
            </p>
            <Meta m={m} />
          </div>
        ) : (
          <>
        {out && m.automated && (
          <p className={cn("mb-1 flex flex-wrap items-center gap-x-1.5 text-[length:calc(0.75*var(--chat-rem))] font-medium opacity-85", fit, m.kind === "document" && "px-1.5 pt-1")}>
            <ProviderLogo provider={m.aiProvider} title={`Enviado por ${m.aiAgent ? `${m.aiAgent} (${m.aiApp || providerLabel(m.aiProvider)})` : m.aiApp || providerLabel(m.aiProvider)}`} />
            {m.aiAgent || m.aiApp || providerLabel(m.aiProvider)}
            <span className="font-normal opacity-80">{m.aiMode === "attend" ? "· atendimento por IA" : "· envio automático"}</span>
          </p>
        )}
        {m.kind !== "image" && !out && m.group && showAuthor && (renderAuthor ? <div className={cn(fit)}>{renderAuthor(m)}</div> : m.authorName && (
          <p className={cn("mb-0.5 text-[length:calc(0.75*var(--chat-rem))] font-medium opacity-75", fit, m.kind === "document" && "px-1.5 pt-1")}>{m.authorName}</p>
        ))}
        {m.quoted && <div className={cn(fit, m.kind === "image" ? "px-1.5 pt-1.5" : m.kind === "document" && "px-1 pt-1")}><QuotedBlock q={m.quoted} onJump={onJump} /></div>}

        {m.kind === "text" && (
          <div className="flex flex-wrap items-end">
            <p className="whitespace-pre-wrap wrap-anywhere">
                {renderText ? renderText(m) : <MessageText text={m.text} term={term} />}
            </p>
            <Meta m={m} />
          </div>
        )}

        {m.kind === "conversation" && (
          <div className="flex flex-col gap-1 pt-1">
            {renderCard?.(m)}
            {m.caption && <p className="whitespace-pre-wrap wrap-anywhere pt-1"><MessageText text={m.caption} term={term} /></p>}
            <Meta m={m} />
          </div>
        )}

        {m.kind === "audio" && (
          <div className="flex flex-col">
            <AudioPlayer
              id={m.id}
              conversationId={m.conversationId}
              label={contact?.name ?? m.authorName ?? "contato"}
              durationSec={m.durationSec}
              waveform={m.waveform}
              url={m.url}
              outgoing={out}
              playedAt={out ? m.playedAt : undefined}
              avatarName={out ? (m.authorName ?? me ?? "Você") : m.group ? (m.authorName ?? contact?.name ?? "?") : (contact?.name ?? m.authorName ?? "?")}
              avatarSrc={!out && !m.group ? contact?.avatarUrl : undefined}
              group={!out && m.group && !m.authorName}
              metadata={<Meta m={m} />}
            />
          {!m.url && (m.historical || m.mediaState) && <p className={cn(FIT, "mt-1 text-pretty text-[length:calc(0.6875*var(--chat-rem))] leading-[calc(0.875*var(--chat-rem))] opacity-70")}>{mediaStateLabel(m, "Áudio")}</p>}
          </div>
        )}

        {m.kind === "document" && (
          <div className="flex flex-col">
            <DocumentCard m={m} onOpen={onOpenPdf} term={term} />
            {/* w-0 min-w-full: a legenda quebra na largura do cartão em vez de alargar o balão. */}
            {m.caption && !hideCaption && <p className="w-0 min-w-full whitespace-pre-wrap wrap-anywhere px-2 pt-1.5"><MessageText text={m.caption} term={term} /></p>}
            <div className="flex px-1.5 pb-0.5 pt-1">
              <Meta m={m} />
            </div>
          </div>
        )}

        {m.kind === "image" && <ImageBody m={m} showAuthor={showAuthor} hideCaption={hideCaption} onOpen={onOpenImage} term={term} renderAuthor={renderAuthor} />}
        {m.kind === "sticker" && <StickerBody m={m} />}

        {m.kind === "unsupported" && (
          <div className="flex flex-wrap items-end">
            <p className="flex items-center gap-1.5 italic opacity-80">
              <Ban className="size-3.5" /> {m.label} — ainda não exibido no ChatHM
            </p>
            {m.text && <p className="w-full whitespace-pre-wrap wrap-anywhere">{m.text}</p>}
            <Meta m={m} />
          </div>
        )}

        {!KNOWN_KINDS.has(m.kind) && (
          <div className="flex flex-wrap items-end">
            <p className="flex items-center gap-1.5 italic opacity-80">
              <Ban className="size-3.5" /> Mensagem de um tipo novo: atualize a página para ver
            </p>
            <Meta m={m} />
          </div>
        )}

        {m.kind === "contact" && (
          <div className="pt-1">
            <ContactCard m={m} meta={<Meta m={m} />} />
          </div>
        )}

        {m.kind === "location" && (
          <div className="flex flex-col gap-1 pt-1">
            <LocationCard m={m} />
            <Meta m={m} />
          </div>
        )}
          </>
        )}
      </div>
      {!m.deleted && !!m.reactions?.length && (
        <ReactionChips
          reactions={m.reactions}
          onToggle={onReact ? (emoji) => onReact(m, nextReaction(m, emoji)) : undefined}
          // Metade por cima do balão, como no WhatsApp.
          className={cn("relative z-[1] -mt-2 px-2", out ? "justify-end" : "justify-start")}
        />
      )}
      {onMenu && onReact && !m.deleted && m.status !== "pending" && m.status !== "failed" && (
        // Ao passar o mouse: botão ao lado do balão que abre as reações (no toque, o toque longo faz o mesmo).
        <button
          type="button"
          data-menu-surface
          aria-label="Reagir"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onMenu(m, out ? r.left : r.right, r.top, "react");
          }}
          className={cn(
            "absolute top-1.5 hidden size-7 items-center justify-center rounded-full border border-line bg-panel text-muted shadow-sm hover:text-fg focus-visible:flex [@media(hover:hover)]:group-hover/row:flex",
            out ? "-left-6" : "-right-6",
          )}
        >
          <SmilePlus className="size-4" />
        </button>
      )}
      </Pop>
    </div>
  );
}
