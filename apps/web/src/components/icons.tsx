import type { ReactElement, SVGProps } from "react";
import { iconShapes, type IconName, type IconShape } from "./icons.data";

/**
 * Ícones próprios do ChatHM, no mesmo uso de antes: `<Search className="size-5" />`. Seguem a cor do texto e são decorativos
 * (escondidos do leitor de tela), a menos que recebam `aria-label`.
 */
export type IconComponent = (props: SVGProps<SVGSVGElement>) => ReactElement;

function icon(name: IconName): IconComponent {
  const { tone, ghost, line, solid, dot }: IconShape = iconShapes[name];
  function Icon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={props["aria-label"] ? undefined : true}
        {...props}
      >
        {tone && <path d={tone} fill="currentColor" fillOpacity={0.16} stroke="none" />}
        {ghost && <path d={ghost} strokeOpacity={0.22} />}
        {line && <path d={line} />}
        {solid && <path d={solid} fill="currentColor" />}
        {dot && <path d={dot} fill="currentColor" stroke="none" />}
      </svg>
    );
  }
  Icon.displayName = name;
  return Icon;
}

export const Ai = icon("Ai");
export const AlertCircle = icon("AlertCircle");
export const ArrowDown = icon("ArrowDown");
export const ArrowLeft = icon("ArrowLeft");
export const Ban = icon("Ban");
export const Bell = icon("Bell");
export const BellOff = icon("BellOff");
export const Bot = icon("Bot");
export const BotOff = icon("BotOff");
export const Building2 = icon("Building2");
export const CalendarDays = icon("CalendarDays");
export const Check = icon("Check");
export const CheckCheck = icon("CheckCheck");
export const ChevronDown = icon("ChevronDown");
export const ChevronLeft = icon("ChevronLeft");
export const ChevronRight = icon("ChevronRight");
export const ChevronUp = icon("ChevronUp");
export const ChevronsUpDown = icon("ChevronsUpDown");
export const Circle = icon("Circle");
export const CircleCheck = icon("CircleCheck");
export const Clock = icon("Clock");
export const Clock3 = icon("Clock3");
export const Contact = icon("Contact");
export const Copy = icon("Copy");
export const CornerUpRight = icon("CornerUpRight");
export const Download = icon("Download");
export const EllipsisVertical = icon("EllipsisVertical");
export const Eye = icon("Eye");
export const EyeOff = icon("EyeOff");
export const FileText = icon("FileText");
export const Flag = icon("Flag");
export const FlaskConical = icon("FlaskConical");
export const Forward = icon("Forward");
export const Hash = icon("Hash");
export const Image = icon("Image");
export const Info = icon("Info");
export const KeyRound = icon("KeyRound");
export const Layers = icon("Layers");
export const Lightbulb = icon("Lightbulb");
export const ListFilter = icon("ListFilter");
export const LoaderCircle = icon("LoaderCircle");
export const Lock = icon("Lock");
export const LogOut = icon("LogOut");
export const MapPin = icon("MapPin");
export const Maximize2 = icon("Maximize2");
export const Menu = icon("Menu");
export const MessageCircle = icon("MessageCircle");
export const MessageSquarePlus = icon("MessageSquarePlus");
export const MessageSquareText = icon("MessageSquareText");
export const MessageSquareWarning = icon("MessageSquareWarning");
export const MessagesSquare = icon("MessagesSquare");
export const Mic = icon("Mic");
export const Monitor = icon("Monitor");
export const Moon = icon("Moon");
export const MoveHorizontal = icon("MoveHorizontal");
export const Palette = icon("Palette");
export const Paperclip = icon("Paperclip");
export const Pause = icon("Pause");
export const PawPrint = icon("PawPrint");
export const Pencil = icon("Pencil");
export const PenLine = icon("PenLine");
export const Phone = icon("Phone");
export const Plane = icon("Plane");
export const Play = icon("Play");
export const Plus = icon("Plus");
export const RefreshCw = icon("RefreshCw");
export const Reply = icon("Reply");
export const RotateCcw = icon("RotateCcw");
export const RotateCw = icon("RotateCw");
export const ScanSearch = icon("ScanSearch");
export const Search = icon("Search");
export const Send = icon("Send");
export const SendHorizontal = icon("SendHorizontal");
export const Settings = icon("Settings");
export const Settings2 = icon("Settings2");
export const Share2 = icon("Share2");
export const ShieldAlert = icon("ShieldAlert");
export const ShieldCheck = icon("ShieldCheck");
export const ShieldOff = icon("ShieldOff");
export const SlidersHorizontal = icon("SlidersHorizontal");
export const Smartphone = icon("Smartphone");
export const Smile = icon("Smile");
export const SmilePlus = icon("SmilePlus");
export const Sparkles = icon("Sparkles");
export const Square = icon("Square");
export const SquarePen = icon("SquarePen");
export const Sticker = icon("Sticker");
export const StickyNote = icon("StickyNote");
export const Sun = icon("Sun");
export const Tag = icon("Tag");
export const Tags = icon("Tags");
export const Trash2 = icon("Trash2");
export const TriangleAlert = icon("TriangleAlert");
export const Trophy = icon("Trophy");
export const UserPlus = icon("UserPlus");
export const UserRound = icon("UserRound");
export const UserRoundPlus = icon("UserRoundPlus");
export const Users = icon("Users");
export const UsersRound = icon("UsersRound");
export const UtensilsCrossed = icon("UtensilsCrossed");
export const Volume2 = icon("Volume2");
export const VolumeX = icon("VolumeX");
export const ZoomIn = icon("ZoomIn");
export const ZoomOut = icon("ZoomOut");
export const X = icon("X");
