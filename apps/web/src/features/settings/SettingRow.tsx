import type { ReactNode } from "react";
import { InfoTip } from "@/components/InfoTip";
import { cn } from "@/lib/cn";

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

/** Um ajuste por linha, de ponta a ponta: nome e explicação à esquerda, controle à direita. Sem quadros; a linha fina separa. */
export function SettingRow({ title, hint, info, tone = "default", control, children }: RowProps) {
  return (
    <section className="border-t border-line py-4 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className={cn("font-semibold", tone === "danger" && "text-danger")}>{title}</h2>
            {info && <InfoTip title={title}>{info}</InfoTip>}
          </div>
          {hint && <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted">{hint}</p>}
        </div>
        {control && <div className="shrink-0">{control}</div>}
      </div>
      {/* Só abre espaço quando há algo além de uma janela (<dialog>) fechada. */}
      {children && <div className="grid gap-3 has-[>:not(dialog)]:mt-3">{children}</div>}
    </section>
  );
}

/** Ajuste de liga/desliga: a linha toda é clicável e o estado aparece no interruptor. */
export function SwitchRow({ title, hint, checked, onChange }: { title: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-6 border-t border-line py-4">
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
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
