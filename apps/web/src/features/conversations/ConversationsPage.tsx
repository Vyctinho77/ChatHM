import { safeStorage } from "@/lib/storage";
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { AnimatePresence, motion } from "motion/react";
import { MessageSquareText } from "lucide-react";
import { Group, Panel, useDefaultLayout } from "react-resizable-panels";
import { useMediaQuery } from "@/lib/theme";
import { ResizeHandle } from "@/features/shell/AppShell";
import { ChatPanel } from "./ChatPanel";
import { ContactPanel } from "./ContactPanel";
import { TeamThreadPanel } from "@/features/teamthread/TeamThreadPanel";
import { ConversationList } from "./ConversationList";
import { GettingStarted } from "./GettingStarted";
import { InternalChatPanel } from "@/features/internal/InternalChatPanel";
import { useConversations } from "./store";

// Painel sobreposto desliza a partir da direita.
const slideIn = {
  initial: { x: "100%" },
  animate: { x: 0 },
  exit: { x: "100%" },
  transition: { type: "spring", stiffness: 420, damping: 40 },
} as const;

function EmptyChat() {
  return (
    <div className="chat-wallpaper flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-muted">
      <MessageSquareText className="size-12 opacity-40" />
      <p className="text-lg font-medium text-fg">Selecione uma conversa</p>
      <p className="max-w-sm text-sm">
        Conversas novas chegam pela fila da sua equipe. Ao responder, você assume o atendimento.
      </p>
      <GettingStarted />
    </div>
  );
}

/** `internal`: o chat interno ocupa o painel da conversa (a lista de contatos continua ao lado). */
export function ConversationsPage({ internal = false }: { internal?: boolean }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data } = useConversations();
  // Painel lateral da conversa: dados do contato ou conversa da equipe (um de cada vez); fechado por padrão.
  const [side, setSide] = useState<"contact" | "team" | null>(null);
  const contactOpen = side === "contact";
  const teamOpen = side === "team";
  const wide = useMediaQuery("(min-width: 768px)");
  const roomy = useMediaQuery("(min-width: 1280px)");
  const panelIds = side && roomy ? ["list", "chat", "contact"] : ["list", "chat"];
  const layout = useDefaultLayout({ id: "chathm-conversations", storage: safeStorage, panelIds });

  // Atendimento encerrado deixa de existir para a lista: volta para a tela de conversas.
  const conversation = data?.find((c) => c.id === id && c.status !== "closed");
  // Mantém o filtro de fila (?fila=) ao abrir e fechar conversas.
  const { search } = useLocation();
  const select = (cid: string) => navigate({ pathname: `/conversas/${cid}`, search });
  const stale = !!id && !!data && !conversation;
  useEffect(() => {
    if (stale) navigate({ pathname: "/conversas", search }, { replace: true });
  }, [stale, navigate, search]);
  const toggleContact = () => setSide((o) => (o === "contact" ? null : "contact"));
  const toggleTeam = () => setSide((o) => (o === "team" ? null : "team"));
  const closeSide = () => setSide(null);
  const sidePanel = (cv: NonNullable<typeof conversation>) => (teamOpen ? <TeamThreadPanel key={cv.id} conversationId={cv.id} onClose={closeSide} /> : <ContactPanel key={cv.id} conversation={cv} onClose={closeSide} />);

  // Telas pequenas: uma coluna por vez (lista → chat → contato).
  if (!wide) {
    if (internal) return <InternalChatPanel onBack={() => navigate("/conversas")} />;
    if (!conversation) return <ConversationList selectedId={id} onSelect={select} />;
    return (
      <div className="relative h-full overflow-hidden">
        <motion.div
          key={conversation.id}
          className="h-full"
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 38 }}
        >
          <ChatPanel
            conversation={conversation}
            contactOpen={contactOpen}
            onToggleContact={toggleContact}
            teamOpen={teamOpen}
            onToggleTeam={toggleTeam}
            onBack={() => navigate({ pathname: "/conversas", search })}
          />
        </motion.div>
        <AnimatePresence>
          {side && (
            <motion.div key="contact" className="absolute inset-0 z-20" {...slideIn}>
              {sidePanel(conversation)}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  const chat = internal ? (
    <InternalChatPanel />
  ) : conversation ? (
    <motion.div
      key={conversation.id}
      className="h-full"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
    >
      <ChatPanel conversation={conversation} contactOpen={contactOpen} onToggleContact={toggleContact} teamOpen={teamOpen} onToggleTeam={toggleTeam} />
    </motion.div>
  ) : (
    <EmptyChat />
  );

  return (
    <Group orientation="horizontal" defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
      <Panel id="list" defaultSize={380} minSize={300} maxSize={520} groupResizeBehavior="preserve-pixel-size">
        <ConversationList selectedId={id} onSelect={select} />
      </Panel>
      <ResizeHandle />
      <Panel id="chat" minSize={360}>
        {/* Em telas médias o painel de contato sobrepõe o chat sem desmontá-lo (rascunho preservado). */}
        <div className="relative h-full overflow-hidden">
          {chat}
          <AnimatePresence>
            {conversation && side && !roomy && (
              <motion.div
                key="contact"
                className="absolute inset-y-0 right-0 z-20 w-80 border-l border-line shadow-2xl"
                {...slideIn}
              >
                {sidePanel(conversation)}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </Panel>
      {conversation && side && roomy && (
        <>
          <ResizeHandle />
          <Panel id="contact" defaultSize={340} minSize={280} maxSize={480} groupResizeBehavior="preserve-pixel-size">
            <motion.div
              className="h-full"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 38 }}
            >
              {sidePanel(conversation)}
            </motion.div>
          </Panel>
        </>
      )}
    </Group>
  );
}
