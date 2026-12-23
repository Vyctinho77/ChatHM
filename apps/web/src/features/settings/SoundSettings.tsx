import { useState } from "react";
import { Play, Volume2, VolumeX } from "@/components/icons";
import { Button } from "@/components/ui";
import { internalChatSounds, notificationTones, previewNotification, updateSoundPreferences, useSoundPreferences, type InternalChatSound, type NotificationTone } from "@/lib/sounds";
import { SwitchRow } from "./SettingRow";

export function SoundSettings() {
  const preferences = useSoundPreferences();
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState("");
  return <div className="flex flex-col gap-5">
    <SwitchRow title="Sons da conversa" hint="Na conversa aberta" checked={preferences.messages} onChange={(messages) => updateSoundPreferences({ messages })} />
    <SwitchRow title="Sons de notificação" hint="Fora da conversa aberta" checked={preferences.notifications} onChange={(notifications) => updateSoundPreferences({ notifications })} />
    <label className="flex flex-col gap-2 text-sm font-medium">
      Som do chat interno
      <select value={preferences.internalChat} onChange={(e) => updateSoundPreferences({ internalChat: e.target.value as InternalChatSound })} className="h-9 rounded-lg border border-line bg-elevated px-3 text-sm font-normal outline-none focus:border-brand-ink">
        {Object.entries(internalChatSounds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <span className="text-xs font-normal text-muted">Vale quando o chat interno não está aberto na tela. Também dá para silenciar pelo sino no topo do chat.</span>
    </label>
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-40 flex-1 flex-col gap-2 text-sm font-medium">
        Som da notificação
        <select value={preferences.tone} onChange={(e) => { updateSoundPreferences({ tone: e.target.value as NotificationTone }); setError(""); }} className="h-9 rounded-lg border border-line bg-elevated px-3 text-sm font-normal outline-none focus:border-brand-ink">
          {Object.entries(notificationTones).map(([id, tone]) => <option key={id} value={id}>{tone.label}</option>)}
        </select>
      </label>
      <Button variant="secondary" className="h-9" loading={previewing} disabled={preferences.volume === 0} onClick={async () => {
        setPreviewing(true);
        setError("");
        try { if (!(await previewNotification(preferences.tone))) setError("Não foi possível reproduzir o som neste navegador."); }
        finally { setPreviewing(false); }
      }}><Play className="size-4" /> Ouvir</Button>
    </div>
    <label className="flex flex-col gap-2 text-sm">
      <span className="flex items-center justify-between"><span className="flex items-center gap-2 font-medium">{preferences.volume ? <Volume2 className="size-4 text-muted" /> : <VolumeX className="size-4 text-muted" />}Volume</span><span className="text-xs tabular-nums text-muted">{Math.round(preferences.volume * 100)}%</span></span>
      <input type="range" min={0} max={100} step={1} value={Math.round(preferences.volume * 100)} onChange={(e) => updateSoundPreferences({ volume: Number(e.target.value) / 100 })} className="w-full accent-accent" />
    </label>
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
  </div>;
}
