import { useState, type FormEvent } from "react";
import { ShieldCheck, ShieldOff } from "@/components/icons";
import { Avatar } from "@/components/Avatar";
import { Alert, Button, Field, Modal } from "@/components/ui";
import { Page, PageHeader } from "@/components/list";
import { ApiError, errorMessage, post } from "@/lib/api";
import { APP_VERSION } from "@/lib/version";
import { DEMO } from "@/lib/env";
import { regenerateRecoveryCodes, useMe } from "@/features/auth/api";
import { ThemeSwitcher } from "@/features/shell/ThemeSwitcher";
import { DevicesCard } from "./DevicesCard";
import { DuplicatesCard } from "./DuplicatesCard";
import { HandoverCard } from "./HandoverCard";
import { SettingRow, SettingsPanel } from "./SettingRow";
import { TransferSettings } from "./TransferSettings";

const roleLabel = { admin: "Administrador", manager: "Gestor", agent: "Atendente" } as const;

/**
 * Quem é a pessoa, no topo; embaixo, um quadro por assunto. Dentro dos quadros toda linha é igual: nome e explicação à esquerda,
 * controle à direita. As colunas dependem da largura livre (o menu lateral pode estar recolhido), não da tela.
 */
export function SettingsPage() {
  const { data: me } = useMe();
  if (!me) return null;
  const { user } = me;
  const admin = user.role === "admin";
  return (
    <Page>
      <PageHeader title="Configurações" />
      <div className="@container mx-auto max-w-[110rem] px-4 py-6 sm:px-6">
        <div className="flex items-center gap-4 pb-6">
          <Avatar name={user.name} className="size-14 text-lg" />
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold leading-tight">{user.name}</p>
            <p className="mt-1 truncate text-sm text-muted">{user.email}</p>
            <p className="text-sm text-muted">{roleLabel[user.role]}</p>
          </div>
        </div>

        <div className="grid items-start gap-6 @4xl:grid-cols-2">
          <SettingsPanel title="Segurança">
            <SettingRow
              title="Verificação em duas etapas"
              hint="Pede um código do aplicativo autenticador além da senha."
              info="Em produção é exigida de todos os usuários."
              control={
                <span className="flex items-center gap-1.5 text-sm text-muted">
                  {user.mfaEnabled ? <ShieldCheck className="size-5 text-brand-ink" /> : <ShieldOff className="size-5" />}
                  {user.mfaEnabled ? "Ativa" : "Inativa"}
                </span>
              }
            />
            {user.mfaEnabled && <RecoveryCodes />}
            <ChangePassword />
            <DevicesCard />
          </SettingsPanel>

          <div className="grid min-w-0 gap-6">
            <SettingsPanel title="Preferências">
              <SettingRow title="Tema" hint="Claro, igual ao do aparelho ou escuro." control={<ThemeSwitcher />} />
              <TransferSettings userId={user.id} />
            </SettingsPanel>

            {admin && (
              <SettingsPanel title="Administração">
                <DuplicatesCard />
                <HandoverCard />
              </SettingsPanel>
            )}
          </div>
        </div>

        <p className="pt-6 text-xs text-muted">
          ChatHM {APP_VERSION}
          {DEMO && ". Demonstração: nada é salvo."}
        </p>
      </div>
    </Page>
  );
}

function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);
  const [loading, setLoading] = useState(false);

  function close() {
    setOpen(false);
    setCurrent("");
    setNext("");
    setFields({});
    setError("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFields({});
    setError("");
    setLoading(true);
    try {
      await post("/auth/password", { currentPassword: current, newPassword: next });
      close();
      setOk(true);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setFields(err.fields);
      else setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SettingRow
      title="Senha"
      hint="Ao trocar, as outras sessões abertas são encerradas."
      control={
        <Button
          variant="secondary"
          onClick={() => {
            setOk(false);
            setOpen(true);
          }}
        >
          Trocar senha
        </Button>
      }
    >
      {ok && <Alert tone="info">Senha alterada.</Alert>}
      <Modal open={open} onClose={close} title="Trocar senha">
        <form onSubmit={submit} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <Field label="Senha atual" type="password" autoComplete="current-password" value={current} error={fields.currentPassword} onChange={(e) => setCurrent(e.target.value)} />
          <Field label="Nova senha" type="password" autoComplete="new-password" hint="Use no mínimo 12 caracteres." value={next} error={fields.newPassword} onChange={(e) => setNext(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={close}>
              Cancelar
            </Button>
            <Button type="submit" loading={loading}>
              Salvar nova senha
            </Button>
          </div>
        </form>
      </Modal>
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
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[0.8125rem]">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )
      )}
    </SettingRow>
  );
}
