import { useEffect, useState } from "react";

/** Hora atual, renovada a cada `ms`, para textos como "há 12 min" andarem sem recarregar. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
