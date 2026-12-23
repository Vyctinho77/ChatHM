import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Um ajuste por linha: nome e apoio à esquerda, controle à direita. Quebra para baixo quando a coluna é estreita demais. */
export function SettingRow({ title, hint, children }: { title: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
      <div className="min-w-0">
        <div className="font-medium">{title}</div>
        {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

/** Ajuste de liga/desliga. A linha toda é clicável e o estado aparece no interruptor. */
export function SwitchRow({ title, hint, checked, disabled, onChange }: { title: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={cn("flex items-start justify-between gap-4 text-sm", disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer")}>
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}
      </span>
      <span className="relative mt-0.5 shrink-0">
        <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span
          aria-hidden
          className="block h-5 w-9 rounded-full bg-muted/40 transition-colors peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-panel peer-checked:[&>span]:translate-x-4 motion-reduce:transition-none"
        >
          <span className="absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform motion-reduce:transition-none" />
        </span>
      </span>
    </label>
  );
}
