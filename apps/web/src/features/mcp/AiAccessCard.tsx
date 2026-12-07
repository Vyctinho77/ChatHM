import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Copy, KeyRound, LogIn, Plus, Settings2, ShieldCheck, Trash2 } from "lucide-react";
import { Alert, Button, Field, Modal } from "@/components/ui";
import { HeadingWithInfo, InfoTip } from "@/components/InfoTip";
import { api, del, errorMessage, fieldErrors, get, post } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Skeleton } from "@/components/Skeleton";
import { useMe } from "@/features/auth/api";
import { DomainInput } from "./DomainInput";
import type { Lane } from "@/features/automation/lanes";

type AiSettings = { enabled: boolean; maskDocuments: boolean; maskPhones: boolean; allowWrite: boolean; allowSend: boolean; allowAutomation?: boolean; allowAttend?: boolean; showContactPhone?: boolean; maskEmails: boolean; strictPrivacy: boolean; allowOauth: boolean; oauthRedirectHosts: string[] };
type Grant = { id: string; client: string; level: "read" | "write" | "send"; createdAt: string; lastUsedAt?: string; owner?: string };
type AiToken = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  presence?: "respect" | "coexist";
  profile?: { key: string; label: string; summary: string };
  provider?: string;
  expiresAt: string;
  createdAt: string;
  lastUsedAt?: string;
  revoked: boolean;
  expired: boolean;
  owner?: string;
  /** Raia da IA a que o token está preso (só atendente autônomo). Vazio = atendente livre. */
  lane?: string;
};
type Created = { token: string; info: AiToken };

const settingsKey = ["ai", "settings"] as const;
const tokensKey = (all: boolean) => ["ai", "tokens", all] as const;
const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** Interruptor. `hint` é só para o estado atual (curto); a explicação vai em `info` (botão "i"). */
export function Toggle({ checked, onChange, label, hint, info, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; info?: { title?: string; body: ReactNode }; disabled?: boolean }) {
  const hintId = useId();
  const id = useId();
  return (
    <div className={cn("flex items-center justify-between gap-4 py-3", disabled && "opacity-60")}>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <label htmlFor={id} className={cn("text-sm font-medium", disabled ? "cursor-not-allowed" : "cursor-pointer")}>{label}</label>
          {info && <InfoTip title={info.title ?? label}>{info.body}</InfoTip>}
        </div>
        {hint && <span id={hintId} className="mt-0.5 block text-xs text-muted">{hint}</span>}
      </div>
      <label htmlFor={id} className={cn("relative shrink-0", disabled ? "cursor-not-allowed" : "cursor-pointer")}>
        <input id={id} type="checkbox" role="switch" aria-label={label} aria-describedby={hint ? hintId : undefined} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span aria-hidden="true" className="block h-6 w-10 rounded-full bg-muted/30 transition-colors peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-panel peer-checked:[&>span]:translate-x-4 motion-reduce:transition-none">
          <span className="absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none" />
        </span>
      </label>
    </div>
  );
}

export function CopyButton({ text, label = "Copiar" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        } catch {
          /* sem permissão de área de transferência: a pessoa copia à mão */
        }
      }}
    >
      {done ? <Check className="size-4" /> : <Copy className="size-4" />} {done ? "Copiado" : label}
    </Button>
  );
}

const TABS = [
  ["claude-code", "Claude Code"],
  ["claude-desktop", "Claude Desktop"],
  ["grok", "Grok"],
  ["chatgpt", "ChatGPT"],
  ["claude-ai", "claude.ai"],
  ["outros", "Outros / teste"],
] as const;

function Snippet({ text, copyLabel }: { text: string; copyLabel: string }) {
  return (
    <div className="mt-2">
      <pre className="overflow-x-auto rounded-lg bg-elevated p-3 text-xs">{text}</pre>
      <div className="mt-1.5"><CopyButton text={text} label={copyLabel} /></div>
    </div>
  );
}

