import { useState } from "react";
import { useNavigate } from "react-router";
import { ChevronRight, Copy, MessageCircle } from "@/components/icons";
import { Avatar } from "@/components/Avatar";
import { Modal } from "@/components/ui";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/api";
import { useContactOpener } from "./store";
import type { Message, SharedContact } from "./types";

type ContactMessage = Extract<Message, { kind: "contact" }>;

/** "Maria" para um cartão; "17 contatos" para vários (igual ao WhatsApp). */
function contactsTitle(list: SharedContact[]): string {
  if (list.length === 1) return list[0]!.name || "Contato";
  return `${list.length} contatos`;
}

/** O cartão dentro do balão: silhueta, título e um botão ("Ver todos" ou "Ver contato") que abre a lista. */
export function ContactCard({ m, meta }: { m: ContactMessage; meta: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const list = m.contacts ?? [];
  const many = list.length > 1;
  return (
    <div className="-mx-1 w-64 max-w-full pt-0.5">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${contactsTitle(list)}: abrir`}
        className="flex w-full items-center gap-2.5 rounded-md px-1 py-1 text-left"
      >
        <Avatar name={many ? contactsTitle(list) : list[0]?.name || "Contato"} group={many} size="md" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[length:calc(0.9375*var(--chat-rem))] font-medium">{contactsTitle(list)}</span>
          {!many && list[0]?.phones[0] && <span className="block truncate text-[length:calc(0.75*var(--chat-rem))] opacity-70">{list[0].phones[0]}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 opacity-50" />
      </button>
      <div className="flex">{meta}</div>
      <div className="mx-[-0.5rem] mt-1 border-t border-current/20">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn("block w-full rounded-b-md px-2 pb-0.5 pt-2 text-center text-[length:calc(0.875*var(--chat-rem))] font-medium hover:underline", m.direction === "out" ? "text-out-fg" : "text-read")}
        >
          {many ? "Ver todos" : "Ver contato"}
        </button>
      </div>
      <ContactListModal open={open} onClose={() => setOpen(false)} list={list} />
    </div>
  );
}

/** Todos os contatos de uma mensagem: copiar o telefone ou abrir uma conversa com ele. */
export function ContactListModal({ open, onClose, list }: { open: boolean; onClose: () => void; list: SharedContact[] }) {
  const navigate = useNavigate();
  const opener = useContactOpener();
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  async function chat(c: SharedContact, phone: string) {
    setBusy(phone);
    setNote("");
    try {
      const conv = await opener.openPhone(phone, c.name);
      onClose();
      navigate(`/conversas/${conv.id}`);
    } catch (e) {
      setNote(errorMessage(e));
    } finally {
      setBusy("");
    }
  }
  async function copy(phone: string) {
    try {
      await navigator.clipboard.writeText(phone);
      setNote("Telefone copiado.");
    } catch {
      setNote("Não foi possível copiar.");
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={contactsTitle(list)}>
      <ul className="-mx-1 max-h-96 divide-y divide-line overflow-y-auto">
        {list.map((c, i) => (
          <li key={`${c.name}:${i}`} className="flex flex-col gap-1 px-1 py-2.5">
            <span className="flex items-center gap-2.5">
              <Avatar name={c.name} size="list" />
              <span className="min-w-0 truncate text-sm font-medium">{c.name}</span>
            </span>
            {c.phones.map((p) => (
              <span key={p} className="ml-[2.875rem] flex items-center gap-1 text-[length:calc(0.8125*var(--chat-rem))]">
                <span className="min-w-0 flex-1 truncate tabular-nums">{p}</span>
                <button type="button" aria-label={`Copiar ${p}`} title="Copiar" onClick={() => void copy(p)} className="rounded-md p-1.5 text-muted hover:bg-hover hover:text-fg">
                  <Copy className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Conversar com ${c.name} (${p})`}
                  title="Conversar"
                  disabled={busy === p}
                  onClick={() => void chat(c, p)}
                  className="rounded-md p-1.5 text-muted hover:bg-hover hover:text-fg disabled:opacity-60"
                >
                  <MessageCircle className="size-4" />
                </button>
              </span>
            ))}
          </li>
        ))}
      </ul>
      {note && <p role="status" className="mt-2 text-xs text-muted">{note}</p>}
    </Modal>
  );
}
