import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetProfile, MAX_PROFILES, rememberProfile, resetProfilesCache, type Profile } from "./profiles";

let store: Map<string, string>;
const saved = () => JSON.parse(store.get("chathm:profiles") ?? "[]") as Profile[];
const ana: Profile = { email: "ana@x.com", name: "Ana Souza", role: "agent" };

beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  resetProfilesCache();
});
afterEach(() => vi.unstubAllGlobals());

describe("perfis lembrados neste computador", () => {
  it("guarda só nome, e-mail e papel, com o e-mail em minúsculas", () => {
    rememberProfile({ ...ana, email: " ANA@x.com " });
    expect(saved()).toEqual([ana]);
    expect(JSON.stringify(saved())).not.toMatch(/senha|password|code|token|csrf/i);
  });

  it("não duplica a mesma pessoa e atualiza o nome", () => {
    rememberProfile(ana);
    rememberProfile({ ...ana, name: "Ana Souza Lima" });
    expect(saved()).toEqual([{ ...ana, name: "Ana Souza Lima" }]);
  });

  it("passando do limite, sai o perfil mais antigo", () => {
    for (let i = 0; i < MAX_PROFILES + 2; i++) rememberProfile({ email: `p${i}@x.com`, name: `P${i}`, role: "agent" });
    const list = saved();
    expect(list).toHaveLength(MAX_PROFILES);
    expect(list[0]?.email).toBe("p2@x.com");
    expect(list.at(-1)?.email).toBe(`p${MAX_PROFILES + 1}@x.com`);
  });

  it("remover deste computador tira só aquela pessoa", () => {
    rememberProfile(ana);
    rememberProfile({ email: "bia@x.com", name: "Bia", role: "manager" });
    forgetProfile("ANA@x.com");
    expect(saved().map((p) => p.email)).toEqual(["bia@x.com"]);
  });

  it("ignora dados corrompidos ou com formato inesperado", () => {
    store.set("chathm:profiles", JSON.stringify([ana, { email: 1 }, { email: "z@x.com", name: "Z", role: "root" }, "x"]));
    resetProfilesCache();
    rememberProfile({ email: "bia@x.com", name: "Bia", role: "agent" });
    expect(saved().map((p) => p.email)).toEqual(["ana@x.com", "bia@x.com"]);
    store.set("chathm:profiles", "{não é json");
    resetProfilesCache();
    rememberProfile(ana);
    expect(saved()).toEqual([ana]);
  });
});
