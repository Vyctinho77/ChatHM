import { describe, expect, it } from "vitest";
import { deviceLabel, sinceLabel } from "./deviceLabel";

describe("deviceLabel", () => {
  it("reconhece os navegadores e sistemas comuns", () => {
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36")).toBe("Chrome no Windows");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0")).toBe("Edge no Windows");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")).toBe("Safari no iPhone");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36")).toBe("Chrome no Android");
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:130.0) Gecko/20100101 Firefox/130.0")).toBe("Firefox no Mac");
  });
  it("não quebra com texto desconhecido ou vazio", () => {
    expect(deviceLabel("")).toBe("Navegador");
    expect(deviceLabel("curl/8.0")).toBe("Navegador");
  });
});

describe("sinceLabel", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  it("descreve há quanto tempo", () => {
    expect(sinceLabel("2026-12-11T11:59:30Z", now)).toBe("agora");
    expect(sinceLabel("2026-12-11T11:40:00Z", now)).toBe("há 20 min");
    expect(sinceLabel("2026-12-11T09:00:00Z", now)).toBe("há 3 h");
    expect(sinceLabel("2026-12-09T12:00:00Z", now)).toBe("há 2 dias");
    expect(sinceLabel("2026-12-10T11:00:00Z", now)).toBe("há 1 dia");
  });
});
