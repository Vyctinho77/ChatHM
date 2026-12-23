import { useState } from "react";
import { SwitchRow } from "./SettingRow";
import { getShareReminderAlways, setShareReminderAlways } from "@/features/conversations/shareReminderPref";

export function TransferSettings({ userId }: { userId: string }) {
  const [always, setAlways] = useState(() => getShareReminderAlways(userId));
  return (
    <SwitchRow
      title="Levar meu lembrete ao transferir, sem perguntar"
      hint="Desligado: o ChatHM pergunta antes de compartilhar o lembrete com quem recebe a conversa."
      checked={always}
      onChange={(v) => {
        setAlways(v);
        setShareReminderAlways(userId, v);
      }}
    />
  );
}
