import { afterEach, expect, it, vi } from "vitest";
import { logger, setLogLevel } from "../../src/utils/logger.js";

afterEach(() => { setLogLevel("info"); vi.restoreAllMocks(); vi.useRealTimers(); });

it("filters by severity and formats UTC time and structured context", () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-01-02T03:04:05Z"));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  setLogLevel("warn");
  logger.info("hidden");
  logger.debug("hidden");
  logger.warn("visible", { repo: "a/b", counts: [1, 2] });
  logger.error("failed");
  expect(log).toHaveBeenCalledTimes(2);
  expect(log.mock.calls[0][0]).toMatch(/03:04:05.*WARN.*visible.*repo=a\/b counts=\[1,2\]/);
});

it("does not mask the original failure with a logging error", () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const object: Record<string, unknown> = {};
  object.self = object;
  setLogLevel("debug");
  logger.debug("details", { object, id: 123n });
  expect(log.mock.calls[0][0]).toContain("object=[unserializable] id=123");
});
