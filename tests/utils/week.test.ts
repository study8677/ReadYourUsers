import { expect, it } from "vitest";
import { getWeekString } from "../../src/utils/markdown.js";

it("matches UTC ISO archive weeks on Sundays and across year boundaries", () => {
  expect(getWeekString(new Date("2026-12-13T23:59:59Z"))).toBe("2026-W50");
  expect(getWeekString(new Date("2026-12-14T00:00:00Z"))).toBe("2026-W51");
  expect(getWeekString(new Date("2027-01-01T00:00:00Z"))).toBe("2026-W53");
});
