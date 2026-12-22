import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Mic, Pause, Play } from "@/components/icons";
import { Avatar } from "@/components/Avatar";
import { cn } from "@/lib/cn";
import { formatDuration, formatTime } from "@/lib/format";
import { markHeard, useHeard } from "./audioHeard";
import { playableUrl, seekTrack, toggleTrack, useAudioView } from "./audioEngine";
import { decodeWave, shapeWave, speechWave } from "./waveform";

const DEMO = import.meta.env.VITE_DEMO === "1";

/**
 * Player de mensagem de voz: foto de quem enviou com o ícone de microfone, play e barras finas, tudo
 * centralizado na altura do meio da foto. A foto fica do lado de dentro da conversa: à direita no recebido (microfone verde
 * enquanto não ouvido, azul depois de ouvido, guardado neste navegador) e à esquerda no enviado (cor neutra).
 * Com `url` usa <audio>. Sem arquivo: na demonstração simula a reprodução; no app real o áudio
 * fica indisponível até o download (Fase 4).
 */
export function AudioPlayer({
  id,
  conversationId,
  label,
  durationSec,
  waveform,
  url,
  outgoing,
  playedAt,
  metadata,
  avatarName,
  avatarSrc,
  group,
}: {
  /** Id da mensagem: é por ele que o ChatHM lembra que o áudio já foi ouvido. */
  id: string;
  /** Conversa e nome do contato: o controle em segundo plano (AudioBar) mostra de quem é o áudio e volta para ele. */
  conversationId: string;
  label: string;
  durationSec: number;
  waveform?: number[];
  url?: string;
  outgoing?: boolean;
  /** Enviado: quando o cliente ouviu (recibo "ouvido" do WhatsApp, separado de "lido"). */
  playedAt?: string;
  metadata?: ReactNode;
  /** Quem enviou: foto (ou iniciais) ao lado do balão. */
  avatarName: string;
  avatarSrc?: string;
  group?: boolean;
}) {
  const waveBox = useRef<HTMLDivElement>(null);
  const heard = useHeard(id);

  // O <audio> não fica aqui (ver audioEngine.ts): o som segue ao sair da conversa. O balão só mostra e comanda.
  const view = useAudioView(id);
  const src = url ? playableUrl(url) : undefined;

  // Onda: a do provedor (realçada) → a decodificada do arquivo quando o áudio aparece na tela → uma parecida com fala.
  const [decoded, setDecoded] = useState<number[] | null>(null);
  const needsDecode = !waveform?.length && !!url;
  useEffect(() => {
    const el = waveBox.current;
    if (!needsDecode || !url || !el || typeof IntersectionObserver === "undefined") return;
    let cancelled = false;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      void decodeWave(src ?? url).then((w) => {
        if (!cancelled && w) setDecoded(w);
      });
    });
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- decodifica uma vez, quando o áudio aparece na tela
  }, [needsDecode, url]);
  const bars = useMemo(() => (waveform?.length ? shapeWave(waveform) : (decoded ?? speechWave(id))), [waveform, decoded, id]);

  const unavailable = !url && !DEMO;
  // Sem arquivo (só na demonstração) a reprodução é simulada aqui; com arquivo, vem do audioEngine.
  const [simPlaying, setSimPlaying] = useState(false);
  const [simPos, setSimPos] = useState(0); // segundos
  const playing = url ? view.playing : simPlaying;
  const pos = url ? view.pos : simPos;
  const failed = url ? view.failed : false;

  // Enviado: branco até o cliente ouvir; depois azul claro. Recebido: verde até eu ouvir; depois azul.
  const tone = outgoing
    ? playedAt
      ? { text: "text-audio-played-out", on: "bg-audio-played-out", off: "bg-audio-played-out/60", ring: "ring-out" }
      : { text: "text-out-fg", on: "bg-out-fg", off: "bg-out-fg/40", ring: "ring-out" }
    : // Recebido: play e barras cinza como no WhatsApp; só o microfone da foto indica ouvido (azul) ou novo (verde).
      { text: heard ? "text-audio-heard" : "text-audio-new", play: "text-audio-wave", on: "bg-audio-wave", off: "bg-audio-wave-off", ring: "ring-in" };

  useEffect(() => {
    if (!simPlaying || url) return;
    const started = performance.now() - simPos * 1000;
    let raf = 0;
    const tick = () => {
      const t = (performance.now() - started) / 1000;
      if (t >= durationSec) {
        setSimPos(0);
        setSimPlaying(false);
        return;
      }
      setSimPos(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reinicia só ao tocar/pausar
  }, [simPlaying, url, durationSec]);

  function toggle() {
    if (!outgoing) markHeard(id);
    if (url) {
      toggleTrack({ id, conversationId, url, label, durationSec, outgoing: !!outgoing, avatarName, avatarSrc, group, wave: bars });
      return; // o estado "tocando" vem do audioEngine
    }
    setSimPlaying((p) => !p);
  }

  function seek(fraction: number) {
    const t = fraction * durationSec;
    if (url) seekTrack({ id }, t);
    else setSimPos(t);
  }

  const progress = durationSec ? pos / durationSec : 0;

  const status = outgoing
    ? playedAt
      ? `Ouvido pelo cliente às ${formatTime(playedAt)}`
      : "Ainda não ouvido pelo cliente"
    : heard
      ? "Áudio já ouvido"
      : "Áudio ainda não ouvido";

  // Foto, play e ondas têm 40 px de altura e começam na mesma linha: o centro de cada um é o meio da foto.
  const avatar = (
    <span className="relative h-10 shrink-0" title={status}>
      <Avatar name={avatarName} src={avatarSrc} group={group} size="md" />
      <span className={cn("absolute -bottom-0.5 flex size-[1.125rem] items-center justify-center rounded-full bg-in ring-2", outgoing ? "-right-1.5" : "-left-1.5", tone.ring)}>
        <Mic className={cn("size-3", outgoing ? (playedAt ? "text-audio-heard" : "text-out") : tone.text)} strokeWidth={2.75} aria-hidden />
      </span>
      <span className="sr-only">{status}</span>
    </span>
  );

  return (
    <div className="flex w-72 min-w-0 max-w-full items-start gap-2 py-0.5">
      {outgoing && avatar}
      <div className="flex h-10 shrink-0 items-center">
        <button
          type="button"
          onClick={toggle}
          disabled={unavailable}
          aria-label={playing ? "Pausar áudio" : "Reproduzir áudio"}
          title={unavailable ? "Reprodução disponível quando o download de mídias for ativado (Fase 4)" : undefined}
          className={cn(
            "inline-flex size-8 items-center justify-center rounded-full hover:bg-black/10 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/10",
            "play" in tone ? tone.play : tone.text,
          )}
        >
          {playing ? <Pause className="size-[1.125rem] fill-current" strokeLinejoin="round" strokeWidth={3} /> : <Play className="size-[1.125rem] fill-current" strokeLinejoin="round" strokeWidth={3} />}
        </button>
      </div>
      <div className="min-w-0 flex-1">
        <div
          ref={waveBox}
          role="slider"
          tabIndex={0}
          aria-label="Posição do áudio"
          aria-valuemin={0}
          aria-valuemax={Math.round(durationSec)}
          aria-valuenow={Math.round(pos)}
          className="flex h-10 cursor-pointer items-center justify-between overflow-hidden"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            seek((e.clientX - r.left) / r.width);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") seek(Math.min(1, progress + 0.1));
            if (e.key === "ArrowLeft") seek(Math.max(0, progress - 0.1));
          }}
        >
          {bars.map((h, i) => (
            <span
              key={i}
              className={cn("w-[2px] shrink-0 rounded-full", i / bars.length < progress ? tone.on : tone.off)}
              style={{ height: `${Math.round(14 + h * 40)}%` }}
            />
          ))}
        </div>
        {failed && url && (
          <p className="text-[length:calc(0.6875*var(--chat-rem))] leading-tight text-danger" role="alert">
            Este aparelho não consegue tocar este áudio.{" "}
            <a href={url} download className="underline">
              Baixar
            </a>
          </p>
        )}
        <div className="flex items-end justify-between gap-2">
          <span className="text-[length:calc(0.6875*var(--chat-rem))] tabular-nums opacity-75">{formatDuration(playing || pos ? pos : durationSec)}</span>
          {metadata}
        </div>
      </div>
      {!outgoing && avatar}
    </div>
  );
}
