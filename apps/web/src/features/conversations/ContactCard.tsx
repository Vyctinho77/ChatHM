import { useState } from "react";
import { useNavigate } from "react-router";
import { ChevronRight, Copy, MessageCircle, UserRound } from "lucide-react";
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

/** Silhueta cinza dos cartões de contato do WhatsApp. */
function Silhouette() {
  return (
    <span aria-hidden="true" className="flex size-12 shrink-0 items-end justify-center overflow-hidden rounded-full bg-black/15 text-black/30 [.bg-out_&]:bg-black/10">
      <UserRound className="size-10 translate-y-1 fill-current" strokeWidth={0} />
    </span>
  );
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
        <Silhouette />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{contactsTitle(list)}</span>
          {!many && list[0]?.phones[0] && <span className="block truncate text-[12px] opacity-70">{list[0].phones[0]}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 opacity-50" />
      </button>
      <div className="flex">{meta}</div>
      <div className="mx-[-0.5rem] mt-1 border-t border-current/20">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn("block w-full rounded-b-md px-2 pb-0.5 pt-2 text-center text-[14px] font-medium hover:underline", m.direction === "out" ? "text-out-fg" : "text-read")}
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
              <span aria-hidden="true" className="flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full bg-elevated text-muted">
                <UserRound className="size-7 translate-y-0.5 fill-current" strokeWidth={0} />
              </span>
              <span className="min-w-0 truncate text-sm font-medium">{c.name}</span>
            </span>
            {c.phones.map((p) => (
              <span key={p} className="ml-[2.875rem] flex items-center gap-1 text-[13px]">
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
