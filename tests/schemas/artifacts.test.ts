import { expect, it } from "vitest";
import { crossProductSummary, feedbackSnapshot } from "../../src/schemas/artifacts.js";
import { buildCrossProductSummary } from "../../src/pipeline/cross-product.js";
import { aggregation, config } from "../artifacts.js";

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

it.each(["org/app.zh", "product/org-app"])("rejects overlapping output paths for %s in a summary", repo => {
  const summary = buildCrossProductSummary([
    { config, aggregation }, { config: { ...config, repo }, aggregation: { ...aggregation, repo } },
  ]);
  expect(() => crossProductSummary.parse(summary)).toThrow(/conflicting product path/);
});

it("rejects duplicate, unrelated and out-of-window feedback records before rendering", () => {
  const product = { repo: "org/app", name: "App" };
  const row = { repo: product.repo, number: 1, date: "2026-01-03", title: "Test", comments: 0,
    open: true, author: 1, topic: "other" };
  const sample = { from: "2026-01-01", to: "2026-01-08", sampled: 2, products: [product], issues: [row] };
  expect(feedbackSnapshot.safeParse(sample).success).toBe(true);
  for (const changes of [
    { sampled: 0 }, { products: [product, product] }, { issues: [row, row] },
    { issues: [{ ...row, repo: "org/unknown" }] }, { issues: [{ ...row, date: "2025-12-31" }] },
    { issues: [{ ...row, date: "2026-01-08T01:00:00Z" }] }, { issues: [{ ...row, topic: "missing" }] },
  ]) {
    expect(feedbackSnapshot.safeParse({ ...sample, ...changes }).success, JSON.stringify(changes)).toBe(false);
  }
});
