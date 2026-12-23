import { useState, type FormEvent } from "react";
import { ShieldCheck, ShieldOff } from "@/components/icons";
import { Alert, Button, Field } from "@/components/ui";
import { Page, PageHeader } from "@/components/list";
import { ApiError, errorMessage, post } from "@/lib/api";
import { APP_VERSION } from "@/lib/version";
import { DEMO } from "@/lib/env";
import { regenerateRecoveryCodes, useMe } from "@/features/auth/api";
import { ThemeSwitcher } from "@/features/shell/ThemeSwitcher";
import { DevicesCard } from "./DevicesCard";
import { DuplicatesCard } from "./DuplicatesCard";
import { HandoverCard } from "./HandoverCard";
import { SettingRow } from "./SettingRow";
import { TransferSettings } from "./TransferSettings";

const roleLabel = { admin: "Administrador", manager: "Gestor", agent: "Atendente" } as const;

/** Lista única de ponta a ponta, sem quadros: a largura toda da tela serve para cada ajuste caber em uma linha. */
export function SettingsPage() {
  const { data: me } = useMe();
  if (!me) return null;
  const { user } = me;
  const admin = user.role === "admin";
  return (
    <Page>
      <PageHeader title="Configurações" />
      <div className="@container px-4 py-5 sm:px-6">
        <SettingRow title="Aparência" hint="Claro, igual ao do aparelho ou escuro. Fica salvo no seu usuário." control={<ThemeSwitcher />} />

        <SettingRow title="Perfil">
          <dl className="grid gap-x-6 gap-y-3 text-sm @3xl:grid-cols-3">
            <Info label="Nome" value={user.name} />
            <Info label="E-mail" value={user.email} />
            <Info label="Perfil" value={roleLabel[user.role]} />
          </dl>
        </SettingRow>

        <SettingRow
          title="Verificação em duas etapas"
          hint="Pede um código do aplicativo autenticador além da senha. Em produção é exigida de todos os usuários."
          control={
            <span className="flex items-center gap-2 text-sm">
              {user.mfaEnabled ? <ShieldCheck className="size-5 text-brand-ink" /> : <ShieldOff className="size-5 text-muted" />}
              {user.mfaEnabled ? "Ativa" : "Inativa"}
            </span>
          }
        />
        {user.mfaEnabled && <RecoveryCodes />}

        <DevicesCard />
        <ChangePassword />

        {admin && <DuplicatesCard />}
        {admin && <HandoverCard />}

        <TransferSettings userId={user.id} />

        <SettingRow
          title="Sobre o app"
          hint={DEMO && "Demonstração: nada é salvo."}
          control={<span className="text-sm text-muted">ChatHM {APP_VERSION}</span>}
        />
      </div>
    </Page>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5 truncate" title={value}>
        {value}
      </dd>
    </div>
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
    <SettingRow title="Trocar senha" hint="Use no mínimo 12 caracteres. Ao trocar, as outras sessões abertas são encerradas.">
      {ok && <Alert tone="info">Senha alterada.</Alert>}
      {error && <Alert>{error}</Alert>}
      {/* Os dois campos e o botão na mesma linha; o botão alinha com os campos mesmo quando aparece um erro embaixo deles. */}
      <form onSubmit={submit} className="grid items-start gap-x-6 gap-y-4 @3xl:grid-cols-[1fr_1fr_auto]">
        <Field label="Senha atual" type="password" autoComplete="current-password" value={current} error={fields.currentPassword} onChange={(e) => setCurrent(e.target.value)} />
        <Field label="Nova senha" type="password" autoComplete="new-password" value={next} error={fields.newPassword} onChange={(e) => setNext(e.target.value)} />
        <Button type="submit" loading={loading} className="h-9 w-fit @3xl:mt-[1.46rem]">
          Salvar nova senha
        </Button>
      </form>
    </SettingRow>
  );
}

function RecoveryCodes() {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function generate() {
    setLoading(true);
    setError("");
    try {
      setCodes((await regenerateRecoveryCodes()).recoveryCodes);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SettingRow
      title="Códigos de recuperação"
      hint="Para entrar se você perder o celular. Gerar novos invalida os anteriores."
      info="Cada código entra uma única vez. Guarde-os em lugar seguro."
      control={
        <Button variant="secondary" loading={loading} onClick={() => void generate()}>
          {codes ? "Gerar outros" : "Gerar novos"}
        </Button>
      }
    >
      {error ? (
        <Alert>{error}</Alert>
      ) : (
        codes && (
          <ul className="grid grid-cols-2 @3xl:grid-cols-4 gap-x-6 gap-y-1.5 font-mono text-[0.8125rem]">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )
      )}
    </SettingRow>
  );
}
