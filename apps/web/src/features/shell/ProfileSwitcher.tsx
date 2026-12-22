import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Plus, X } from "@/components/icons";
import { Avatar } from "@/components/Avatar";
import { Field } from "@/components/ui";
import { cn } from "@/lib/cn";
import { ApiError, errorMessage } from "@/lib/api";
import { forgetProfileSession, loginWithCode, meKey, switchProfile, useSetMe, type Me } from "@/features/auth/api";
import { CodeInput } from "@/features/auth/CodeInput";
import { forgetProfile, rememberProfile, useProfiles, type Profile } from "@/features/auth/profiles";
import { clearDrafts } from "@/features/conversations/drafts";

const DEMO = import.meta.env.VITE_DEMO === "1";

type Target = { email: string; name: string } | "new" | null;

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * Fileira de perfis no topo do card do usuário (como Netflix/YouTube), para quem divide o computador com colegas.
 * Quem já entrou neste navegador troca com um clique: o servidor guarda a sessão de cada um (cookie httpOnly) e a tela recarrega
 * limpa (conversas, rascunhos e tempo real são da nova pessoa). Só pede o código do autenticador para entrar a primeira vez
 * ou quando a sessão guardada venceu.
 */
export function ProfileSwitcher({ me, onSwitched }: { me: Me; onSwitched?: () => void }) {
  const qc = useQueryClient();
  const setMe = useSetMe();
  const remembered = useProfiles();
  const [target, setTarget] = useState<Target>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Quem está logado vem primeiro, depois os outros do mais recente ao mais antigo.
  const mine = me.user.email.toLowerCase();
  const others = remembered.filter((p) => p.email !== mine).reverse();
  const current: Profile = { email: mine, name: me.user.name, role: me.user.role };

  function pick(next: Target) {
    setTarget((t) => (t === next || (typeof t === "object" && typeof next === "object" && t?.email === next?.email) ? null : next));
    setCode("");
    setError("");
    setEmail("");
  }

  function finish(next: Me) {
    rememberProfile(next.user);
    clearDrafts();
    if (DEMO) {
      // A demonstração vive só na memória da página: recarregar apagaria a sessão.
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] });
      setMe(next);
      setTarget(null);
      setBusy(false);
      onSwitched?.();
    } else {
      window.location.reload();
    }
  }

  async function submit(address: string, value: string) {
    if (busy || value.length !== 6 || !address.trim()) return;
    setBusy(true);
    setError("");
    try {
      finish(await loginWithCode(address.trim(), value));
    } catch (err) {
      setError(errorMessage(err));
      setCode("");
      setBusy(false);
    }
  }

  /** Clique no perfil: troca direto; se não há sessão guardada (primeira vez ou venceu), abre o campo do código. */
  async function quickSwitch(p: { email: string; name: string }) {
    if (busy) return;
    setTarget(null);
    setError("");
    setBusy(true);
    try {
      finish(await switchProfile(p.email));
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.code === "no_profile") {
        pick({ email: p.email, name: p.name });
      } else {
        setTarget({ email: p.email, name: p.name });
        setError(errorMessage(err));
      }
    }
  }

  const address = target === "new" ? email : (target?.email ?? "");

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit(address, code);
  }

  return (
    <div className="border-b border-line px-3 py-3">
      <p className="mb-2 text-[0.6875rem] font-medium text-muted">Perfis neste computador</p>
      <ul className="flex flex-wrap gap-x-2 gap-y-3">
        <li className="w-[3.25rem]">
          <div className="flex flex-col items-center gap-1" title={`${current.name} (você)`}>
            <Avatar name={current.name} size="md" className="ring-2 ring-brand" />
            <span className="w-full truncate text-center text-[0.65625rem] font-semibold leading-3">{firstName(current.name)}</span>
          </div>
        </li>
        {others.map((p) => {
          const active = typeof target === "object" && target?.email === p.email;
          return (
            <li key={p.email} className="group/profile relative w-[3.25rem]">
              <button
                type="button"
                onClick={() => void quickSwitch(p)}
                disabled={busy}
                aria-label={`Trocar para ${p.name}`}
                aria-pressed={active}
                title={`${p.name} · ${p.email}`}
                className="flex w-full flex-col items-center gap-1 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <Avatar name={p.name} size="md" className={cn("transition-transform group-hover/profile:scale-105", active && "ring-2 ring-brand")} />
                <span className="w-full truncate text-center text-[0.65625rem] leading-3 text-muted">{firstName(p.name)}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  forgetProfile(p.email);
                  void forgetProfileSession(p.email).catch(() => undefined);
                  if (active) pick(null);
                }}
                aria-label={`Remover ${p.name} deste computador`}
                title="Remover deste computador"
                className="absolute -right-0.5 -top-1 hidden size-4 items-center justify-center rounded-full border border-line bg-elevated text-muted hover:text-fg focus-visible:flex group-focus-within/profile:flex group-hover/profile:flex"
              >
                <X className="size-2.5" />
              </button>
            </li>
          );
        })}
        <li className="w-[3.25rem]">
          <button
            type="button"
            onClick={() => pick("new")}
            disabled={busy}
            aria-label="Adicionar perfil"
            aria-pressed={target === "new"}
            title="Adicionar perfil"
            className="flex w-full flex-col items-center gap-1 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <span className={cn("flex size-10 items-center justify-center rounded-full border border-dashed border-line text-muted hover:bg-hover hover:text-fg", target === "new" && "border-brand text-fg")}>
              <Plus className="size-4" />
            </span>
            <span className="text-[0.65625rem] leading-3 text-muted">Adicionar</span>
          </button>
        </li>
      </ul>

      {target && (
        <form onSubmit={onSubmit} className="mt-3 flex flex-col gap-2 rounded-lg bg-selected/60 p-2.5" aria-busy={busy}>
          <p className="text-xs">{target === "new" ? "Entrar com outra conta" : <>Entrar como <strong>{target.name}</strong></>}</p>
          {target === "new" && (
            <Field label="E-mail" type="email" autoComplete="username" autoFocus value={email} disabled={busy} onChange={(e) => setEmail(e.target.value)} />
          )}
          <CodeInput
            key={target === "new" ? "new" : target.email}
            value={code}
            autoFocus={target !== "new"}
            disabled={busy}
            onChange={(v) => {
              setCode(v);
              if (v.length === 6) void submit(address, v);
            }}
          />
          <p className="text-[0.6875rem] text-muted">{target === "new" ? "Código do autenticador de quem vai entrar." : `A sessão de ${firstName(target.name)} venceu: digite o código do autenticador dele(a).`}</p>
          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
          {busy && (
            <p className="flex items-center gap-1.5 text-xs text-muted" role="status">
              <LoaderCircle className="size-3.5 animate-spin" /> Trocando de perfil…
            </p>
          )}
        </form>
      )}
    </div>
  );
}
