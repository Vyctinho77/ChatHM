import { useState, type FormEvent } from "react";
import { ShieldCheck, ShieldOff } from "@/components/icons";
import { Alert, Button, Field } from "@/components/ui";
import { Page, PageHeader } from "@/components/list";
import { InfoTip } from "@/components/InfoTip";
import { ApiError, errorMessage, post } from "@/lib/api";
import { cn } from "@/lib/cn";
import { APP_VERSION } from "@/lib/version";
import { DEMO } from "@/lib/env";
import { regenerateRecoveryCodes, useMe } from "@/features/auth/api";
import { ThemeSwitcher } from "@/features/shell/ThemeSwitcher";
import { DevicesCard } from "./DevicesCard";
import { DuplicatesCard } from "./DuplicatesCard";
import { HandoverCard } from "./HandoverCard";
import { MicrophoneSettings } from "./MicrophoneSettings";
import { SettingRow } from "./SettingRow";
import { SoundSettings } from "./SoundSettings";
import { TransferSettings } from "./TransferSettings";

const roleLabel = { admin: "Administrador", manager: "Gestor", agent: "Atendente" } as const;

/** Cartão de configuração. A explicação (`info`) fica atrás do botão "i", para a tela mostrar só o que importa. */
function Card({ title, info, children }: { title: string; info?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-5 first:border-t-0 first:pt-0">
      <div className="flex min-h-6 items-center gap-1.5">
        <h3 className="font-semibold">{title}</h3>
        {info && <InfoTip title={title}>{info}</InfoTip>}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Coluna de um assunto. No celular as colunas viram uma lista só, na mesma ordem. */
function Group({ title, className, children }: { title: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("min-w-0", className)}>
      <h2 className="pb-3 text-[0.78125rem] font-medium text-brand-ink">{title}</h2>
      {children}
    </div>
  );
}

export function SettingsPage() {
  const { data: me } = useMe();
  if (!me) return null;
  return (
    <Page>
      <PageHeader title="Configurações" />
      {/* As colunas dependem da largura livre (o menu lateral pode estar aberto ou recolhido), não da tela. */}
      <div className="@container mx-auto max-w-[120rem] px-4 py-6 sm:px-6">
        <div className="grid items-start gap-x-12 gap-y-8 @3xl:grid-cols-2 @3xl:grid-rows-[auto_1fr] @min-[66rem]:grid-rows-none @min-[66rem]:grid-cols-3">
          <Group title="Conta e segurança">
            <Card title="Perfil">
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-muted">Nome</dt>
                <dd className="min-w-0 break-words">{me.user.name}</dd>
                <dt className="text-muted">E-mail</dt>
                <dd className="min-w-0 break-words">{me.user.email}</dd>
                <dt className="text-muted">Perfil</dt>
                <dd>{roleLabel[me.user.role]}</dd>
              </dl>
            </Card>

            <Card title="Verificação em duas etapas" info="Pede um código do aplicativo autenticador além da senha. Em produção é exigida de todos os usuários.">
              <p className="flex items-center gap-2 text-sm">
                {me.user.mfaEnabled ? (
                  <>
                    <ShieldCheck className="size-5 text-brand-ink" /> Ativa neste usuário.
                  </>
                ) : (
                  <>
                    <ShieldOff className="size-5 text-muted" />
                    Inativa
                  </>
                )}
              </p>
            </Card>

            {me.user.mfaEnabled && <RecoveryCodes />}

            <Card title="Meus aparelhos" info="Onde a sua conta está aberta agora. Se não reconhecer um aparelho, encerre a sessão dele; para sair de todos os outros de uma vez, use o botão abaixo da lista.">
              <DevicesCard />
            </Card>

            <ChangePassword />
          </Group>

          <Group title="Sons e voz" className="@3xl:row-span-2 @min-[66rem]:row-span-1">
            <Card title="Sons e notificações" info="Efeitos ao enviar e receber mensagens e avisos sonoros de novas mensagens. As preferências ficam salvas neste navegador para a sua conta.">
              <SoundSettings />
            </Card>

            <Card title="Microfone" info="Ajusta a gravação das mensagens de voz e permite testar o microfone: grava 5 segundos, toca de volta e mostra a qualidade que o aparelho entrega. Se a voz sair oca, tente desligar a redução de ruído.">
              <MicrophoneSettings />
            </Card>
          </Group>

          <Group title="Preferências e sistema">
            <Card title="Aparência">
              <SettingRow title="Tema" hint="Fica salvo no seu usuário.">
                <ThemeSwitcher />
              </SettingRow>
            </Card>

            <Card title="Transferências" info="O que acontece com o seu lembrete quando você transfere uma conversa. A preferência fica salva neste navegador para a sua conta.">
              <TransferSettings userId={me.user.id} />
            </Card>

            {me.user.role === "admin" && (
              <Card
                title="Duplicatas"
                info="Ao reconectar o WhatsApp, o mesmo chat pode chegar por dois endereços (o número e um identificador oculto) e as mensagens, os arquivos e até o contato ficam repetidos. Aqui você vê o que está repetido e, se quiser, corrige: fica uma cópia de cada e os contatos são unidos. Antes de corrigir, mostra o que será feito."
              >
                <DuplicatesCard />
              </Card>
            )}

            {me.user.role === "admin" && <HandoverCard />}

            <Card title="Sobre o app">
              <p className="text-sm text-muted">ChatHM {APP_VERSION}</p>
              {DEMO && <p className="mt-2 text-xs text-muted">Demonstração: nada é salvo.</p>}
            </Card>
          </Group>
        </div>
      </div>
    </Page>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFields({});
    setError("");
    setOk(false);
    setLoading(true);
    try {
      await post("/auth/password", { currentPassword: current, newPassword: next });
      setOk(true);
      setCurrent("");
      setNext("");
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setFields(err.fields);
      else setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card title="Trocar senha" info="Ao trocar a senha, as outras sessões abertas são encerradas. Use no mínimo 12 caracteres.">
      <form onSubmit={submit} className="flex w-full max-w-xl flex-col gap-4">
        {ok && <Alert tone="info">Senha alterada.</Alert>}
        {error && <Alert>{error}</Alert>}
        <Field label="Senha atual" type="password" autoComplete="current-password" value={current} error={fields.currentPassword} onChange={(e) => setCurrent(e.target.value)} />
        <Field label="Nova senha" type="password" autoComplete="new-password" value={next} error={fields.newPassword} onChange={(e) => setNext(e.target.value)} />
        <Button type="submit" loading={loading} className="w-fit">
          Salvar nova senha
        </Button>
      </form>
    </Card>
  );
}

function RecoveryCodes() {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  return (
    <Card title="Códigos de recuperação" info="Cada código entra uma única vez se você perder o celular. Gerar novos códigos invalida os anteriores; guarde-os em lugar seguro.">
      {error && <Alert>{error}</Alert>}
      {codes && (
        <ul className="mb-3 grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[0.8125rem]">
          {codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
      <Button
        variant="secondary"
        loading={loading}
        onClick={async () => {
          setLoading(true);
          setError("");
          try {
            setCodes((await regenerateRecoveryCodes()).recoveryCodes);
          } catch (e) {
            setError(errorMessage(e));
          } finally {
            setLoading(false);
          }
        }}
      >
        {codes ? "Gerar outros códigos" : "Gerar novos códigos"}
      </Button>
    </Card>
  );
}
