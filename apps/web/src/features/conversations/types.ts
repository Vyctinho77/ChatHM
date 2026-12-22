// Modelos do domínio de atendimento (espelham a API).

/** Chave do segmento ("geral" = fila geral). Os segmentos são configuráveis pelo admin. */
export type SegmentKey = string;

export type SegmentOption = { key: SegmentKey; name: string };
export type TagInfo = { id: string; name: string; inUse?: number };

// Cores dos segmentos iniciais; segmentos criados depois usam a cor padrão.
const segmentStyles: Record<string, { label: string; className: string }> = {
  clientes_novos: { label: "Clientes novos", className: "bg-violet-500/15 text-violet-600 dark:text-violet-300" },
  folha: { label: "Folha de pagamento", className: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  notas: { label: "Emissão de notas", className: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  geral: { label: "Não atribuídos", className: "bg-zinc-500/15 text-muted" },
};
const defaultSegmentClass = "bg-teal-500/15 text-teal-700 dark:text-teal-300";

export const segmentClass = (key: SegmentKey) => segmentStyles[key]?.className ?? defaultSegmentClass;
/** Fila geral = nenhuma equipe identificada. Só se chama "Não atribuídos" enquanto ninguém atende; com responsável, é "Fila geral". */
export const segmentLabel = (c: { segment: SegmentKey; segmentName?: string; assignee?: unknown }) =>
  c.segment === "geral" ? (c.assignee ? "Fila geral" : "Não atribuídos") : c.segmentName ?? segmentStyles[c.segment]?.label ?? c.segment;

export type ConversationStatus = "new" | "in_progress" | "closed";

export type DeliveryStatus = "pending" | "sent" | "delivered" | "read" | "failed";

/** Prévia da mensagem respondida. `id` ausente = a original não está guardada no ChatHM. */
export type Quoted = { id?: string; author: string; fromMe: boolean; kind: string; text: string };

type Base = {
  id: string;
  conversationId: string;
  direction: "in" | "out";
  sentAt: string;
  status?: DeliveryStatus; // apenas mensagens enviadas
  deliveredAt?: string; // recibo de entrega (mensagens enviadas)
  readAt?: string; // recibo de leitura (mensagens enviadas)
  playedAt?: string; // o cliente ouviu a mensagem de voz enviada (recibo "ouvido", separado de "lida")
  authorName?: string; // atendente que enviou (ou, em grupos, quem escreveu)
  authorId?: string; // identidade estável de quem escreveu
  authorRole?: "admin" | "manager" | "agent"; // chat interno: perfil de quem escreveu
  noReceipts?: boolean; // chat interno: sem tiques de entrega/leitura
  mentions?: { id: string; name: string }[]; // chat interno: pessoas citadas com @
  automated?: boolean; // enviada pela IA (envio automático aprovado)
  aiProvider?: string; // claude | chatgpt | grok | gemini | other
  aiMode?: string; // attend: a IA atendeu como um atendente
  aiApp?: string; // nome do aplicativo de IA
  aiAgent?: string; // nome do agente (ex.: HM Financeiro): quando há vários agentes do mesmo provedor
  group?: boolean; // mensagem de grupo: mostra o autor também nas recebidas
  quoted?: Quoted; // esta mensagem responde a outra
  editedAt?: string; // texto editado depois de enviado
  reactions?: { emoji: string; count: number; mine: boolean }[]; // reações à mensagem; mine = a do escritório
  deleted?: boolean; // apagada para todos: o conteúdo some, a marca fica
  historical?: boolean;
  /** Mídia recebida sem arquivo: o download falhou ou foi bloqueado pela verificação de segurança. */
  mediaState?: "failed" | "blocked" | "skipped" | "retrying" | "expired";
};

/** Cartão de contato compartilhado numa mensagem. */
export type SharedContact = { name: string; phones: string[] };

// `url` ausente = mídia recebida cujo arquivo ainda não é baixado (download chega na Fase 4).
export type Message = Base &
  (
    | { kind: "text"; text: string }
    | { kind: "audio"; durationSec: number; waveform?: number[]; url?: string }
    | { kind: "document"; fileName?: string; mimeType?: string; docType?: string; sizeBytes?: number; pages?: number; url?: string; caption?: string }
    | { kind: "image"; url?: string; caption?: string; width?: number; height?: number; hd?: boolean; thumb?: string }
    | { kind: "sticker"; url?: string; width?: number; height?: number; animated?: boolean }
    | { kind: "location"; lat: number; lng: number; name?: string; address?: string; thumb?: string }
    | { kind: "contact"; contacts: SharedContact[] }
    | { kind: "unsupported"; label: string; text?: string }
    | { kind: "conversation"; sharedConversationId: string; caption?: string } // chat interno: cartão de uma conversa de cliente
  );

export type Contact = {
  id: string;
  name: string;
  /** Nome definido pela equipe ou contato salvo na agenda sincronizada. */
  saved?: boolean;
  phone: string;
  company?: string;
  /** CPF ou CNPJ (só dígitos) e id do cliente no Asaas (cus_...): ligam o contato ao cadastro financeiro. */
  taxId?: string;
  asaasId?: string;
  avatarUrl?: string;
  /** "group" = grupo do WhatsApp (o nome é o assunto). */
  kind?: "person" | "group";
  note: string;
};

/** Adiar para toda a equipe ou só para quem pediu. */
export type SnoozeScope = "all" | "me";

export type Conversation = {
  id: string;
  contact: Contact;
  segment: SegmentKey;
  segmentName?: string;
  /** Como a fila foi definida: palavra-chave, conflito entre segmentos ou sem correspondência. */
  classification?: "none" | "keyword" | "conflict";
  status: ConversationStatus;
  snoozedUntil?: string;
  /** A equipe silenciou a IA nesta conversa: nenhum agente escreve. */
  aiMuted?: boolean;
  /** Quem vê a conversa adiada: "all" = para toda a equipe, "me" = só para quem está vendo. */
  snoozedFor?: SnoozeScope;
  participants?: { id: string; name: string }[]; // pessoas incluídas no atendimento (veem e respondem sem assumir)
  assignee?: { id: string; name: string };
  unreadCount: number;
  tags: string[];
  /** Ausente em atendimento recém-iniciado por nós (ainda sem mensagens). */
  lastMessage?: Message;
  /** Primeira mensagem do cliente ainda sem resposta nossa. */
  waitingSince?: string;
};

/** Resultado de mensagem na busca. */
export type MessageHit = {
  id: string;
  conversationId: string;
  contactId: string;
  openConversationId?: string;
  contactName: string;
  direction: "in" | "out";
  kind: string;
  snippet: string;
  sentAt: string;
  closed: boolean;
};

export type ContactRecord = Contact & { conversationId?: string };
export type SearchResult = { contacts: ContactRecord[]; messages: MessageHit[] };

