import { NavLink } from "react-router";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Me } from "@/features/auth/api";
import { useConversations } from "@/features/conversations/store";
import { useInternalCounts } from "@/features/internal/api";
import { stateLabel, useConnection } from "@/features/whatsapp/api";
import { mainNav, secondaryNav, settingsNav, type NavItem } from "./nav";
import { UserMenu } from "./UserMenu";

function Item({ item, extra, onNavigate, description }: { item: NavItem; extra?: React.ReactNode; onNavigate?: () => void; description?: string }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      onClick={onNavigate}
      aria-label={description}
      title={description}
      className={({ isActive }) =>
        cn(
          "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[0.8125rem] transition-colors",
          isActive ? "bg-accent font-medium text-accent-fg" : "text-fg/85 hover:bg-hover",
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon className={cn("size-[1.125rem] shrink-0", isActive ? "text-accent-fg" : "text-muted")} />
          <span className="truncate">{item.label}</span>
          {extra && <span className="ml-auto">{extra}</span>}
        </>
      )}
    </NavLink>
  );
}

export function Sidebar({ me, onNavigate }: { me: Me; onNavigate?: () => void }) {
  const role = me.user.role;
  const { data } = useConversations();
  const { data: wa } = useConnection();
  const unread = data?.filter((c) => c.unreadCount > 0 && !c.snoozedUntil).length ?? 0;
  const { unread: internalUnread, mentions: internalMentions } = useInternalCounts();
  const allowed = (i: NavItem) => !i.roles || i.roles.includes(role);
  const whatsappConnected = wa?.state === "connected";

  return (
    <nav aria-label="Menu principal" className="flex h-full flex-col bg-panel px-2.5 py-3">
      <div className="flex flex-col gap-0.5">
        {mainNav.filter(allowed).map((item) => (
          <Item
            key={item.to}
            item={item}
            onNavigate={onNavigate}
            extra={
              item.to === "/conversas" && unread > 0 ? (
                <Badge className="bg-unread text-accent-fg [[aria-current=page]_&]:bg-accent-fg [[aria-current=page]_&]:text-accent">{unread}</Badge>
              ) : undefined
            }
          />
        ))}
      </div>
      <hr className="my-3 border-line" />
      <div className="flex flex-col gap-0.5">
        {secondaryNav.filter(allowed).map((item) => (
          <Item
            key={item.to}
            item={item}
            onNavigate={onNavigate}
            extra={
              item.to === "/whatsapp" ? (
                <span className="flex items-center gap-1.5 text-[0.6875rem] text-muted [[aria-current=page]_&]:text-accent-fg">
                  {!whatsappConnected && "Conectar"}
                  <span className={cn("size-2 rounded-full", whatsappConnected ? "bg-brand [[aria-current=page]_&]:bg-accent-fg" : "bg-danger [[aria-current=page]_&]:bg-red-700")} />
                </span>
              ) : item.to === "/interno" && internalUnread > 0 ? (
                <span className="flex items-center gap-1">
                  {internalMentions > 0 && <Badge className="bg-amber-400 text-amber-950" aria-hidden>@</Badge>}
                  <Badge className="bg-unread text-accent-fg [[aria-current=page]_&]:bg-accent-fg [[aria-current=page]_&]:text-accent">{internalUnread > 99 ? "99+" : internalUnread}</Badge>
                </span>
              ) : undefined
            }
            description={item.to === "/whatsapp" ? `WhatsApp: ${stateLabel[wa?.state ?? "disconnected"]}` : item.to === "/interno" && internalUnread > 0 ? `Chat interno: ${internalUnread} ${internalUnread === 1 ? "mensagem não lida" : "mensagens não lidas"}${internalMentions > 0 ? `, ${internalMentions} mencionando você` : ""}` : undefined}
          />
        ))}
      </div>
      <div className="mt-auto flex flex-col gap-1 border-t border-line pt-3">
        <Item item={settingsNav} onNavigate={onNavigate} />
        <UserMenu me={me} />
      </div>
    </nav>
  );
}
