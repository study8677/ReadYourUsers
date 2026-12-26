import { expect, it } from "vitest";
import { collectFeedback } from "../../src/pipeline/feedback.js";
import type { RawIssue } from "../../src/models/issue.js";

const to = "2026-12-08T02:00:00+02:00";
const issue = (number: number, created_at: string) => ({
  number, created_at, title: "  Login   error\nemail name@example.org ghp_12345678901234567890",
  comments: 0, state: "open", user: { id: 17, login: "someone" },
} as RawIssue);

it("includes the exact UTC boundaries, ignores invalid dates and deduplicates across samples", () => {
  const sample = { repo: "a/b", name: "A", issues: [
    issue(1, "2026-12-01T00:00:00Z"), issue(2, to), issue(3, "invalid"),
    issue(4, "2026-12-08T00:00:00.001Z"), issue(5, "2026-11-30T23:59:59Z"),
  ] };
  const data = collectFeedback([sample, sample, { ...sample, repo: "a/c", issues: [issue(1, to)] }], to);
  expect(data).toMatchObject({ sampled: 2, from: "2026-12-01T00:00:00.000Z", to: "2026-12-08T00:00:00.000Z" });
  expect(data.products).toHaveLength(2);
  expect(data.issues.map(i => i.number)).toEqual([1, 2, 1]);
  for (const row of data.issues) {
    expect(row).toMatchObject({ author: 1, title: "Login error email [redacted] [redacted]", topic: "auth" });
  }
});

it("requires a real end date and supports empty samples", () => {
  expect(() => collectFeedback([], "2026-02-30")).toThrow(/end date/);
  expect(collectFeedback([], to)).toMatchObject({ sampled: 0, products: [], issues: [] });
});
