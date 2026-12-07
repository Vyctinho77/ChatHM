import { Navigate, useSearchParams } from "react-router-dom";
import { InfoTip } from "@/components/InfoTip";
import { cn } from "@/lib/cn";
import { DEMO } from "@/lib/env";
import { useMe } from "@/features/auth/api";
import { AiAccessCard, ConnectGuide } from "@/features/mcp/AiAccessCard";
import { McpHelp } from "@/features/mcp/McpHelp";
import { ActivityPanel, RulesPanel } from "@/features/automation/AutomationPage";
import { hubTab, hubTabs, type HubTab } from "./hubTabs";

/** O hub "Agentes de IA": agentes (tokens, perfil, presença), regras, atividade e como conectar. */
export function AgentsPage() {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const admin = me?.user.role === "admin";
  const tabs = hubTabs(admin);
  const tab = hubTab(params.get("aba"), admin);
  const go = (k: HubTab) => setParams(k === "agentes" ? {} : { aba: k }, { replace: true });
  return (
    <div className="h-full overflow-y-auto bg-app">
      <header className="flex items-start justify-between gap-4 border-b border-line px-4 py-4 sm:px-6">
        <div>
          <div className="flex items-center gap-1.5">
            <h1 className="text-xl font-semibold">Agentes de IA</h1>
            <InfoTip title="Agentes de IA">Os assistentes que trabalham no ChatHM: o que cada um pode, as regras que o servidor aplica a cada envio e o que eles fizeram.</InfoTip>
          </div>
          <p className="mt-1 text-sm text-muted">Quem pode o quê, as regras e o que já foi feito.</p>
        </div>
        {me && <McpHelp key={me.user.id} userId={me.user.id} />}
      </header>
      <div className="mx-auto max-w-4xl px-4 sm:px-8">
        <div role="tablist" aria-label="Agentes de IA" className="sticky top-0 z-10 flex gap-2 overflow-x-auto border-b border-line bg-app [scrollbar-width:none] sm:gap-4">
          {tabs.map(([k, label]) => (
            <button key={k} id={`agents-tab-${k}`} role="tab" tabIndex={tab === k ? 0 : -1} aria-controls="agents-panel" aria-selected={tab === k} onClick={() => go(k)}
              onKeyDown={(e) => {
                const i = tabs.findIndex(([key]) => key === k);
                const next = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i + tabs.length - 1) % tabs.length : -1;
                if (next < 0) return;
                e.preventDefault();
                const key = tabs[next]![0];
                go(key);
                document.getElementById(`agents-tab-${key}`)?.focus();
              }}
              className={cn("shrink-0 whitespace-nowrap border-b-2 px-1 py-3 text-[13px] transition-colors", tab === k ? "border-brand font-medium text-fg" : "border-transparent text-muted hover:text-fg")}>
              {label}
            </button>
          ))}
        </div>
        <div id="agents-panel" role="tabpanel" aria-labelledby={`agents-tab-${tab}`} className="py-5">
          {DEMO ? <p className="text-sm text-muted">Indisponível na demonstração.</p> : (
            <>
              {tab === "agentes" && <div className="[&>section]:border-t-0 [&>section]:pt-0"><AiAccessCard /></div>}
              {tab === "regras" && admin && <RulesPanel />}
              {tab === "atividade" && admin && <ActivityPanel />}
              {tab === "conexao" && (
                <div>
                  <h2 className="mb-2 text-sm font-semibold">Conectar um assistente</h2>
                  <p className="mb-3 text-xs text-muted">Crie o token na aba Agentes e use o endereço abaixo. A Grok (xAI) vem primeiro; qualquer cliente MCP com cabeçalho Bearer funciona.</p>
                  <ConnectGuide />
                  <h2 className="mb-2 mt-8 text-sm font-semibold">Como o agente fica sabendo de uma resposta</h2>
                  <p className="text-xs leading-relaxed text-muted">O ChatHM não empurra mensagens para dentro do agente: quem roda o agente chama o ChatHM. Use a ferramenta <code>wait_for_replies</code> em laço (espera até 30 s) ou <code>list_pending_replies</code>; sem endereço público, o script <code>scripts/chathm-listen.mjs</code> chama <code>GET /mcp/replies</code> e executa o seu comando a cada aviso.</p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** /automacao saiu: o Atendimento por IA agora é a aba Regras do hub. */
export function AutomationRedirect() {
  return <Navigate to="/integracoes/mcp?aba=regras" replace />;
}
