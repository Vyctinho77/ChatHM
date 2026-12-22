/**
 * Desenho dos ícones do ChatHM (grade 24×24). Arquivo de origem no Figma: "ChatHM – Ícones" (docs/icones.md).
 * Cada ícone é feito de até cinco camadas, todas na cor do texto:
 *  - tone: preenchimento suave, o "corpo" do ícone;
 *  - line: traço principal (aceita `fill-*` e `strokeWidth` de quem usa);
 *  - solid: forma cheia com traço (play, pausa, parar);
 *  - dot: detalhes cheios sem traço (olhos, pontos);
 *  - ghost: traço apagado (trilho do carregando).
 */
export interface IconShape {
  tone?: string;
  line?: string;
  solid?: string;
  dot?: string;
  ghost?: string;
}

const n = (v: number) => +v.toFixed(3);
/** Círculo. */
const o = (cx: number, cy: number, r: number) => `M${n(cx - r)} ${cy}a${r} ${r} 0 1 0 ${n(2 * r)} 0a${r} ${r} 0 1 0 ${n(-2 * r)} 0Z`;
/** Retângulo de cantos arredondados. */
const rect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${n(x + r)} ${y}h${n(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${n(2 * r - w)}a${r} ${r} 0 0 1 ${-r} ${-r}v${n(2 * r - h)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
/** Corpo suave + contorno iguais, com traços extras por cima. */
const body = (shape: string, extra = "", dot?: string): IconShape => ({ tone: shape, line: shape + extra, dot });

// O balão é a silhueta do logo: quadrado de cantos redondos com o bico no meio, virado para baixo (em cima, no tamanho pequeno, parecia uma prancheta).
const BUBBLE = "M6.5 18.5h2.3a2 2 0 0 1 1.5.7l.95 1.1a1 1 0 0 0 1.5 0l.95-1.1a2 2 0 0 1 1.5-.7h2.3a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3h-11a3 3 0 0 0-3 3v8.5a3 3 0 0 0 3 3Z";
const BUBBLE_FRONT =
  "M10.5 17.5h1.6a1.5 1.5 0 0 1 1.1.5l.8.9a1 1 0 0 0 1.5 0l.8-.9a1.5 1.5 0 0 1 1.1-.5H19a2 2 0 0 0 2-2v-5A2.5 2.5 0 0 0 18.5 8H11a2.5 2.5 0 0 0-2.5 2.5v5a2 2 0 0 0 2 2Z";
const RING = o(12, 12, 8.5);
const LENS = o(11, 11, 6.75);
const LENS_HANDLE = "M16 16l4.5 4.5";
const SHIELD =
  "M10.9 3.6a3 3 0 0 1 2.2 0l4.5 1.7a2.6 2.6 0 0 1 1.7 2.4v4c0 4.2-2.8 7.2-6.2 8.6a2.9 2.9 0 0 1-2.2 0c-3.4-1.4-6.2-4.4-6.2-8.6v-4a2.6 2.6 0 0 1 1.7-2.4Z";
const SLASH = "M4 4l16 16";
const PENCIL = "M4 20l1-4.3L15.8 4.9a2.33 2.33 0 0 1 3.3 3.3L8.3 19Z";
const PENCIL_CUT = "M13.5 7.2l3.3 3.3";
const EYE =
  "M3.3 13.1a2.3 2.3 0 0 1 0-2.2C5 7.7 8.2 5.5 12 5.5s7 2.2 8.7 5.4a2.3 2.3 0 0 1 0 2.2C19 16.3 15.8 18.5 12 18.5s-7-2.2-8.7-5.4Z";
const BOT = rect(4.5, 8, 15, 11.5, 4);
const BOT_EARS = "M12 8V5.5M2.25 12.5V15M21.75 12.5V15";
const BOT_DOTS = o(12, 4, 1.5) + o(9.3, 13.7, 1.25) + o(14.7, 13.7, 1.25);
const BELL = "M6 10.5a6 6 0 0 1 12 0c0 3 .8 4.2 1.6 5.2.7.9.1 2.3-1.1 2.3H5.5c-1.2 0-1.8-1.4-1.1-2.3C5.2 14.7 6 13.5 6 10.5Z";
const BELL_CLAPPER = "M10 20.8c1.2.6 2.8.6 4 0";
const SPEAKER =
  "M4 10.5A1.5 1.5 0 0 1 5.5 9h2l3.7-3.2a1.1 1.1 0 0 1 1.8.8v10.8a1.1 1.1 0 0 1-1.8.8L7.5 15h-2A1.5 1.5 0 0 1 4 13.5Z";
const PERSON_BODY = "M5.2 18.2c.7-2.6 3.4-4.2 6.8-4.2s6.1 1.6 6.8 4.2c.3 1.2-.6 2.3-1.8 2.3H7c-1.2 0-2.1-1.1-1.8-2.3Z";
const PERSON_LEFT = "M3.7 18.2c.6-2.6 3.1-4.2 6.3-4.2s5.7 1.6 6.3 4.2c.3 1.2-.6 2.3-1.8 2.3h-9c-1.2 0-2.1-1.1-1.8-2.3Z";
const PEOPLE_FRONT = "M3 18.3c.5-2.4 2.9-3.8 6-3.8s5.5 1.4 6 3.8c.2 1.1-.6 2.2-1.7 2.2H4.7c-1.1 0-1.9-1.1-1.7-2.2Z";

const people: IconShape = {
  tone: PEOPLE_FRONT + o(9, 8.5, 3.25),
  line: `${o(9, 8.5, 3.25)}${PEOPLE_FRONT}M15.5 5.4a3.25 3.25 0 0 1 0 6.2M17.8 14.8c1.7.6 2.9 1.8 3.2 3.5.2 1-.4 1.9-1.3 2.1`,
};
const personPlus: IconShape = {
  tone: PERSON_LEFT + o(10, 7.5, 3.5),
  line: `${o(10, 7.5, 3.5)}${PERSON_LEFT}M19 5.5v5M16.5 8h5`,
};
const clock = body(RING, "M12 7.5V12l3 2");

export const iconShapes = {
  // Identidade da IA: moldura de leitura com a estrela no centro e o brilho no canto.
  Ai: body(
    "M11.5 7.5c.45 3 2 4.55 5 5-3 .45-4.55 2-5 5-.45-3-2-4.55-5-5 3-.45 4.55-2 5-5Z",
    "M8 3.5H6.5a3 3 0 0 0-3 3V8M3.5 16v1.5a3 3 0 0 0 3 3H8M16 20.5h1.5a3 3 0 0 0 3-3V16",
    "M19 1.8c.32 2 1.2 2.88 3.2 3.2-2 .32-2.88 1.2-3.2 3.2-.32-2-1.2-2.88-3.2-3.2 2-.32 2.88-1.2 3.2-3.2Z",
  ),
  AlertCircle: body(RING, "M12 7.5v5", o(12, 15.9, 1.15)),
  ArrowDown: { line: "M12 5v14M6 13l6 6 6-6" },
  ArrowLeft: { line: "M19 12H5M11 6l-6 6 6 6" },
  Ban: body(RING, "M6 6l12 12"),
  Bell: body(BELL, BELL_CLAPPER),
  BellOff: body(BELL, BELL_CLAPPER + SLASH),
  Bot: body(BOT, BOT_EARS, BOT_DOTS),
  BotOff: body(BOT, BOT_EARS + SLASH, BOT_DOTS),
  Building2: {
    tone: rect(5, 3.5, 9.5, 17, 2.5),
    line: "M5 20.5V6a2.5 2.5 0 0 1 2.5-2.5H12A2.5 2.5 0 0 1 14.5 6v14.5M14.5 10H17a2.5 2.5 0 0 1 2.5 2.5v8M3.5 20.5h17M8.5 8H11M8.5 12H11M8.5 16H11",
  },
  CalendarDays: body(
    rect(4, 5, 16, 15.5, 3.5),
    "M4 10h16M8.5 3v4M15.5 3v4",
    o(8.3, 13.6, 1.1) + o(12, 13.6, 1.1) + o(15.7, 13.6, 1.1) + o(8.3, 17, 1.1) + o(12, 17, 1.1),
  ),
  Check: { line: "M5 12.8l4.4 4.2L19 7.5" },
  CheckCheck: { line: "M2.5 12.8l4 4 9-9.3M12 16.2l.6.6 8.9-9.3" },
  ChevronDown: { line: "M6.5 9.25L12 14.75l5.5-5.5" },
  ChevronLeft: { line: "M14.75 6.5L9.25 12l5.5 5.5" },
  ChevronRight: { line: "M9.25 6.5l5.5 5.5-5.5 5.5" },
  ChevronUp: { line: "M6.5 14.75L12 9.25l5.5 5.5" },
  ChevronsUpDown: { line: "M8 9.5l4-4 4 4M8 14.5l4 4 4-4" },
  Circle: { line: RING },
  CircleCheck: body(RING, "M8.3 12.3l2.6 2.5 4.8-5.1"),
  Clock: clock,
  Clock3: clock,
  Contact: body(rect(3, 5, 18, 14, 3.5), `${o(8.75, 10.2, 1.75)}M5.9 15.5c.4-1.2 1.4-1.9 2.85-1.9s2.45.7 2.85 1.9M15 10h2.75M15 14h2.75`),
  Copy: body(rect(8.5, 8.5, 12, 12, 3.5), "M15.5 5.6a3 3 0 0 0-2.7-2.1H7A3.5 3.5 0 0 0 3.5 7v5.8a3 3 0 0 0 2.1 2.7"),
  CornerUpRight: { line: "M15 5l4.5 4.5L15 14M19.5 9.5H10A5.5 5.5 0 0 0 4.5 15v4" },
  Download: { line: "M12 4v11M7.5 10.5L12 15l4.5-4.5M4.5 16v1A3.5 3.5 0 0 0 8 20.5h8a3.5 3.5 0 0 0 3.5-3.5v-1" },
  EllipsisVertical: { dot: o(12, 5.5, 1.65) + o(12, 12, 1.65) + o(12, 18.5, 1.65) },
  Eye: body(EYE, o(12, 12, 2.75)),
  EyeOff: body(EYE, o(12, 12, 2.75) + SLASH),
  FileText: body(
    "M8 3.5h5.5L19 9v8.5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3Z",
    "M13.5 3.5V7a2 2 0 0 0 2 2H19M8.5 13h7M8.5 16.5H13",
  ),
  Flag: {
    tone: "M5.5 5c2-1.3 4-1.3 6.5 0s4.5 1.3 6.5 0v9c-2 1.3-4 1.3-6.5 0s-4.5-1.3-6.5 0Z",
    line: "M5.5 21V5c2-1.3 4-1.3 6.5 0s4.5 1.3 6.5 0v9c-2 1.3-4 1.3-6.5 0s-4.5-1.3-6.5 0",
  },
  FlaskConical: {
    tone: "M7 14.5h10l2.5 3a2.2 2.2 0 0 1-1.9 3H6.4a2.2 2.2 0 0 1-1.9-3Z",
    line: "M9.5 3.5V9l-5 8.3a2.2 2.2 0 0 0 1.9 3.2h11.2a2.2 2.2 0 0 0 1.9-3.2L14.5 9V3.5M8 3.5h8M7 14h10",
  },
  Forward: { line: "M14.5 6l5 5-5 5M19.5 11H10a5.5 5.5 0 0 0-5.5 5.5V18" },
  Hash: { line: "M9.5 4l-2 16M16.5 4l-2 16M4.5 9H20M4 15h15.5" },
  Image: body(
    rect(3.5, 4.5, 17, 15, 3.5),
    `${o(8.75, 9.5, 1.5)}M4 16.5l3.6-3.3a2 2 0 0 1 2.8.1l5.6 6.1M14 15.5l1.5-1.4a2 2 0 0 1 2.7 0l2.3 2.1`,
  ),
  Info: body(RING, "M12 11.5V16", o(12, 8.1, 1.15)),
  KeyRound: body(o(8.5, 15.5, 4.75), "M12 12l8-8M16.25 7.75l2.75 2.75", o(7.8, 16.2, 1.2)),
  Layers: body(
    "M10.7 4a2.9 2.9 0 0 1 2.6 0l6.2 3.1a1 1 0 0 1 0 1.8L13.3 12a2.9 2.9 0 0 1-2.6 0L4.5 8.9a1 1 0 0 1 0-1.8Z",
    "M4 12.5l6.7 3.4a2.9 2.9 0 0 0 2.6 0l6.7-3.4M4 16.5l6.7 3.4a2.9 2.9 0 0 0 2.6 0l6.7-3.4",
  ),
  Lightbulb: body("M9 17c0-1.5-.8-2.5-1.7-3.5a6.5 6.5 0 1 1 9.4 0C15.8 14.5 15 15.5 15 17Z", "M10 20.5h4"),
  ListFilter: { line: "M4 7h16M7 12h10M10 17h4" },
  LoaderCircle: { ghost: o(12, 12, 8.25), line: "M12 3.75A8.25 8.25 0 0 1 20.25 12" },
  Lock: body(rect(5, 10.5, 14, 10, 3), "M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2"),
  LogOut: { line: "M10.5 4h-3A3.5 3.5 0 0 0 4 7.5v9A3.5 3.5 0 0 0 7.5 20h3M10 12h10.5M16.5 8l4 4-4 4" },
  MapPin: body(
    "M12 21c-.7 0-1.3-.3-1.8-.8C7.5 17.3 5 14 5 10.3a7 7 0 0 1 14 0c0 3.7-2.5 7-5.2 9.9-.5.5-1.1.8-1.8.8Z",
    o(12, 10.2, 2.4),
  ),
  Maximize2: { line: "M14 4.5h5.5V10M19.5 4.5l-6 6M10 19.5H4.5V14M4.5 19.5l6-6" },
  Menu: { line: "M4.5 7h15M4.5 12h10M4.5 17h15" },
  MessageCircle: body(BUBBLE, "", o(8.4, 11.2, 1.2) + o(12, 11.2, 1.2) + o(15.6, 11.2, 1.2)),
  MessageSquarePlus: body(BUBBLE, "M12 8.2v6M9 11.2h6"),
  MessageSquareText: body(BUBBLE, "M8 9.5h8M8 13h5"),
  MessageSquareWarning: body(BUBBLE, "M12 7.4v3.9", o(12, 14.6, 1.15)),
  MessagesSquare: body(BUBBLE_FRONT, "M5.5 14A2.5 2.5 0 0 1 3 11.5v-5a3 3 0 0 1 3-3h8.5A3 3 0 0 1 17.1 5"),
  Mic: body(rect(8.75, 3, 6.5, 11.5, 3.25), "M5 11.5a7 7 0 0 0 14 0M12 18.5V21"),
  Monitor: body(rect(3, 4.5, 18, 12, 3), "M12 16.5V20M8.5 20h7"),
  Moon: body("M20 14.2A8.3 8.3 0 1 1 9.8 4 6.8 6.8 0 0 0 20 14.2Z"),
  MoveHorizontal: { line: "M7.5 7.5L3 12l4.5 4.5M16.5 7.5L21 12l-4.5 4.5M3 12h18" },
  Palette: body(
    "M12 3.5a8.5 8.5 0 0 0 0 17c1.5 0 2.3-1 2.3-2.2 0-1.4-.8-1.9-.8-2.9 0-.9.7-1.4 1.6-1.4h2.2c1.9 0 3.2-1.3 3.2-3.2 0-4.1-3.8-7.3-8.5-7.3Z",
    "",
    o(7.8, 12, 1.25) + o(10.2, 7.9, 1.25) + o(15, 8.1, 1.25),
  ),
  Paperclip: {
    line: "M19.5 11.2L11.7 19a5 5 0 0 1-7.1-7.1l8-8a3.33 3.33 0 0 1 4.7 4.7l-8 8a1.66 1.66 0 0 1-2.35-2.35l7.35-7.35",
  },
  Pause: { solid: rect(6.5, 5.5, 3.5, 13, 1.2) + rect(14, 5.5, 3.5, 13, 1.2) },
  PawPrint: body(
    "M12 12c2.2 0 5 2.9 5 5.2 0 1.6-1.2 2.8-2.7 2.8-.9 0-1.5-.4-2.3-.4s-1.4.4-2.3.4C8.2 20 7 18.8 7 17.2 7 14.9 9.8 12 12 12Z",
    o(5.2, 11.5, 1.6) + o(9.2, 6.5, 1.8) + o(14.8, 6.5, 1.8) + o(18.8, 11.5, 1.6),
  ),
  Pencil: body(PENCIL, PENCIL_CUT),
  PenLine: body(PENCIL, `${PENCIL_CUT}M13.5 20h7`),
  Phone: body(
    "M7.6 4.2c.8-.3 1.7.1 2.1.9l1.1 2.5c.3.7.1 1.5-.5 2l-1 .9c.9 1.9 2.4 3.4 4.3 4.3l.9-1c.5-.6 1.3-.8 2-.5l2.5 1.1c.8.4 1.2 1.3.9 2.1-.6 2-2.4 3.2-4.4 3C9.7 18.9 5.1 14.3 4.5 8.5c-.2-2 1.1-3.7 3.1-4.3Z",
  ),
  Plane: body(
    "M20 4c-1-1-2.6-.8-3.5.1L13.5 7l-8-2L4 6.5l6 4-3 3-2.5-.5-1 1 4 2.5 2.5 4 1-1-.5-2.5 3-3 4 6 1.5-1.5-2-8 2.9-3C20.8 6.6 21 5 20 4Z",
  ),
  Play: { solid: "M7.5 6.2a1.7 1.7 0 0 1 2.6-1.4l8.6 5.8a1.7 1.7 0 0 1 0 2.8l-8.6 5.8a1.7 1.7 0 0 1-2.6-1.4Z" },
  Plus: { line: "M12 5.5v13M5.5 12h13" },
  RefreshCw: { line: "M20 4.5V9h-4.5M19.7 9A8.25 8.25 0 0 0 4.5 8.5M4 19.5V15h4.5M4.3 15a8.25 8.25 0 0 0 15.2.5" },
  Reply: { line: "M9.5 6l-5 5 5 5M4.5 11H14a5.5 5.5 0 0 1 5.5 5.5V18" },
  RotateCcw: { line: "M4 4.5V9h4.5M4.3 9a8.25 8.25 0 1 1-.55 3.5" },
  RotateCw: { line: "M20 4.5V9h-4.5M19.7 9a8.25 8.25 0 1 0 .55 3.5" },
  ScanSearch: {
    tone: o(12.5, 12.5, 4),
    line: `M3.5 8V6.5a3 3 0 0 1 3-3H8M16 3.5h1.5a3 3 0 0 1 3 3V8M8 20.5H6.5a3 3 0 0 1-3-3V16${o(12.5, 12.5, 4)}M15.5 15.5l5 5`,
  },
  Search: body(LENS, LENS_HANDLE),
  Send: body(
    "M19.2 3.6L4.3 8.8a1.3 1.3 0 0 0 0 2.4l6 2.5 2.5 6a1.3 1.3 0 0 0 2.4 0l5.2-14.9a1 1 0 0 0-1.2-1.2Z",
    "M10.3 13.7l4-4",
  ),
  SendHorizontal: body(
    "M5.6 4.7l13.6 5.9a1.5 1.5 0 0 1 0 2.8L5.6 19.3a1.4 1.4 0 0 1-1.9-1.7l2-5.6-2-5.6a1.4 1.4 0 0 1 1.9-1.7Z",
    "M5.7 12h6.3",
  ),
  Settings: body(
    "M10.5 3.6a3 3 0 0 1 3 0l4.8 2.8A3 3 0 0 1 19.8 9v6a3 3 0 0 1-1.5 2.6l-4.8 2.8a3 3 0 0 1-3 0l-4.8-2.8A3 3 0 0 1 4.2 15V9a3 3 0 0 1 1.5-2.6Z",
    o(12, 12, 3),
  ),
  Settings2: body(o(16, 7.5, 3) + o(8, 16.5, 3), "M4 7.5h9M11 16.5h9"),
  Share2: body(o(6.5, 12, 2.75) + o(17, 6, 2.75) + o(17, 18, 2.75), "M9 10.7l5.6-3.3M9 13.3l5.6 3.3"),
  ShieldAlert: body(SHIELD, "M12 8v4", o(12, 15.3, 1.15)),
  ShieldCheck: body(SHIELD, "M8.7 11.9l2.3 2.3 4.3-4.6"),
  ShieldOff: body(SHIELD, SLASH),
  SlidersHorizontal: body(o(15, 7.5, 2.5) + o(9, 16.5, 2.5), "M4 7.5h8.5M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20"),
  Smartphone: body(rect(6.5, 3, 11, 18, 3.2), "M10.8 17.6h2.4"),
  Smile: body(RING, "M8.3 14c.8 1.4 2.1 2.1 3.7 2.1s2.9-.7 3.7-2.1", o(9, 9.8, 1.2) + o(15, 9.8, 1.2)),
  SmilePlus: {
    tone: RING,
    line: "M20.3 10.3A8.5 8.5 0 1 1 13.7 3.7M8.3 14c.8 1.4 2.1 2.1 3.7 2.1s2.9-.7 3.7-2.1M18.5 3v5M16 5.5h5",
    dot: o(9, 9.8, 1.2) + o(15, 9.8, 1.2),
  },
  Sparkles: body(
    "M10.5 5c.65 4.5 3 6.85 7.5 7.5-4.5.65-6.85 3-7.5 7.5-.65-4.5-3-6.85-7.5-7.5 4.5-.65 6.85-3 7.5-7.5Z",
    "M18.5 3v4M16.5 5h4",
    o(19, 18.8, 1.2),
  ),
  Square: { solid: rect(6.5, 6.5, 11, 11, 2) },
  SquarePen: {
    tone: rect(4, 4.5, 15.5, 15.5, 3.5),
    line: "M12 4.5H7.5A3.5 3.5 0 0 0 4 8v8.5A3.5 3.5 0 0 0 7.5 20H16a3.5 3.5 0 0 0 3.5-3.5V12M9.5 14.5l.6-2.9L17.7 4A1.63 1.63 0 0 1 20 6.3l-7.6 7.6Z",
  },
  Sticker: body(
    "M9.5 4h5A5.5 5.5 0 0 1 20 9.5V13l-7 7H9.5A5.5 5.5 0 0 1 4 14.5v-5A5.5 5.5 0 0 1 9.5 4Z",
    "M20 13h-2.5a4.5 4.5 0 0 0-4.5 4.5V20",
    o(9, 9.8, 1.2) + o(14.5, 9.8, 1.2),
  ),
  StickyNote: body(
    "M7.5 4h9A3.5 3.5 0 0 1 20 7.5V14l-6 6H7.5A3.5 3.5 0 0 1 4 16.5v-9A3.5 3.5 0 0 1 7.5 4Z",
    "M20 14h-3a3 3 0 0 0-3 3v3M8 9h8M8 13h3.5",
  ),
  Sun: body(
    o(12, 12, 4),
    "M12 2.75v1.75M12 19.5v1.75M2.75 12H4.5M19.5 12h1.75M5.45 5.45L6.7 6.7M17.3 17.3l1.25 1.25M5.45 18.55L6.7 17.3M17.3 6.7l1.25-1.25",
  ),
  Tag: body(
    "M4 6.5A2.5 2.5 0 0 1 6.5 4h5a3 3 0 0 1 2.1.9l6 6a2.5 2.5 0 0 1 0 3.5l-5.2 5.2a2.5 2.5 0 0 1-3.5 0l-6-6A3 3 0 0 1 4 11.5Z",
    "",
    o(8.5, 8.5, 1.4),
  ),
  Tags: body(
    "M3 7.5A2.5 2.5 0 0 1 5.5 5h4a3 3 0 0 1 2.1.9l5 5a2.5 2.5 0 0 1 0 3.5l-4.2 4.2a2.5 2.5 0 0 1-3.5 0l-5-5A3 3 0 0 1 3 11.5Z",
    "M15 5.5l5 5.1a2.8 2.8 0 0 1 0 3.9l-3.8 3.9",
    o(7.3, 9.3, 1.35),
  ),
  Trash2: body(
    "M6 7.5l.8 10.3a3 3 0 0 0 3 2.7h4.4a3 3 0 0 0 3-2.7L18 7.5",
    "M4 7.5h16M9 7.5V6a2.5 2.5 0 0 1 2.5-2.5h1A2.5 2.5 0 0 1 15 6v1.5M10.3 11.5v5M13.7 11.5v5",
  ),
  TriangleAlert: body(
    "M9.6 4.9a2.8 2.8 0 0 1 4.8 0l6 10.4a2.8 2.8 0 0 1-2.4 4.2H6a2.8 2.8 0 0 1-2.4-4.2Z",
    "M12 8.8v4",
    o(12, 16, 1.15),
  ),
  Trophy: body(
    "M7.5 4h9v6a4.5 4.5 0 0 1-9 0Z",
    "M7.5 5.5h-3V7a3.5 3.5 0 0 0 3.3 3.5M16.5 5.5h3V7a3.5 3.5 0 0 1-3.3 3.5M12 14.5v3M8.5 20.5c0-1.7 1.2-3 3.5-3s3.5 1.3 3.5 3Z",
  ),
  UserPlus: personPlus,
  UserRound: { tone: PERSON_BODY + o(12, 7.5, 3.75), line: o(12, 7.5, 3.75) + PERSON_BODY },
  UserRoundPlus: personPlus,
  Users: people,
  UsersRound: people,
  UtensilsCrossed: {
    tone: "M17.5 3.5c-2.5 1-4 4-4 7.5v2.5h4Z",
    line: "M8 3.5v17M5 3.5V8a3 3 0 0 0 6 0V3.5M17.5 20.5v-17c-2.5 1-4 4-4 7.5v2.5h4",
  },
  Volume2: body(SPEAKER, "M16 9.3a4 4 0 0 1 0 5.4M18.7 6.8a7.5 7.5 0 0 1 0 10.4"),
  VolumeX: body(SPEAKER, "M16.5 9.8l4.4 4.4M20.9 9.8l-4.4 4.4"),
  X: { line: "M6.5 6.5l11 11M17.5 6.5l-11 11" },
  ZoomIn: body(LENS, `${LENS_HANDLE}M11 8.5v5M8.5 11h5`),
  ZoomOut: body(LENS, `${LENS_HANDLE}M8.5 11h5`),
} satisfies Record<string, IconShape>;

export type IconName = keyof typeof iconShapes;
