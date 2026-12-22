import { safeStorage } from "@/lib/storage";
import { useEffect, useState } from "react";
import { Outlet } from "react-router";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";
import { useMediaQuery } from "@/lib/theme";
import type { Me } from "@/features/auth/api";
import { DEMO } from "@/lib/env";
import { useRealtime } from "@/features/realtime/useRealtime";
import { useAppSounds } from "@/lib/sounds";
import { NoticeHost } from "@/components/NoticeHost";
import { AudioBar } from "@/features/conversations/AudioBar";
import { Sidebar } from "./Sidebar";
import { useVersionCheck } from "./useVersionCheck";
import { TopBar } from "./TopBar";

export function ResizeHandle() {
  return (
    <Separator className="relative w-px bg-line outline-none">
      {/* Área de arrasto um pouco maior que a linha; sem destaque colorido ao passar o mouse ou arrastar. */}
      <span className="absolute inset-y-0 -left-1 -right-1" />
    </Separator>
  );
}

export function AppShell({ me }: { me: Me }) {
  useAppSounds(me.user.id);
  const desktop = useMediaQuery("(min-width: 1024px)");
  const [drawer, setDrawer] = useState(false);
  useRealtime(!DEMO);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);
  useVersionCheck(!DEMO);
  const layout = useDefaultLayout({ id: "chathm-shell", storage: safeStorage });

  return (
    <div className="flex h-full flex-col bg-app">
      <NoticeHost />
      <AudioBar />
      {!desktop && <TopBar onOpenMenu={() => setDrawer(true)} />}

      <div className="min-h-0 flex-1">
        {desktop ? (
          <Group
            orientation="horizontal"
            defaultLayout={layout.defaultLayout}
            onLayoutChanged={layout.onLayoutChanged}
          >
            <Panel id="sidebar" defaultSize="13.75rem" minSize="11.25rem" maxSize="18.75rem" groupResizeBehavior="preserve-pixel-size">
              <Sidebar me={me} />
            </Panel>
            <ResizeHandle />
            <Panel id="main" minSize={480}>
              <Outlet />
            </Panel>
          </Group>
        ) : (
          <>
            <Outlet />
            {drawer && (
              <div className="fixed inset-0 z-40" role="dialog" aria-modal aria-label="Menu">
                <button
                  type="button"
                  aria-label="Fechar menu"
                  className="absolute inset-0 bg-black/50"
                  onClick={() => setDrawer(false)}
                />
                <div className="absolute inset-y-0 left-0 w-72 max-w-[85%] shadow-2xl">
                  <Sidebar me={me} onNavigate={() => setDrawer(false)} />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
