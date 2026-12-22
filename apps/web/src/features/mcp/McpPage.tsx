import { Page, PageHeader } from "@/components/list";
import { DEMO } from "@/lib/env";
import { AiAccessCard } from "./AiAccessCard";
import { WebhookCard } from "./WebhookCard";
import { McpHelp } from "./McpHelp";
import { useMe } from "@/features/auth/api";

export function McpPage() {
  const { data: me } = useMe();
  return (
    <Page>
      <PageHeader title="MCP" actions={me && <McpHelp key={me.user.id} userId={me.user.id} />} />
      <div className="mx-auto max-w-4xl px-4 py-5 sm:px-6 [&>section]:border-t-0 [&>section]:pt-0">
        <p className="mb-5 text-[13px] text-muted">Assistentes de IA e acessos ao ChatHM.</p>
        {DEMO ? <p className="text-sm text-muted">Indisponível na demonstração.</p> : <AiAccessCard />}
        {!DEMO && me?.user.role === "admin" && (
          <div className="mt-8 border-t border-line pt-6">
            <WebhookCard />
          </div>
        )}
      </div>
    </Page>
  );
}
