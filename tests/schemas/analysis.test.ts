import { expect, it } from "vitest";
import { ClusterMergeSchema, ClusterSummarySchema, IssueAnalysisSchema, ThemeMatchSchema } from "../../src/schemas/analysis.js";

const valid = { issue_type: "other", normalized_need: " Fix loading ", user_intent: "Load",
  module_tags: [" cli "], severity_hint: "minor", confidence: 0, should_include: false };

it("trims model output and rejects blank and out-of-range fields", () => {
  expect(IssueAnalysisSchema.parse(valid)).toMatchObject({ normalized_need: "Fix loading", module_tags: ["cli"] });
  for (const bad of [{ module_tags: [] }, { module_tags: [" "] }, { module_tags: Array(6).fill("a") },
    { normalized_need: " " }, { user_intent: "" }, { confidence: NaN }, { confidence: 1.1 },
    { confidence: -0.1 }, { issue_type: "unknown" }, { should_include: 1 }]) {
    expect(IssueAnalysisSchema.safeParse({ ...valid, ...bad }).success).toBe(false);
  }
});

it("rejects unusable merge, summary and theme responses", () => {
  expect(ClusterMergeSchema.safeParse({ should_merge: true, reason: "" }).success).toBe(false);
  expect(ClusterSummarySchema.safeParse({ title: "A", summary: " ", category: "CLI" }).success).toBe(false);
  expect(ThemeMatchSchema.safeParse({ shared_themes: [{ theme: "A", products: ["one"] }] }).success).toBe(false);
  expect(ThemeMatchSchema.parse({ shared_themes: [] })).toEqual({ shared_themes: [] });
});
