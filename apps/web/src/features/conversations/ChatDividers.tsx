import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { dayAge, formatDayHeading, type DayAge } from "@/lib/format";

/** Data: o único marcador em destaque na conversa. */
const dayPill = "rounded-lg px-3 py-1 text-[length:calc(0.78125*var(--chat-rem))] font-medium shadow-sm";
/** Fundo da data pela antiguidade: branco na última semana, depois tons suaves (verde, azul, lilás). */
const ageColors: Record<DayAge, string> = {
  week: "bg-day-week text-day-week-fg",
  month: "bg-day-month text-fg",
  quarter: "bg-day-quarter text-fg",
  older: "bg-day-older text-fg",
};
/** Avisos secundários (novo atendimento, hora depois de uma pausa): só texto pequeno e apagado, para não disputar com a data. */
const quiet = "rounded-md bg-chat/70 px-2 py-0.5 text-[length:calc(0.6875*var(--chat-rem))] tabular-nums text-muted";

/** Começo de um dia, com a data por extenso. Se um atendimento começa junto, o aviso vai no mesmo selo, apagado. */
export function DayDivider({ iso, attendance }: { iso: string; attendance?: boolean }) {
  const label = formatDayHeading(iso);
  const age = dayAge(iso);
  return (
    <div data-day={label} data-age={age} className="my-4 flex justify-center">
      <span className={cn(dayPill, ageColors[age])}>
        {label}
        {attendance && <span className="font-normal opacity-80"> · Novo atendimento</span>}
      </span>
    </div>
  );
}

/** Aviso discreto no meio da conversa: novo atendimento no mesmo dia ou a hora depois de uma pausa longa. */
export function QuietDivider({ children }: { children: ReactNode }) {
  return (
    <div className="my-2 flex justify-center">
      <span className={quiet}>{children}</span>
    </div>
  );
}

/** Quanto tempo a data flutuante fica depois que a rolagem para. */
const HIDE_MS = 1500;

/** Ao rolar o histórico, a data do trecho na tela aparece no alto e some quando a rolagem para. No fim da conversa não aparece. */
export function FloatingDay({ scroller }: { scroller: RefObject<HTMLDivElement | null> }) {
  const [label, setLabel] = useState("");
  const [age, setAge] = useState<DayAge>("week");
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
      setAge((current.dataset.age as DayAge | undefined) ?? "week");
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
      <span className={cn(dayPill, ageColors[age])}>{label}</span>
    </div>
  );
}
