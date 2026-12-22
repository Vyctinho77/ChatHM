import { Ban, Image, MapPin, Mic, Sticker, UserRound } from "@/components/icons";
import { DocBadge } from "./DocBadge";
import { docKind } from "./docKind";
import { formatDuration } from "@/lib/format";
import { FormattedText } from "@/components/FormattedText";
import type { Message } from "./types";

/** Resumo de uma mensagem para a lista de conversas. */
export function MessagePreview({ m }: { m: Message }) {
  const icon = "size-3.5 shrink-0";
  // Apagada para todos: o servidor mantém o tipo e esvazia o conteúdo; a lista mostra o aviso, como no chat.
  if (m.deleted) {
    return (
      <>
        <Ban className={icon} /> <span className="truncate italic">{m.direction === "out" && !m.noReceipts ? "Você apagou esta mensagem" : "Esta mensagem foi apagada"}</span>
      </>
    );
  }
  switch (m.kind) {
    case "sticker":
      return <><Sticker className={icon} /> <span className="truncate">Figurinha</span></>;
    case "text":
      return <span className="truncate"><FormattedText text={m.text} /></span>;
    case "audio":
      return (
        <>
          <Mic className={icon} /> <span>{formatDuration(m.durationSec)}</span>
        </>
      );
    case "document":
      return (
        <>
          <DocBadge kind={docKind(m.fileName, m.mimeType)} size="sm" className="rounded-[3px]" /> <span className="truncate">{m.fileName || "Documento"}</span>
        </>
      );
    case "image":
      return (
        <>
          <Image className={icon} /> <span className="truncate"><FormattedText text={m.caption || "Foto"} /></span>
        </>
      );
    case "unsupported":
      return (
        <>
          <Ban className={icon} /> <span className="truncate">{m.label}</span>
        </>
      );
    case "contact": {
      // Apagada para todos: o servidor mantém o tipo e tira o conteúdo (sem `contacts`).
      const list = m.contacts ?? [];
      return (
        <>
          <UserRound className={icon} /> <span className="truncate">{list.length === 1 ? list[0]?.name || "Contato" : list.length > 1 ? `${list.length} contatos` : "Contato"}</span>
        </>
      );
    }
    case "location":
      return (
        <>
          <MapPin className={icon} /> <span className="truncate">{m.name ?? "Localização"}</span>
        </>
      );
  }
}
