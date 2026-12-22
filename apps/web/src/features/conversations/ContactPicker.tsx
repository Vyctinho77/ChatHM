import { useMemo, useState } from "react";
import { Check, Search } from "@/components/icons";
import { Avatar } from "@/components/Avatar";
import { Button, Modal } from "@/components/ui";
import { cn } from "@/lib/cn";
import { digitsOf, matches } from "@/lib/search";
import { useContacts } from "@/features/contacts/api";
import type { SharedContact } from "./types";

const MAX = 20; // limite por mensagem (o servidor confere)

/** Escolher clientes da lista para compartilhar na conversa (um cartão por cliente). */
export function ContactPickerModal({ open, onClose, onSend }: { open: boolean; onClose: () => void; onSend: (list: SharedContact[]) => void }) {
  const { contacts, isPending } = useContacts({ enabled: open });
  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState<string[]>([]);

  const people = useMemo(() => contacts.filter((c) => c.kind !== "group" && digitsOf(c.phone).length >= 8), [contacts]);
  const q = term.trim();
  const shown = (q ? people.filter((c) => matches(`${c.name} ${c.phone} ${c.company ?? ""}`, q)) : people).slice(0, 50);

  function close() {
    setTerm("");
    setPicked([]);
    onClose();
  }
  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX ? p : [...p, id]));
  }
  function submit() {
    const list = picked.flatMap((id) => {
      const c = people.find((x) => x.id === id);
      return c ? [{ name: c.name || c.phone, phones: [c.phone] }] : [];
    });
    if (!list.length) return;
    onSend(list);
    close();
  }

  return (
    <Modal open={open} onClose={close} title="Compartilhar contato">
      <div className="flex flex-col gap-3">
        <label className="flex items-center gap-2 rounded-lg border border-line bg-elevated px-3 py-2 text-sm focus-within:border-muted">
          <Search className="size-4 shrink-0 text-muted" />
          <input
            autoFocus
            aria-label="Buscar cliente"
            placeholder="Nome, empresa ou telefone"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
          />
        </label>
        <ul className="-mx-1 max-h-72 overflow-y-auto" aria-label="Clientes" aria-busy={isPending}>
          {shown.map((c) => {
            const on = picked.includes(c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggle(c.id)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-hover"
                >
                  <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border", on ? "border-accent bg-accent text-accent-fg" : "border-line")}>
                    {on && <Check className="size-3.5" />}
                  </span>
                  <Avatar name={c.name || c.phone} src={c.avatarUrl} size="list" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{c.name || c.phone}</span>
                    <span className="block truncate text-xs text-muted">{c.phone}{c.company ? ` · ${c.company}` : ""}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {!isPending && shown.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted">Nenhum cliente encontrado.</li>}
        </ul>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted">{picked.length === 0 ? "Marque quem deseja enviar" : `${picked.length} selecionado${picked.length > 1 ? "s" : ""}${picked.length >= MAX ? " (máximo)" : ""}`}</span>
          <Button onClick={submit} disabled={picked.length === 0}>
            Enviar
          </Button>
        </div>
      </div>
    </Modal>
  );
}
