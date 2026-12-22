import { useEffect, useState } from "react";
import { ChevronsUpDown, LogOut, Palette, PenLine } from "@/components/icons";
import { Avatar } from "@/components/Avatar";
import { Menu, MenuItem } from "@/components/Menu";
import { logout, useSetMe, type Me } from "@/features/auth/api";
import { rememberProfile } from "@/features/auth/profiles";
import { clearDrafts } from "@/features/conversations/drafts";
import { ChatAppearanceDialog } from "./ChatAppearanceDialog";
import { ProfileSwitcher } from "./ProfileSwitcher";
import { SignatureDialog } from "./SignatureDialog";
import { ThemeSwitcher } from "./ThemeSwitcher";

const roleLabel = { admin: "Administrador", manager: "Gestor", agent: "Atendente" } as const;

/** Perfil do usuário no rodapé do menu lateral; o menu abre para cima. */
export function UserMenu({ me }: { me: Me }) {
  const setMe = useSetMe();
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [signatureOpen, setSignatureOpen] = useState(false);
  // Este computador passa a lembrar quem entrou, para a troca rápida de perfil.
  const { email, name, role } = me.user;
  useEffect(() => {
    rememberProfile({ email, name, role });
  }, [email, name, role]);
  return (
    <>
    <Menu
      align="left"
      placement="top"
      rootClassName="w-full"
      className="w-full min-w-0"
      trigger={({ toggle, open }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-haspopup="menu"
          className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-hover"
        >
          <Avatar name={me.user.name} size="sm" className="size-8 bg-selected text-brand-ink" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="block truncate text-[0.8125rem] font-semibold leading-4">{me.user.name}</span>
            <span className="block truncate text-[0.6875rem] leading-4 text-muted">{roleLabel[me.user.role]}</span>
          </span>
          <ChevronsUpDown className="ml-1 size-3.5 shrink-0 text-muted/70" />
        </button>
      )}
    >
      {(close) => (
        <>
          <ProfileSwitcher me={me} onSwitched={close} />
          <div className="border-b border-line px-3 py-2">
            <p className="truncate text-[0.8125rem] font-medium">{me.user.name}</p>
            <p className="truncate text-[0.71875rem] text-muted">{me.user.email}</p>
          </div>
          <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-3">
            <span className="text-xs text-muted">Tema</span>
            <ThemeSwitcher />
          </div>
          <MenuItem
            icon={<PenLine />}
            onClick={() => {
              close();
              setSignatureOpen(true);
            }}
          >
            Nome nas mensagens
          </MenuItem>
          <MenuItem
            icon={<Palette />}
            onClick={() => {
              close();
              setAppearanceOpen(true);
            }}
          >
            Aparência do chat
          </MenuItem>
          <MenuItem
            icon={<LogOut />}
            danger
            onClick={async () => {
              close();
              await logout().catch(() => undefined);
              clearDrafts();
              setMe(null);
            }}
          >
            Sair
          </MenuItem>
        </>
      )}
    </Menu>
    <ChatAppearanceDialog open={appearanceOpen} onClose={() => setAppearanceOpen(false)} />
    <SignatureDialog open={signatureOpen} onClose={() => setSignatureOpen(false)} />
    </>
  );
}
