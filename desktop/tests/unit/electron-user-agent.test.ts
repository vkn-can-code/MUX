import { beforeEach, describe, expect, it, vi } from "vitest";

const setUserAgent = vi.fn();
vi.mock("electron", () => ({
  app: { getName: () => "MUX" },
  session: {
    defaultSession: {
      getUserAgent: () => "Mozilla/5.0 (Mac) Chrome/130 MUX/1.3.3 Electron/43.0.0 Safari/537",
      setUserAgent: (ua: string) => setUserAgent(ua),
    },
  },
}));

describe("electron user agent", () => {
  beforeEach(() => vi.resetModules());
  it("strips Electron and product tokens", async () => {
    const m = await import("@/main/electron-user-agent");
    expect(m.getElectronUserAgent()).toBe("Mozilla/5.0 (Mac) Chrome/130 Safari/537");
    expect(m.getElectronUserAgent()).toBe("Mozilla/5.0 (Mac) Chrome/130 Safari/537");
  });
  it("applies it to the default session", async () => {
    const m = await import("@/main/electron-user-agent");
    m.initElectronUserAgent();
    expect(setUserAgent).toHaveBeenCalledWith("Mozilla/5.0 (Mac) Chrome/130 Safari/537");
  });
});