/** Instruções de conexão por cliente de IA. Com `token`, já vêm preenchidas; sem ele, mostram SEU_TOKEN. */
function ConnectGuide({ token }: { token?: string }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("claude-code");
  const url = `${window.location.origin}/mcp`;
  const t = token ?? "SEU_TOKEN";
  const claude = `claude mcp add --transport http chathm ${url} --header "Authorization: Bearer ${t}"`;
  const desktop = JSON.stringify(
    { mcpServers: { chathm: { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:${AUTH_HEADER}"], env: { AUTH_HEADER: `Bearer ${t}` } } } },
    null,
    2,
  );
  const grok = JSON.stringify({ type: "mcp", server_label: "chathm", server_url: url, authorization: t }, null, 2);
  const curl = `curl -s ${url} \\\n  -H "Authorization: Bearer ${t}" \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;
  return (
    <div className="text-sm">
      <div role="tablist" aria-label="Cliente de IA" className="flex flex-wrap gap-1">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn("rounded-lg px-2.5 py-1 text-xs transition-colors", tab === key ? "bg-selected font-semibold text-brand-ink" : "text-muted hover:bg-hover hover:text-fg")}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-2">
        {tab === "claude-code" && (
          <>
            <p className="text-xs text-muted">Rode no terminal. Os prompts prontos aparecem como comandos, ex.: <code>/mcp__chathm__resumir_atendimento</code>.</p>
            <Snippet text={claude} copyLabel="Copiar comando" />
          </>
        )}
        {tab === "claude-desktop" && (
          <>
            <p className="text-xs text-muted">Edite o arquivo de configuração do Claude Desktop (Settings → Developer → Edit Config). Precisa do Node.js instalado; usa a ponte <code>mcp-remote</code>. Reinicie o aplicativo depois.</p>
            <Snippet text={desktop} copyLabel="Copiar configuração" />
          </>
        )}
        {tab === "grok" && (
          <>
            <p className="text-xs text-muted">Coloque em <code>tools</code> da requisição à API da xAI (Responses API). Use <code>allowed_tools</code> para limitar o que o modelo enxerga.</p>
            <Snippet text={grok} copyLabel="Copiar configuração" />
          </>
        )}
        {tab === "chatgpt" && (
          <div className="text-xs text-muted">
            <p>O ChatGPT conecta por login (OAuth), sem token. Um administrador precisa ligar <strong>“Permitir conectar aplicativos por login”</strong> acima.</p>
            <ol className="mt-2 list-decimal pl-5">
              <li>No ChatGPT, abra Configurações → Conectores (modo desenvolvedor) e crie um conector personalizado.</li>
              <li>Em URL do servidor MCP, use <code>{url}</code> e escolha autenticação <strong>OAuth</strong>.</li>
              <li>Conecte: o ChatGPT abre o ChatHM, você entra (com o autenticador) e escolhe o que ele pode fazer.</li>
            </ol>
            <p className="mt-2">Os nomes e a disponibilidade desses menus variam conforme o plano e o administrador do seu espaço no ChatGPT; confira a ajuda da OpenAI.</p>
          </div>
        )}
        {tab === "claude-ai" && (
          <div className="text-xs text-muted">
            <p>O claude.ai também conecta por login (OAuth). Mesmo requisito: o administrador liga a conexão por login acima.</p>
            <ol className="mt-2 list-decimal pl-5">
              <li>No claude.ai, abra Configurações → Conectores e adicione um conector personalizado.</li>
              <li>Use o endereço <code>{url}</code> e conclua o login no ChatHM.</li>
            </ol>
            <p className="mt-2">A disponibilidade depende do seu plano; confira a ajuda da Anthropic.</p>
          </div>
        )}
        {tab === "outros" && (
          <>
            <p className="text-xs text-muted">Qualquer cliente MCP que aceite Streamable HTTP com cabeçalho Bearer. Para testar a conexão pelo terminal:</p>
            <Snippet text={curl} copyLabel="Copiar teste" />
          </>
        )}
      </div>
      <div className="mt-4 rounded-lg bg-elevated p-3 text-xs text-muted">
        <p className="font-medium text-fg">Prompts prontos</p>
        <ul className="mt-1 list-disc pl-4">
          <li><code>resumir_atendimento</code>: resume o que o cliente pediu, a situação e os próximos passos.</li>
          <li><code>sugerir_resposta</code>: escreve uma sugestão para você revisar e enviar (nada é enviado pela IA).</li>
          <li><code>triagem_da_fila</code>: mostra o que precisa de atenção agora e a ordem sugerida.</li>
        </ul>
      </div>
    </div>
  );
}

function NewToken({ onClose, allowWrite, allowSend, allowAutomation, allowAttend, admin }: { onClose: () => void; allowWrite: boolean; allowSend: boolean; allowAutomation: boolean; allowAttend: boolean; admin: boolean }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [days, setDays] = useState(90);
  const [level, setLevel] = useState<"read" | "write" | "send" | "automate" | "attend">("read");
  const [provider, setProvider] = useState("claude");
  const [error, setError] = useState("");
  const [nameError, setNameError] = useState("");
  const [created, setCreated] = useState<Created | null>(null);
  const create = useMutation({
    mutationFn: () => post<Created>("/ai/tokens", { name, expiresInDays: days, scopes: level === "attend" ? ["read", "write", "send", "attend"] : level === "automate" ? ["read", "write", "send", "automate"] : level === "send" ? ["read", "write", "send"] : level === "write" ? ["read", "write"] : ["read"], provider: level === "automate" || level === "attend" ? provider : undefined }),
    onSuccess: (c) => {
      setCreated(c);
      void qc.invalidateQueries({ queryKey: ["ai", "tokens"] });
    },
    onError: (e) => {
      setNameError(fieldErrors(e).name ?? fieldErrors(e).expiresInDays ?? fieldErrors(e).scopes ?? "");
      setError(errorMessage(e));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNameError("");
    create.mutate();
  }

  return (
    <Modal open onClose={onClose} title={created ? "Token criado" : "Novo token de acesso"} className="max-w-xl">
      {created ? (
        <div className="flex flex-col gap-4">
          <Alert tone="info">Copie agora: por segurança, este token <strong>não será mostrado de novo</strong>.</Alert>
          <div>
            <code className="block break-all rounded-lg bg-elevated p-3 text-xs">{created.token}</code>
            <div className="mt-1.5"><CopyButton text={created.token} label="Copiar token" /></div>
          </div>
          <ConnectGuide token={created.token} />
          <div className="flex justify-end"><Button onClick={onClose}>Concluir</Button></div>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Nome do agente" placeholder="Ex.: HM Financeiro" value={name} maxLength={80} autoFocus error={nameError} onChange={(e) => setName(e.target.value)} />
          <p className="-mt-2 text-xs text-muted">É o nome que aparece nas mensagens que este agente envia e que separa as respostas pendentes de cada agente. Crie um token para cada agente (Chefão, HM Financeiro, ECAC…), cada um só com o acesso de que precisa. Ao renovar, use o mesmo nome.</p>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Validade</span>
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-10 rounded-lg border border-line bg-elevated px-3 text-sm outline-none focus:border-accent">
              <option value={30}>30 dias</option>
              <option value={90}>90 dias (recomendado)</option>
              <option value={365}>1 ano</option>
            </select>
          </label>
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="mb-1 flex items-center gap-1.5 font-medium">O que o token pode fazer<InfoTip title="Sem envios automáticos">Sem a opção de envios automáticos, a IA nunca envia mensagens sozinha: rascunhos e pedidos só saem com a sua aprovação.</InfoTip></legend>
            <label className="flex cursor-pointer items-start gap-2.5">
              <input type="radio" name="scope" checked={level === "read"} onChange={() => setLevel("read")} className="mt-1 accent-[var(--c-accent)]" />
              <span className="flex items-center gap-1.5 font-medium">Só ler (recomendado)<InfoTip title="Só ler">Conversas, mensagens, contatos, filas, etiquetas e agenda que <strong>você</strong> já enxerga. Nada é alterado nem enviado.</InfoTip></span>
            </label>
            <label className={cn("flex items-start gap-2.5", allowWrite ? "cursor-pointer" : "opacity-60")}>
              <input type="radio" name="scope" checked={level === "write"} disabled={!allowWrite} onChange={() => setLevel("write")} className="mt-1 accent-[var(--c-accent)]" />
              <span>
                <span className="flex items-center gap-1.5 font-medium">Ler, alterar e deixar rascunhos<InfoTip title="Ler, alterar e deixar rascunhos">Além de ler: etiqueta, acrescenta observações, renomeia contatos, adia, cria lembretes e compromissos, transfere conversas e deixa rascunhos de resposta para você revisar.</InfoTip></span>
                {!allowWrite && <span className="block text-xs text-muted">Precisa ser liberado por um administrador.</span>}
              </span>
            </label>
            <label className={cn("flex items-start gap-2.5", allowSend ? "cursor-pointer" : "opacity-60")}>
              <input type="radio" name="scope" checked={level === "send"} disabled={!allowSend} onChange={() => setLevel("send")} className="mt-1 accent-[var(--c-accent)]" />
              <span>
                <span className="flex items-center gap-1.5 font-medium">Tudo isso e pedir envios (você aprova)<InfoTip title="Pedir envios">A IA pode pedir o envio de uma mensagem ao cliente, mas ela só sai quando você clicar em Enviar na conversa.</InfoTip></span>
                {!allowSend && <span className="block text-xs text-muted">Precisa ser liberado por um administrador.</span>}
              </span>
            </label>
            <label className={cn("flex items-start gap-2.5", allowAutomation && allowSend ? "cursor-pointer" : "opacity-60")}>
              <input type="radio" name="scope" checked={level === "automate"} disabled={!allowAutomation || !allowSend} onChange={() => setLevel("automate")} className="mt-1 accent-[var(--c-accent)]" />
              <span>
                <span className="flex items-center gap-1.5 font-medium">Tudo isso e envios automáticos<InfoTip title="Envios automáticos">A IA pode iniciar avisos aos clientes (DAS, cobrança, prazos). Cada assunto define se exige aprovação ou envia sozinho, sempre sob as regras do servidor.</InfoTip></span>
                {!(allowAutomation && allowSend) && <span className="block text-xs text-muted">Precisa ser liberado por um administrador.</span>}
              </span>
            </label>
            {admin && (
              <label className={cn("flex items-start gap-2.5", allowAttend ? "cursor-pointer" : "opacity-60")}>
                <input type="radio" name="scope" checked={level === "attend"} disabled={!allowAttend} onChange={() => setLevel("attend")} className="mt-1 accent-[var(--c-accent)]" />
                <span>
                  <span className="flex items-center gap-1.5 font-medium">Atendente autônomo<InfoTip title="Atendente autônomo">A IA conversa e envia como um atendente, na hora, com texto livre e sem aprovação. Só o essencial é bloqueado: quem pediu PARAR, grupos, pausa geral e excesso de velocidade.</InfoTip></span>
                  {!allowAttend && <span className="block text-xs text-muted">Ative em Permissões primeiro.</span>}
                </span>
              </label>
            )}
            {(level === "automate" || level === "attend") && (
              <label className="ml-6 flex flex-col gap-1.5 text-sm">
                <span className="flex items-center gap-1.5 font-medium">Qual IA vai usar este token?<InfoTip title="Qual IA">Aparece como logo nas mensagens enviadas, no lugar do nome de um atendente.</InfoTip></span>
                <select value={provider} onChange={(e) => setProvider(e.target.value)} className="h-10 rounded-lg border border-line bg-elevated px-3 text-sm outline-none focus:border-accent">
                  <option value="claude">Claude</option>
                  <option value="chatgpt">ChatGPT</option>
                  <option value="grok">Grok</option>
                  <option value="gemini">Gemini</option>
                  <option value="other">Outra</option>
                </select>
              </label>
            )}
          </fieldset>
          {error && !nameError && <Alert>{error}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={create.isPending} disabled={!name.trim()}>Criar token</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Acesso por IA (MCP): liga/desliga (administrador), tokens pessoais e instruções de conexão. */
export function AiAccessCard() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const admin = me?.user.role === "admin";
  const [showAll, setShowAll] = useState(false);
  const [creating, setCreating] = useState(false);
  const [confirmAttend, setConfirmAttend] = useState(false);
  const [error, setError] = useState("");

  const settings = useQuery({ queryKey: settingsKey, queryFn: () => get<AiSettings>("/ai/settings") });
  const enabled = !!settings.data?.enabled;
  const tokens = useQuery({
    queryKey: tokensKey(showAll),
    enabled,
    queryFn: async () => (await get<{ tokens: AiToken[] }>(`/ai/tokens${showAll ? "?all=1" : ""}`)).tokens,
  });
  const save = useMutation({
    mutationFn: (next: AiSettings) => api<AiSettings>("PUT", "/ai/settings", next),
    onSuccess: (s) => qc.setQueryData(settingsKey, s),
    onError: (e) => { if (!fieldErrors(e).oauthRedirectHosts) setError(errorMessage(e)); },
  });
  const grants = useQuery({
    queryKey: ["ai", "grants", showAll],
    enabled: enabled && !!settings.data?.allowOauth,
    queryFn: async () => (await get<{ grants: Grant[] }>(`/ai/grants${showAll ? "?all=1" : ""}`)).grants,
  });
  const disconnect = useMutation({
    mutationFn: (id: string) => del<void>(`/ai/grants/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ai", "grants"] }),
    onError: (e) => setError(errorMessage(e)),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => del<void>(`/ai/tokens/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ai", "tokens"] }),
    onError: (e) => setError(errorMessage(e)),
  });

  if (!settings.data) return (
    <section id="integracoes-ia" className="scroll-mt-6 border-t border-line py-6">
      {settings.isPending ? (
        <div role="status" aria-label="Carregando integrações MCP" aria-busy="true" className="mt-4 space-y-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <Alert>Não foi possível carregar as integrações. {errorMessage(settings.error)}</Alert>
          <Button variant="secondary" onClick={() => void settings.refetch()}>Tentar novamente</Button>
        </div>
      )}
    </section>
  );
  const s = settings.data;
  const change = (patch: Partial<AiSettings>) => (setError(""), save.mutate({ ...s, ...patch }));

  return (
    <section id="integracoes-ia" className="scroll-mt-6 divide-y divide-line/60">
      <div id="mcp-access" tabIndex={-1} className="scroll-mt-6 pb-5 outline-none">
        {admin ? (
          <Toggle checked={s.enabled} disabled={save.isPending} onChange={(v) => change({ enabled: v })} label="Permitir acesso por IA" hint={s.enabled ? "Ativo" : "Desligado"} info={{ title: "Acesso por IA", body: <><p>Cada assistente usa apenas os acessos de quem o conectou. Desligado, todos os acessos ficam suspensos.</p><p><strong>Respostas sugeridas exigem aprovação.</strong> Avisos automáticos seguem a autonomia e as regras de cada assunto.</p></> }} />
        ) : (
          <p className="py-3 text-sm text-muted">{s.enabled ? "O acesso por IA está ativo." : "Peça a um administrador para ativar o acesso por IA."}</p>
        )}
      </div>

      {error && <div className="mt-3"><Alert>{error}</Alert></div>}

      {admin && enabled && <div className="divide-y divide-line/60">
        <details id="mcp-permissions" className="group/options scroll-mt-6">
          <summary className="flex cursor-pointer list-none items-center gap-3 py-5 [&::-webkit-details-marker]:hidden">
            <Settings2 className="size-4 shrink-0 text-muted" />
            <span className="flex-1"><span className="block text-sm font-medium">Permissões</span><span className="mt-0.5 block text-xs text-muted">{s.allowWrite ? "Alterações permitidas" : "Somente leitura"}{s.allowSend ? " · Pedidos de envio liberados" : ""}{s.allowAutomation ? " · Envios automáticos liberados" : ""}{s.allowAttend ? " · Atendente autônomo liberado" : ""}</span></span>
            <ChevronDown className="size-4 text-muted transition-transform group-open/options:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="divide-y divide-line/60 border-t border-line/60 pb-4">
            <Toggle checked={s.allowWrite} disabled={save.isPending} onChange={v => change({ allowWrite: v })} label="Permitir alterações" info={{ body: "Etiquetas, observações, lembretes, agenda e rascunhos, conforme os acessos da pessoa que conectou o assistente." }} />
            <Toggle checked={s.allowSend} disabled={save.isPending || !s.allowWrite} onChange={v => change({ allowSend: v })} label="Permitir pedidos de envio" hint={s.allowWrite ? undefined : "Requer alterações"} info={{ body: "O assistente sugere a mensagem e você decide se envia." }} />
            <Toggle checked={!!s.allowAutomation} disabled={save.isPending || !s.allowSend} onChange={v => change({ allowAutomation: v })} label="Permitir envios automáticos" hint={s.allowSend ? undefined : "Requer pedidos de envio"} info={{ body: "A IA inicia avisos aos clientes. Em Atendimento por IA → Assuntos, escolha quais podem enviar sem aprovação." }} />
            <Toggle checked={!!s.allowAttend} disabled={save.isPending || !s.allowSend} onChange={v => { if (v) { setError(""); setConfirmAttend(true); } else change({ allowAttend: false }); }} label="Permitir atendente autônomo" hint={s.allowSend ? undefined : "Requer pedidos de envio"} info={{ body: "Permite que a IA envie e responda sem aprovação, como um atendente. As proteções do servidor continuam valendo." }} />
            {s.allowAutomation && <Link to="/automacao" className="block py-2 text-xs font-medium text-brand-ink hover:underline">Definir assuntos e autonomia de envio</Link>}
          </div>
        </details>
        <details id="mcp-privacy" className="group/options scroll-mt-6">
          <summary className="flex cursor-pointer list-none items-center gap-3 py-5 [&::-webkit-details-marker]:hidden">
            <ShieldCheck className="size-4 shrink-0 text-muted" />
            <span className="flex-1"><span className="flex items-center gap-1.5 text-sm font-medium">Privacidade<InfoTip title="O que sempre fica oculto">Senhas, chaves, dados financeiros e dados pessoais sensíveis de pessoa física (CPF, RG, CNH, nascimento) ficam sempre ocultos. Aplicativos conectados por login também recebem telefones, e-mails e observações protegidos.</InfoTip></span><span className="mt-0.5 block text-xs text-muted">{s.strictPrivacy ? "Proteção adicional ativa" : "Dados sensíveis sempre ocultos"}</span></span>
            <ChevronDown className="size-4 text-muted transition-transform group-open/options:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="divide-y divide-line/60 border-t border-line/60">
            <ul className="space-y-2 py-4 text-xs leading-relaxed text-muted">
              <li><span className="font-medium text-ink">Sempre oculto:</span> senhas, códigos, chaves, cartão, conta bancária, PIX e boleto.</li>
              <li><span className="font-medium text-ink">Sempre oculto (pessoa física):</span> CPF, RG, CNH, PIS, título de eleitor, passaporte e data de nascimento. A IA também não consegue enviar esses dados numa mensagem.</li>
              <li><span className="font-medium text-ink">Livre:</span> CNPJ e dados da empresa; nome, telefone e e-mail do contato.</li>
              <li>Aplicativos conectados por login (ChatGPT, claude.ai) continuam recebendo também telefones, e-mails e CNPJ protegidos.</li>
            </ul>
            <Toggle checked={s.strictPrivacy} disabled={save.isPending} onChange={v => change({ strictPrivacy: v })} label="Proteção adicional" info={{ body: "Abrevia sobrenomes e oculta as observações internas dos contatos." }} />
          </div>
          <div className="pb-2" />
        </details>
        <details id="mcp-login" className="group/options scroll-mt-6">
          <summary className="flex cursor-pointer list-none items-center gap-3 py-5 [&::-webkit-details-marker]:hidden">
            <LogIn className="size-4 shrink-0 text-muted" />
            <span className="flex-1"><span className="block text-sm font-medium">Conexão por login</span><span className="mt-0.5 block text-xs text-muted">{s.allowOauth ? "Ativa" : "Desligada"}</span></span>
            <ChevronDown className="size-4 text-muted transition-transform group-open/options:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="border-t border-line/60 pb-5">
            <Toggle checked={s.allowOauth} disabled={save.isPending} onChange={v => change({ allowOauth: v })} label="Permitir conexão por login" info={{ body: "Para ChatGPT, claude.ai e outros assistentes que conectam por autorização, sem token. Você autoriza o aplicativo pelo ChatHM e pode desconectá-lo quando quiser." }} />
            {s.allowOauth && <details className="mt-1 text-xs">
              <summary className="cursor-pointer py-2 text-muted hover:text-fg">Sites autorizados</summary>
              <DomainInput domains={s.oauthRedirectHosts} disabled={save.isPending} onSave={hosts => {
                setError("");
                return save.mutateAsync({ ...s, oauthRedirectHosts: hosts });
              }} />
            </details>}
          </div>
        </details>
      </div>}

      {enabled && (
        <div id="mcp-tokens" tabIndex={-1} className="scroll-mt-6 py-6 outline-none">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2"><KeyRound className="size-4 text-muted" /><HeadingWithInfo infoTitle="Tokens de acesso" info="Crie um acesso para cada assistente. Você pode revogá-lo a qualquer momento.">Tokens de acesso</HeadingWithInfo></div>
            <Button type="button" onClick={() => setCreating(true)}><Plus className="size-4" /> Novo token</Button>
          </div>
          {admin && <Toggle checked={showAll} onChange={setShowAll} label="Ver acessos de toda a equipe" />}
          <details id="mcp-connect-guide" className="mt-2 scroll-mt-6 border-t border-line pt-3">
            <summary className="cursor-pointer text-sm text-brand-ink">Como conectar o assistente</summary>
            <div className="mt-3"><ConnectGuide /></div>
          </details>
          <ul className="mt-2 divide-y divide-line">
            {tokens.isPending && <li className="py-4"><Skeleton className="h-10 w-full" /></li>}
            {tokens.isError && <li className="py-4"><Alert>{errorMessage(tokens.error)}</Alert></li>}
            {tokens.data?.length === 0 && <li className="py-5 text-center text-sm text-muted">Nenhum token criado.</li>}
            {tokens.data?.map((t) => {
              const inactive = t.revoked || t.expired;
              return (
                <li key={t.id} className="flex items-center gap-3 py-2.5">
                  <div className={cn("min-w-0 flex-1", inactive && "opacity-60")}>
                    <p className="truncate text-sm font-medium">{t.name}{t.owner && <span className="font-normal text-muted"> · {t.owner}</span>}</p>
                    <p className="text-xs text-muted">
                      <code>{t.prefix}…</code> · <span title={t.profile?.summary}>{t.profile?.label ?? "Leitor"}</span> · {t.revoked ? "revogado" : t.expired ? "expirado" : `vale até ${date(t.expiresAt)}`} · {t.lastUsedAt ? `usado em ${date(t.lastUsedAt)}` : "nunca usado"}
                    </p>
                  </div>
                  {!inactive && admin && t.scopes.includes("attend") && <TokenLane token={t} onError={setError} />}
                  {!inactive && admin && t.scopes.includes("attend") && !t.lane && <TokenPresence token={t} onError={setError} />}
                  {!inactive && (
                    <Button type="button" variant="ghost" disabled={revoke.isPending} aria-label={`Revogar ${t.name}`} onClick={() => revoke.mutate(t.id)}>
                      <Trash2 className="size-4" /> Revogar
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {enabled && s.allowOauth && (
        <div className="py-6">
          <HeadingWithInfo infoTitle="Aplicativos conectados" info="Conexões autorizadas pelo login do ChatHM. Desconecte quando não precisar mais.">Aplicativos conectados</HeadingWithInfo>
          <ul className="mt-2 divide-y divide-line">
            {grants.isPending && <li className="py-4"><Skeleton className="h-10 w-full" /></li>}
            {grants.isError && <li className="py-4"><Alert>{errorMessage(grants.error)}</Alert></li>}
            {grants.data?.length === 0 && <li className="py-5 text-center text-sm text-muted">Nenhum aplicativo conectado.</li>}
            {grants.data?.map((g) => (
              <li key={g.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{g.client}{g.owner && <span className="font-normal text-muted"> · {g.owner}</span>}</p>
                  <p className="text-xs text-muted">
                    {g.level === "send" ? "leitura, escrita e pedidos de envio" : g.level === "write" ? "leitura e escrita" : "só leitura"} · conectado em {date(g.createdAt)} · {g.lastUsedAt ? `usado em ${date(g.lastUsedAt)}` : "nunca usado"}
                  </p>
                </div>
                <Button type="button" variant="ghost" disabled={disconnect.isPending} aria-label={`Desconectar ${g.client}`} onClick={() => disconnect.mutate(g.id)}>
                  <Trash2 className="size-4" /> Desconectar
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {admin && enabled && confirmAttend && <Modal open onClose={() => { if (!save.isPending) setConfirmAttend(false); }} title="Ativar autonomia total da IA?" className="max-w-lg">
        <div className="space-y-4 text-[13px] leading-relaxed">
          {error && <Alert>{error}</Alert>}
          <p>A IA conectada com permissão de atendente poderá <strong>enviar mensagens e responder aos clientes sem sua aprovação</strong>, inclusive quando você estiver fora do app.</p>
          <p className="text-muted">Nesse modo, ela usa texto livre e não depende dos assuntos, horários e aprovações configurados para os avisos automáticos.</p>
          <div className="border-y border-line/60 py-3">
            <p className="font-medium">As proteções do servidor continuam ativas</p>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-muted">
              <li>Bloqueio para grupos e clientes que pediram PARAR.</li>
              <li>Limites de velocidade e pausa geral dos envios.</li>
              <li>Registro das mensagens na conversa e na auditoria.</li>
            </ul>
          </div>
          <p className="text-xs text-muted">Somente administradores podem criar tokens com essa permissão. Você pode desligá-la aqui a qualquer momento.</p>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" disabled={save.isPending} onClick={() => setConfirmAttend(false)}>Cancelar</Button>
            <Button type="button" loading={save.isPending} disabled={!s.allowSend} onClick={() => {
              setError("");
              save.mutate({ ...s, allowAttend: true }, { onSuccess: () => setConfirmAttend(false) });
            }}>Ativar autonomia total</Button>
          </div>
        </div>
      </Modal>}
      {creating && <NewToken allowWrite={s.allowWrite} allowSend={s.allowSend} allowAutomation={!!s.allowAutomation} allowAttend={!!s.allowAttend} admin={admin} onClose={() => setCreating(false)} />}
    </section>
  );
}

/** Prende (ou solta) um token do atendente autônomo a uma raia da IA. Só administrador. */
function TokenLane({ token, onError }: { token: AiToken; onError: (m: string) => void }) {
  const qc = useQueryClient();
  const lanes = useQuery({ queryKey: ["automation", "lanes"], queryFn: async () => (await get<{ lanes: Lane[] }>("/automation/lanes")).lanes });
  const bind = useMutation({
    mutationFn: (laneKey: string) => api<void>("PUT", `/ai/tokens/${token.id}/lane`, { laneKey }),
    onSuccess: () => { onError(""); void qc.invalidateQueries({ queryKey: ["ai", "tokens"] }); },
    onError: (e) => onError(errorMessage(e)),
  });
  return (
    <label className="flex shrink-0 flex-col gap-1 text-[11px] text-muted">
      <span className="flex items-center gap-1">Raia da IA<InfoTip title="Raia da IA">Presa a uma raia, este token só age pelas regras dela (modo sombra ou valendo, fila, limites). Sem raia, é o atendente livre de antes. Configure as raias em Atendimento por IA → Raias.</InfoTip></span>
      <select aria-label={`Raia de ${token.name}`} value={token.lane ?? ""} disabled={bind.isPending || lanes.isPending} onChange={(e) => bind.mutate(e.target.value)} className="h-8 max-w-44 rounded-lg border border-line/60 bg-app/50 px-2 text-xs text-fg outline-none focus:border-brand">
        <option value="">Sem raia (livre)</option>
        {(lanes.data ?? []).map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
      </select>
    </label>
  );
}

/** Política de presença humana do atendente autônomo sem raia (com raia, vale a opção da raia). Só administrador. */
function TokenPresence({ token, onError }: { token: AiToken; onError: (m: string) => void }) {
  const qc = useQueryClient();
  const set = useMutation({
    mutationFn: (presence: string) => api<void>("PUT", `/ai/tokens/${token.id}/presence`, { presence }),
    onSuccess: () => { onError(""); void qc.invalidateQueries({ queryKey: ["ai", "tokens"] }); },
    onError: (e) => onError(errorMessage(e)),
  });
  return (
    <label className="flex shrink-0 flex-col gap-1 text-[11px] text-muted">
      <span className="flex items-center gap-1">Com atendente na conversa<InfoTip title="Presença humana">Respeitar: a IA não escreve quando uma pessoa é a responsável ou respondeu na última hora. Coexistir: a IA escreve mesmo assim. O botão “Silenciar a IA nesta conversa” da equipe vence as duas opções.</InfoTip></span>
      <select aria-label={`Presença de ${token.name}`} value={token.presence ?? "coexist"} disabled={set.isPending} onChange={(e) => set.mutate(e.target.value)} className="h-8 max-w-44 rounded-lg border border-line/60 bg-app/50 px-2 text-xs text-fg outline-none focus:border-brand">
        <option value="respect">Respeitar o atendente</option>
        <option value="coexist">Coexistir</option>
      </select>
    </label>
  );
}
