import { afterEach, describe, expect, it, vi } from "vitest";

describe("telemetria do mapa", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("manda o evento ao servidor e não repete o mesmo evento no mesmo minuto", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}")));
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "teste" });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { reportMapIssue } = await import("@/lib/game/health");

    reportMapIssue("00000000-0000-4000-8000-000000000000", { event: "webgl-lost", renderer: "webgl" });
    reportMapIssue("00000000-0000-4000-8000-000000000000", { event: "webgl-lost", renderer: "webgl" });
    reportMapIssue(null, { event: "webgl-restored", ms: 1234.6 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    const body = JSON.parse(String(calls[1][1].body));
    expect(calls[0][0]).toBe("/api/telemetry");
    expect(body).toMatchObject({ event: "webgl-restored", ms: 1235, officeId: null });
  });

  it("no servidor (sem window) só escreve no console", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { reportMapIssue } = await import("@/lib/game/health");
    reportMapIssue(null, { event: "map-failed", detail: "x" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalled();
  });
});
