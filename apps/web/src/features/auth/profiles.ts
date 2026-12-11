import { useSyncExternalStore } from "react";
import type { Role } from "./api";

/**
 * Perfis lembrados NESTE navegador, para trocar de pessoa sem digitar o e-mail (computador compartilhado).
 * Guarda só nome, e-mail e papel; nunca senha, código ou sessão: entrar continua exigindo o código do autenticador.
 */
export type Profile = { email: string; name: string; role: Role };

const KEY = "chathm:profiles";
export const MAX_PROFILES = 6;

const listeners = new Set<() => void>();
let cache: Profile[] | null = null;

const valid = (p: unknown): p is Profile =>
  !!p && typeof p === "object" && typeof (p as Profile).email === "string" && typeof (p as Profile).name === "string" && ["admin", "manager", "agent"].includes((p as Profile).role);

function read(): Profile[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    cache = Array.isArray(raw) ? raw.filter(valid).slice(0, MAX_PROFILES) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(next: Profile[]) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* sem armazenamento: a lista vale só até recarregar */
  }
  listeners.forEach((l) => l());
}

/** Lembra (ou atualiza) um perfil; o mais recente fica por último e, passando do limite, o mais antigo sai. */
export function rememberProfile(p: Profile) {
  const email = p.email.trim().toLowerCase();
  const cur = read();
  const same = cur.find((x) => x.email === email);
  if (same && same.name === p.name && same.role === p.role) return; // nada mudou: não regrava a cada render
  const next = [...cur.filter((x) => x.email !== email), { email, name: p.name, role: p.role }];
  write(next.slice(-MAX_PROFILES));
}

export function forgetProfile(email: string) {
  write(read().filter((x) => x.email !== email.trim().toLowerCase()));
}

/** Só para testes. */
export function resetProfilesCache() {
  cache = null;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useProfiles(): Profile[] {
  return useSyncExternalStore(subscribe, read, () => []);
}
