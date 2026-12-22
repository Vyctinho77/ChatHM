import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { CircleCheck, TriangleAlert, X } from "lucide-react";
import { IconButton, Spinner } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { setCloseNotice, UNDO_MS, useCloseNotice, type CloseNotice } from "./closeNotice";
import { useConversationActions } from "./store";

/** Aviso "Atendimento encerrado · Desfazer". Fica no AppShell: continua visível ao trocar de tela. */
export function UndoClose() {
  const notice = useCloseNotice();
  useEffect(() => () => setCloseNotice(null), []); // ao sair da conta o aviso não fica para a próxima pessoa
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-24 z-50 flex justify-center">
      {notice && <Toast key={notice.conversation.id} notice={notice} />}
    </div>
  );
}

function Toast({ notice }: { notice: CloseNotice }) {
  const actions = useConversationActions();
  const navigate = useNavigate();
  const [held, setHeld] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const c = notice.conversation;

  // O encerramento pode ser recusado pelo servidor: a conversa volta à lista e o aviso diz o porquê.
  useEffect(() => {
    let alive = true;
    notice.done.catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [notice]);

  // Com o mouse ou o foco em cima, o aviso espera.
  useEffect(() => {
    if (held || busy) return;
    const t = setTimeout(() => setCloseNotice(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [held, busy, error, notice]);

  async function undo() {
    setBusy(true);
    try {
      await notice.done;
      await actions.reopen(c);
      setCloseNotice(null);
      navigate(`/conversas/${c.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="pointer-events-auto flex min-h-11 max-w-md items-center gap-2.5 rounded-xl border border-line bg-panel py-1.5 pl-3.5 pr-1.5 text-[13px] shadow-xl"
    >
      {error ? <TriangleAlert className="size-4 shrink-0 text-danger" aria-hidden /> : <CircleCheck className="size-4 shrink-0 text-brand-ink" aria-hidden />}
      <span className="min-w-0">
        {error || (
          <>
            Atendimento de <span className="font-medium">{c.contact.name}</span> encerrado
          </>
        )}
      </span>
      {!error && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void undo()}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 font-semibold text-brand-ink hover:bg-hover disabled:opacity-60"
        >
          {busy && <Spinner className="size-3.5" />}
          Desfazer
        </button>
      )}
      <IconButton label="Fechar aviso" onClick={() => setCloseNotice(null)}>
        <X className="size-4" />
      </IconButton>
    </div>
  );
}
