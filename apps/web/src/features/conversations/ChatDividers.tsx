import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { CalendarDays } from "@/components/icons";
import { cn } from "@/lib/cn";
import { formatDayHeading } from "@/lib/format";

const line = <span aria-hidden className="h-px min-w-4 flex-1 bg-fg/20" />;
const pill = "inline-flex flex-wrap items-center justify-center gap-x-1.5 rounded-2xl border bg-panel px-3.5 py-1 text-[0.8125rem] font-semibold text-fg shadow-sm";

/** Começo de um dia: linha de ponta a ponta com a data por extenso. Se um atendimento começa junto, vai no mesmo selo. */
export function DayDivider({ iso, attendance }: { iso: string; attendance?: boolean }) {
  const label = formatDayHeading(iso);
  return (
    <div data-day={label} className="my-5 flex items-center gap-3">
      {line}
      <span className={cn(pill, "border-brand/70")}>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <CalendarDays className="size-4 shrink-0 text-brand-ink" aria-hidden />
          {label}
        </span>
        {/* No celular vai para a linha de baixo, sem o ponto. */}
        {attendance && <span className="whitespace-nowrap text-brand-ink"><span className="hidden sm:inline">· </span>Novo atendimento</span>}
      </span>
      {line}
    </div>
  );
}

/** Novo atendimento no mesmo dia: mesma linha, sem a data. */
export function AttendanceDivider() {
  return (
    <div className="my-4 flex items-center gap-3">
      {line}
      <span className={cn(pill, "border-line text-brand-ink")}>Novo atendimento</span>
      {line}
    </div>
  );
}

/** Pausa longa na conversa: só a hora, discreta, para não disputar com as datas. */
export function PauseDivider({ children }: { children: ReactNode }) {
  return (
    <div className="my-3 flex justify-center">
      <span className="rounded-md bg-elevated px-2.5 py-0.5 text-[0.6875rem] tabular-nums text-fg/75 shadow-sm">{children}</span>
    </div>
  );
}

/** Quanto tempo a data flutuante fica depois que a rolagem para. */
const HIDE_MS = 1500;

/** Ao rolar o histórico, a data do trecho na tela aparece no alto e some quando a rolagem para. No fim da conversa não aparece. */
export function FloatingDay({ scroller }: { scroller: RefObject<HTMLDivElement | null> }) {
  const [label, setLabel] = useState("");
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let timer: number | undefined;
    const onScroll = () => {
      window.clearTimeout(timer);
      const top = el.getBoundingClientRect().top;
      let current: HTMLElement | undefined;
      let covering = false; // um selo de data já está no alto da tela: o flutuante ficaria por cima dele
      for (const d of el.querySelectorAll<HTMLElement>("[data-day]")) {
        const r = d.getBoundingClientRect();
        if (r.top < top + 48 && r.bottom > top) covering = true;
        if (r.bottom > top) break;
        current = d;
      }
      const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
      if (!current || covering || atEnd) return setVisible(false);
      setLabel(current.dataset.day ?? "");
      setVisible(true);
      timer = window.setTimeout(() => setVisible(false), HIDE_MS);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("scroll", onScroll);
    };
  }, [scroller]);
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center transition-opacity duration-200", visible ? "opacity-100" : "opacity-0")}>
      <span className={cn(pill, "border-brand/70 shadow-md")}>
        <CalendarDays className="size-4 shrink-0 text-brand-ink" />
        {label}
      </span>
    </div>
  );
}
