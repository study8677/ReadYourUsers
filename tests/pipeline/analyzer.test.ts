import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { writeJSON, readJSON } from "../../src/utils/cache.js";
import type { RawIssue } from "../../src/models/issue.js";
import type { AnalysisCache } from "../../src/models/analysis.js";

const mockIssues: RawIssue[] = [
  {
    id: 1,
    number: 1,
    title: "CLI crashes on startup",
    body: "The CLI crashes when I run it",
    state: "open",
    labels: [{ name: "bug" }],
    reactions: { total_count: 5, "+1": 3, "-1": 0, laugh: 0, hooray: 0, confused: 0, heart: 1, rocket: 1, eyes: 0 },
    comments: 2,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-02T00:00:00Z",
    closed_at: null,
    user: { login: "testuser", id: 123 },
    html_url: "https://github.com/test/test/issues/1",
  },
];

const validAnalysis = {
  issue_type: "bug_report", normalized_need: "Fix launch", module_tags: ["cli"],
  user_intent: "Start the CLI", severity_hint: "major", confidence: 1, should_include: true,
};

describe("analyzeIssues", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(resolve(tmpdir(), "ryu-analyzer-"));
    writeJSON(resolve(dataDir, "raw", "test-test", "issues.json"), mockIssues);
  });

  afterEach(() => {
    vi.doUnmock("../../src/llm/client.js");
    vi.resetModules();
    try { rmSync(dataDir, { recursive: true }); } catch {}
  });

  it("analyzes issues and writes cache", async () => {
    vi.doMock("../../src/llm/client.js", () => ({
      callStructured: vi.fn().mockResolvedValue({
        issue_type: "bug_report",
        normalized_need: "Fix CLI startup crashes",
        module_tags: ["cli"],
        user_intent: "Start the CLI without crashes",
        severity_hint: "major",
        confidence: 0.95,
        should_include: true,
      }),
    }));

    const { analyzeIssues } = await import("../../src/pipeline/analyzer.js");
    const result = await analyzeIssues({
      repo: "test/test",
      dataDir,
    });

    expect(result.repo).toBe("test/test");
    expect(result.totalAnalyzed).toBe(1);
    expect(result.newAnalyses).toBe(1);
    expect(result.errors).toBe(0);

    const cache = readJSON<AnalysisCache>(
      resolve(dataDir, "analyzed", "test-test", "analyses.json")
    );
    expect(cache?.analyses).toHaveLength(1);
    expect(cache?.analyses[0].normalized_need).toBe("Fix CLI startup crashes");
  });

  it("reports errors without crashing when LLM fails", async () => {
    vi.doMock("../../src/llm/client.js", () => ({
      callStructured: vi.fn().mockRejectedValue(new Error("LLM unavailable")),
    }));

    const { analyzeIssues } = await import("../../src/pipeline/analyzer.js");
    const result = await analyzeIssues({
      repo: "test/test",
      dataDir,
    });

    expect(result.errors).toBe(1);
    expect(result.newAnalyses).toBe(0);
  });

  it("skips already-analyzed issues", async () => {
    const callSpy = vi.fn().mockResolvedValue({
      issue_type: "bug_report",
      normalized_need: "Fix CLI startup crashes",
      module_tags: ["cli"],
      user_intent: "Start the CLI without crashes",
      severity_hint: "major",
      confidence: 0.95,
      should_include: true,
    });

    vi.doMock("../../src/llm/client.js", () => ({
      callStructured: callSpy,
    }));

    const { analyzeIssues } = await import("../../src/pipeline/analyzer.js");

    // First run
    await analyzeIssues({ repo: "test/test", dataDir });
    expect(callSpy).toHaveBeenCalledTimes(1);

    callSpy.mockClear();

    // Reset modules to pick up the cache
    vi.resetModules();
    vi.doMock("../../src/llm/client.js", () => ({
      callStructured: callSpy,
    }));
    const mod2 = await import("../../src/pipeline/analyzer.js");

    // Second run — should skip
    const result = await mod2.analyzeIssues({ repo: "test/test", dataDir });
    expect(result.skipped).toBe(1);
    expect(callSpy).toHaveBeenCalledTimes(0);
  });

  it.each([401, 402, 403])("stops dispatching requests after HTTP %i", async status => {
    writeJSON(resolve(dataDir, "raw", "test-test", "issues.json"),
      Array.from({ length: 15 }, (_, number) => ({ ...mockIssues[0], number })));
    const callStructured = vi.fn().mockRejectedValue(Object.assign(new Error("blocked"), { status }));
    vi.doMock("../../src/llm/client.js", () => ({ callStructured }));
    const { analyzeIssues } = await import("../../src/pipeline/analyzer.js");
    await expect(analyzeIssues({ repo: "test/test", dataDir, concurrency: 1 }))
      .rejects.toMatchObject({ status });
    expect(callStructured).toHaveBeenCalledTimes(1);
  });

  it("maps out-of-order batch results by issue number and rejects duplicates", async () => {
    writeJSON(resolve(dataDir, "raw", "test-test", "issues.json"),
      [mockIssues[0], { ...mockIssues[0], number: 2, updated_at: "2026-04-03T00:00:00Z" }]);
    const one = { issue_number: 1, normalized_need: "Fix launch" };
    const two = { issue_number: 2, normalized_need: "Fix auth" };
    const callStructured = vi.fn().mockResolvedValueOnce({ results: [two, one] })
      .mockResolvedValueOnce({ results: [two, two] });
    vi.doMock("../../src/llm/client.js", () => ({ callStructured }));
    const { analyzeIssues } = await import("../../src/pipeline/analyzer.js");
    const opts = { repo: "test/test", dataDir, model: "gemini-4-hydrogen-free" };
    expect((await analyzeIssues(opts)).newAnalyses).toBe(2);
    const path = resolve(dataDir, "analyzed", "test-test", "analyses.json");
    const cache = readJSON<AnalysisCache>(path)!;
    expect(cache.analyses.map(a => a.normalized_need)).toEqual(["Fix launch", "Fix auth"]);
    expect(cache.issue_versions[2]).toBe("2026-04-03T00:00:00Z");
    expect((await analyzeIssues({ ...opts, reAnalyze: true })).errors).toBe(2);
    expect(readJSON(path)).toEqual(cache);
  });

  it("excludes future issues before limiting, and preserves unrelated cached rows on re-analysis", async () => {
    const callStructured = vi.fn().mockResolvedValue(validAnalysis);
    vi.doMock("../../src/llm/client.js", () => ({ callStructured }));
    const { analyzeIssues } = await import("../../src/pipeline/analyzer.js");
    const issues = resolve(dataDir, "raw/test-test/issues.json");
    const cache = resolve(dataDir, "analyzed/test-test/analyses.json");
    const opts = { repo: "test/test", dataDir };
    writeJSON(issues, [
      { ...mockIssues[0], number: 3, created_at: "9999-01-01T00:00:00Z" },
      ...mockIssues, { ...mockIssues[0], number: 2 },
    ]);
    expect((await analyzeIssues(opts)).newAnalyses).toBe(2);
    callStructured.mockResolvedValue({ ...validAnalysis, normalized_need: "New" });
    await analyzeIssues({ ...opts, limit: 1, reAnalyze: true });
    expect(readJSON(cache)).toMatchObject({ analyses: [
      { issue_number: 1, normalized_need: "New" }, { issue_number: 2, normalized_need: "Fix launch" },
    ] });
    expect((await analyzeIssues(opts)).skipped).toBe(2);
    expect(callStructured).toHaveBeenCalledTimes(3);
  });

  it("rejects duplicate raw issue numbers before calling the model", async () => {
    const callStructured = vi.fn().mockResolvedValue(validAnalysis);
    vi.doMock("../../src/llm/client.js", () => ({ callStructured }));
    const { analyzeIssues } = await import("../../src/pipeline/analyzer.js");
    writeJSON(resolve(dataDir, "raw/test-test/issues.json"), [...mockIssues, ...mockIssues]);
    await expect(analyzeIssues({ repo: "test/test", dataDir })).rejects.toThrow(/issues.json.*duplicate/i);
    expect(callStructured).not.toHaveBeenCalled();
  });

  it("refreshes scoring metadata even when an update shares the cached timestamp", async () => {
    const callStructured = vi.fn().mockResolvedValue(validAnalysis);
    vi.doMock("../../src/llm/client.js", () => ({ callStructured }));
    const { analyzeIssues } = await import("../../src/pipeline/analyzer.js");
    const opts = { repo: "test/test", dataDir };
    await analyzeIssues(opts);
    writeJSON(resolve(dataDir, "raw/test-test/issues.json"), [{ ...mockIssues[0], comments: 8 }]);
    callStructured.mockRejectedValueOnce(new Error("timeout"));
    expect((await analyzeIssues(opts)).errors).toBe(1);
    const { aggregateIssues } = await import("../../src/pipeline/aggregator.js");
    const repoConfig = { repo: opts.repo, display_name: "Test", category: "Tools", weight: 1, include_in_homepage: true };
    const result = await aggregateIssues({ ...opts, repoConfig, since: "2026-04-01", minClusterSize: 1 });
    expect(result.total_issues_analyzed).toBe(0);
    expect((await analyzeIssues(opts)).newAnalyses).toBe(1);
    expect(readJSON(resolve(dataDir, "analyzed/test-test/analyses.json")))
      .toMatchObject({ analyses: [{ comments_count: 8 }] });
  });

  it("does not count out-of-window analyses or skip an orphaned version", async () => {
    const callStructured = vi.fn().mockResolvedValue({
      issue_type: "other", normalized_need: "Fix", module_tags: ["tag"], user_intent: "Test",
      severity_hint: "minor", confidence: 1, should_include: true,
    });
    vi.doMock("../../src/llm/client.js", () => ({ callStructured }));
    const { analyzeIssues } = await import("../../src/pipeline/analyzer.js");
    const path = resolve(dataDir, "analyzed/test-test/analyses.json");
    const opts = { repo: "test/test", dataDir };
    writeJSON(path, { repo: opts.repo, analyses: [], issue_versions: { 1: mockIssues[0].updated_at } });
    expect((await analyzeIssues(opts)).newAnalyses).toBe(1);
    expect((await analyzeIssues({ ...opts, since: "2026-04-02" })).totalAnalyzed).toBe(0);
    await expect(analyzeIssues({ ...opts, since: "bad" })).rejects.toThrow(/since/);
    writeJSON(path, { repo: opts.repo, analyses: {} });
    await expect(analyzeIssues(opts)).rejects.toThrow(/analyses.json/);
    expect((await analyzeIssues({ ...opts, reAnalyze: true })).newAnalyses).toBe(1);
    writeJSON(resolve(dataDir, "raw/test-test/issues.json"), [{ ...mockIssues[0], created_at: "bad" }]);
    await expect(analyzeIssues(opts)).rejects.toThrow(/issues.json.*created_at/);
    expect(callStructured).toHaveBeenCalledTimes(2);
  });
});
