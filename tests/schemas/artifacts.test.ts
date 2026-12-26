import { expect, it } from "vitest";
import { crossProductSummary } from "../../src/schemas/artifacts.js";

it("requires each signal's slug and report path to match its repository", () => {
  const signal = {
    repo: "org/app", slug: "org-app", productName: "App", title: "Export", category: "Tools",
    demandScore: 3, risingScore: 2, volume: 1, reportPath: "reports/latest/org-app.md",
  };
  const summary = {
    generatedAt: "2026-01-01T00:00:00Z", products: [], hottestSignals: [signal], sharedThemes: [], uniqueThemes: {},
  };
  expect(crossProductSummary.safeParse(summary).success).toBe(true);
  for (const changes of [
    { slug: "org-other", reportPath: "reports/latest/org-other.md" },
    { reportPath: "../org-app.md" },
  ]) {
    expect(() => crossProductSummary.parse({ ...summary, hottestSignals: [{ ...signal, ...changes }] }))
      .toThrow("Invalid signal slug or report path");
  }
});
