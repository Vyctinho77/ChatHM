import { useEffect, useState } from "react";

/** Tempo para ler o aviso antes de ele se recolher. */
export const BRIEF_NOTICE_MS = 4000;

/**
 * Aviso que aparece por alguns segundos e se recolhe sozinho. Volta a aparecer quando `key` muda (outra conversa, outra pessoa
 * atendendo). `hold` segura o aviso aberto enquanto o mouse ou o foco do teclado está nele; ao sair, o tempo recomeça.
 */
export function useBriefNotice(key: string, ms = BRIEF_NOTICE_MS) {
  const [state, setState] = useState({ key, open: true, held: false });
  if (state.key !== key) setState({ key, open: true, held: false });
  const { open, held } = state;
  useEffect(() => {
    if (!open || held) return;
    const t = window.setTimeout(() => setState((s) => ({ ...s, open: false })), ms);
    return () => window.clearTimeout(t);
  }, [key, open, held, ms]);
  return {
    open,
    show: () => setState((s) => ({ ...s, open: true, held: false })),
    hide: () => setState((s) => ({ ...s, open: false, held: false })),
    hold: (value: boolean) => setState((s) => (s.held === value ? s : { ...s, held: value })),
  };
}
