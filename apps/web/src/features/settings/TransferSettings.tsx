import { useState } from "react";
import { SwitchRow } from "./SettingRow";
import { getShareReminderAlways, setShareReminderAlways } from "@/features/conversations/shareReminderPref";

export function TransferSettings({ userId }: { userId: string }) {
  const [always, setAlways] = useState(() => getShareReminderAlways(userId));
  return (
    <SwitchRow
      title="Levar meu lembrete ao transferir"
      hint="Quem recebe a conversa também recebe o seu lembrete. Desligado, o ChatHM pergunta a cada vez."
      checked={always}
      onChange={(v) => {
        setAlways(v);
        setShareReminderAlways(userId, v);
      }}
    />
  );
}
