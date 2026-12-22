/** Abas do hub "Agentes de IA". Quem não é administrador só vê as próprias conexões (Agentes e Conexão). */
export const HUB_TABS = [["agentes", "Agentes"], ["regras", "Regras"], ["atividade", "Atividade"], ["conexao", "Conexão"]] as const;
export type HubTab = (typeof HUB_TABS)[number][0];

export function hubTabs(admin: boolean): (typeof HUB_TABS)[number][] {
  return HUB_TABS.filter(([k]) => admin || k === "agentes" || k === "conexao");
}

/** A aba pedida pelo endereço (?aba=), se existir para este usuário; senão "agentes". */
export function hubTab(requested: string | null, admin: boolean): HubTab {
  return hubTabs(admin).find(([k]) => k === requested)?.[0] ?? "agentes";
}
