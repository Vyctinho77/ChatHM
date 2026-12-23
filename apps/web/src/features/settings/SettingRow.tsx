import type { ReactNode } from "react";
import { InfoTip } from "@/components/InfoTip";
import { cn } from "@/lib/cn";

/** Quadro de um assunto: um título e, dentro, uma linha por ajuste. */
export function SettingsPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-line">
      <h2 className="border-b border-line px-5 py-3.5 text-[0.9375rem] font-semibold">{title}</h2>
      <div className="divide-y divide-line">{children}</div>
    </section>
  );
}

type RowProps = {
  title: string;
  /** Uma frase que explica o ajuste ou mostra o estado dele. */
  hint?: ReactNode;
  /** Explicação longa, atrás do botão "i". */
  info?: ReactNode;
  tone?: "default" | "danger";
  /** Controle à direita (botão, interruptor, seletor). */
  control?: ReactNode;
  /** Conteúdo que precisa da largura toda, abaixo da linha (listas, resultados). */
  children?: ReactNode;
};

/** Um ajuste por linha, sempre igual: nome e explicação à esquerda, controle à direita. */
export function SettingRow({ title, hint, info, tone = "default", control, children }: RowProps) {
  return (
    <div className="px-5 py-4">
      <div className="flex items-center justify-between gap-5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className={cn("text-sm font-medium", tone === "danger" && "text-danger")}>{title}</h3>
            {info && <InfoTip title={title}>{info}</InfoTip>}
          </div>
          {hint && <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted">{hint}</p>}
        </div>
        {control && <div className="shrink-0">{control}</div>}
      </div>
      {/* Só abre espaço quando há algo além de uma janela (<dialog>) fechada. */}
      {children && <div className="grid gap-3 has-[>:not(dialog)]:mt-3">{children}</div>}
    </div>
  );
}

/** Ajuste de liga/desliga: a linha toda é clicável e o estado aparece no interruptor. */
export function SwitchRow({ title, hint, checked, onChange }: { title: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-5 px-5 py-4 transition-colors hover:bg-hover">
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        {hint && <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{hint}</span>}
      </span>
      <span className="relative shrink-0">
        <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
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
