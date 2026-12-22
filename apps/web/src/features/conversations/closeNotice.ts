import { useSyncExternalStore } from "react";
import type { Conversation } from "./types";

/** Quanto tempo o "Desfazer" fica na tela (o servidor aceita até 2 minutos). */
export const UNDO_MS = 8_000;

/** Último atendimento encerrado por esta pessoa; `done` termina quando o servidor confirma (ou recusa) o encerramento. */
export type CloseNotice = { conversation: Conversation; done: Promise<void> };

let current: CloseNotice | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function setCloseNotice(notice: CloseNotice | null) {
  current = notice;
  listeners.forEach((l) => l());
}

export const useCloseNotice = () => useSyncExternalStore(subscribe, () => current, () => null);
