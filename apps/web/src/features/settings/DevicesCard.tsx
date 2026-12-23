import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Monitor, Smartphone } from "@/components/icons";
import { Alert, Button } from "@/components/ui";
import { del, errorMessage, get, post } from "@/lib/api";
import { SettingRow } from "./SettingRow";
import { deviceLabel, sinceLabel } from "./deviceLabel";

type Device = { id: string; createdAt: string; lastSeenAt: string; ip: string; userAgent: string; current: boolean };

const key = ["auth", "devices"] as const;

/** Meus aparelhos: as sessões abertas da própria pessoa, com "encerrar" em cada uma e "encerrar todos os outros". */
export function DevicesCard() {
  const qc = useQueryClient();
  const { data, error: loadError } = useQuery({ queryKey: key, queryFn: () => get<{ devices: Device[] }>("/auth/devices"), staleTime: 15_000 });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function run(id: string, action: () => Promise<unknown>) {
    setBusy(id);
    setError("");
    try {
      await action();
      await qc.invalidateQueries({ queryKey: key });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  }

  const others = data?.devices.filter((d) => !d.current).length ?? 0;

  return (
    <SettingRow
      title="Meus aparelhos"
      hint="Onde a sua conta está aberta. Se não reconhecer algum, encerre."
      control={
        others > 1 && (
          <Button variant="secondary" loading={busy === "others"} onClick={() => run("others", () => post("/auth/devices/revoke-others"))}>
            Encerrar os outros {others}
          </Button>
        )
      }
    >
      {(error || loadError) && <Alert>{error || errorMessage(loadError)}</Alert>}
      {!data && !loadError && <p className="text-sm text-muted">Carregando…</p>}
      {data && (
        <ul className="flex flex-col divide-y divide-line border-t border-line">
          {data.devices.map((d) => {
            const label = deviceLabel(d.userAgent);
            const Icon = /iPhone|iPad|Android/.test(label) ? Smartphone : Monitor;
            return (
              <li key={d.id} className="flex items-center gap-3 py-3 text-sm last:pb-0">
                <Icon className="size-5 shrink-0 text-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {label}
                    {d.current && <span className="ml-2 rounded-full bg-brand-ink/10 px-2 py-px text-[0.6875rem] font-semibold text-brand-ink">Este aparelho</span>}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {d.current ? "Ativo agora" : `Visto ${sinceLabel(d.lastSeenAt)}`}
                    {d.ip ? ` · ${d.ip}` : ""}
                  </p>
                </div>
                {!d.current && (
                  <Button variant="secondary" loading={busy === d.id} onClick={() => run(d.id, () => del(`/auth/devices/${d.id}`))}>
                    Encerrar
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SettingRow>
  );
}
