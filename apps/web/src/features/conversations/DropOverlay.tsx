import { cn } from "@/lib/cn";

/** Aviso sobre o chat enquanto se arrasta um arquivo. */
export function DropOverlay({ blocked, team = false }: { blocked: string | null; team?: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-app/80 p-6 backdrop-blur-sm">
      <div className={cn("max-w-sm rounded-2xl border-2 border-dashed px-8 py-6 text-center", blocked ? "border-danger/60" : "border-brand")}>
        <p className="text-[0.9375rem] font-semibold">{blocked ? "Não dá para enviar agora" : team ? "Solte para mostrar à equipe" : "Solte para enviar"}</p>
        <p className="mt-1 text-[0.8125rem] text-muted">{blocked ?? (team ? "Só imagens (JPEG, PNG ou WebP). O cliente não recebe." : "Documentos (PDF, Word, Excel…) e fotos. Até 10 arquivos de 25 MB.")}</p>
      </div>
    </div>
  );
}
