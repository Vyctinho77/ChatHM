import { silenceSoundsForRecording } from "@/lib/sounds";
import { getVoicePrefs, type VoicePrefs } from "./voicePrefs";
import { pause } from "./audioEngine";

/** Restrições do microfone. Redução de ruído e eco seguem a preferência da pessoa (Configurações → Microfone); o ganho automático fica desligado. */
export function voiceConstraints(prefs: VoicePrefs = getVoicePrefs()): MediaTrackConstraints {
  return {
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48_000 },
    echoCancellation: { ideal: prefs.echoCancellation },
    noiseSuppression: { ideal: prefs.noiseSuppression },
    // Evita que o ganho aumente o chiado durante pausas na fala.
    autoGainControl: { ideal: false },
  };
}

export type VoiceCapture = {
  stream: MediaStream;
  input: MediaStream;
  /** Maior nível de sinal (0 a 1) captado desde a abertura; `null` quando não dá para medir. */
  peak: () => number | null;
  dispose: () => void;
};

/** Abaixo disso a gravação é considerada muda (ruído de fundo fica bem acima). */
export const SILENT_PEAK = 0.002;

export async function openVoiceCapture(): Promise<VoiceCapture> {
  const input = await navigator.mediaDevices.getUserMedia({ audio: voiceConstraints() });
  const releaseSounds = silenceSoundsForRecording();
  document.querySelectorAll("audio").forEach(audio => audio.pause());
  pause(); // o áudio das conversas toca fora das telas (audioEngine): também para, para não entrar na gravação
  let context: AudioContext | undefined;
  let output: MediaStream | undefined;
  let disposed = false;
  let peak: number | null = null;
  let meter: ReturnType<typeof setInterval> | undefined;
  // O Chrome descarta nós de Web Audio sem referência (coleta de lixo) e o áudio gravado sai mudo "às vezes":
  // por isso eles ficam guardados até o fim da gravação.
  const nodes: AudioNode[] = [];
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (meter) clearInterval(meter);
    nodes.length = 0;
    input.getTracks().forEach(track => track.stop());
    output?.getTracks().forEach(track => track.stop());
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
    releaseSounds();
  };
  try {
    context = new AudioContext({ sampleRate: 48_000 });
    await context.resume();
    // Contexto suspenso (política de autoplay) entrega só silêncio: nesse caso grava direto do microfone.
    if (context.state !== "running") throw new Error("audio context not running");
    const source = context.createMediaStreamSource(input);
    const highpass = context.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 80;
    highpass.Q.value = Math.SQRT1_2;
    const lowpass = context.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 12_000;
    lowpass.Q.value = Math.SQRT1_2;
    const destination = context.createMediaStreamDestination();
    destination.channelCount = 1;
    destination.channelCountMode = "explicit";
    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(destination);
    // Não conecta aos alto-falantes: a própria voz não retorna ao microfone.
    nodes.push(source, highpass, lowpass, destination);
    try {
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      lowpass.connect(analyser);
      nodes.push(analyser);
      const samples = new Float32Array(analyser.fftSize);
      peak = 0;
      meter = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        for (const v of samples) peak = Math.max(peak ?? 0, Math.abs(v));
      }, 100);
    } catch {
      peak = null; // sem medidor: não bloqueia a gravação
    }
    output = destination.stream;
    return { stream: output, input, peak: () => peak, dispose };
  } catch {
    // Se o navegador não permitir Web Audio, mantém a captura com supressão nativa.
    if (meter) clearInterval(meter);
    nodes.length = 0;
    peak = null;
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
    context = undefined;
    return { stream: input, input, peak: () => null, dispose };
  }
}

export function recordingError(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "Permissão de microfone negada.";
  if (name === "NotFoundError") return "Nenhum microfone foi encontrado.";
  if (name === "NotReadableError") return "Não foi possível acessar o microfone. Confira se outro aplicativo está usando ele.";
  return "Não foi possível iniciar a gravação. Tente novamente.";
}
