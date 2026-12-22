import { RichText } from "./RichText";
import { cn } from "@/lib/cn";
import { splitTitle } from "@/lib/messageTitle";

/**
 * Texto do balão. Se a mensagem abre com uma linha em negrito, ela vira título (um pouco maior, com respiro embaixo) e o corpo fica
 * um tom mais suave, com os outros negritos como subtítulos. Sem título, nada muda.
 */
export function MessageText({ text, term }: { text: string; term?: string }) {
  const split = splitTitle(text);
  if (!split) return <RichText text={text} term={term} />;
  return (
    <>
      <span className={cn("msg-title block", split.spaced ? "mb-2" : "mb-1")}><RichText text={split.title} term={term} /></span>
      <span className="msg-body block"><RichText text={split.body} term={term} /></span>
    </>
  );
}
