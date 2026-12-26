import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchCommand } from "../../src/commands/fetch.js";
import { analyzeCommand } from "../../src/commands/analyze.js";
import { aggregateCommand } from "../../src/commands/aggregate.js";
import { runCommand } from "../../src/commands/run.js";
import { verifyCommand } from "../../src/commands/verify.js";
import { writeJSON } from "../../src/utils/cache.js";
import { workspace } from "../workspace.js";

const mocks = vi.hoisted(() => ({
  fetchIssues: vi.fn(), analyzeIssues: vi.fn(), aggregateIssues: vi.fn(), generateReports: vi.fn(),
}));
vi.mock("../../src/pipeline/fetcher.js", () => mocks);
vi.mock("../../src/pipeline/analyzer.js", () => mocks);
vi.mock("../../src/pipeline/aggregator.js", () => mocks);
vi.mock("../../src/pipeline/generator.js", () => mocks);

const repo = "org/tool";
const now = new Date("2026-05-15T00:00:00Z");
const result = { totalAnalyzed: 1, newAnalyses: 1, errors: 0, authErrors: 0, skipped: 0, attempted: 1 };
const opts = {
  config: "", dataDir: "", outputDir: "", parallel: 1, concurrency: 3, sinceDays: 14,
  similarity: 0.75, maxPages: 2, minClusterSize: 1, limit: 5, llmMerge: true, force: true,
};
const initial = process.exitCode;

beforeEach(() => {
  vi.useFakeTimers().setSystemTime(now);
  vi.stubEnv("LLM_PROVIDER", "anthropic");
  vi.spyOn(console, "log").mockImplementation(() => {});
  const root = workspace();
  opts.config = join(root, "repos.json");
  opts.dataDir = join(root, "data");
  opts.outputDir = join(root, "reports");
  writeJSON(opts.config, { repos: [repo, "org/another"].map(repo => ({
    repo, display_name: repo, include_in_homepage: true, weight: 1, category: "tool",
  })) });
  process.exitCode = undefined;
  mocks.fetchIssues.mockResolvedValue({ totalFetched: 1, newIssues: 1, updatedIssues: 0 });
  mocks.analyzeIssues.mockResolvedValue(result);
  mocks.aggregateIssues.mockResolvedValue({ clusters: [{}], total_issues_included: 1 });
  mocks.generateReports.mockResolvedValue({ reportPath: "report" });
});

afterEach(() => {
  process.exitCode = initial;
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it.each([fetchCommand, analyzeCommand, aggregateCommand, runCommand])("blocks unknown and empty repo arguments for %s", async command => {
  for (const name of ["", "../bad", "org/missing"]) {
    process.exitCode = undefined;
    await command(name, opts);
    expect(process.exitCode).toBe(1);
    for (const mock of Object.values(mocks)) expect(mock).not.toHaveBeenCalled();
  }
});

it("passes single-repo options and computes the default analysis cutoff", async () => {
  await fetchCommand(repo, opts);
  await analyzeCommand(repo, opts);
  await aggregateCommand(repo, opts);
  expect(mocks.fetchIssues).toHaveBeenCalledWith(expect.objectContaining({ repo, maxPages: 2, force: true }));
  expect(mocks.analyzeIssues).toHaveBeenCalledWith(expect.objectContaining({ repo, concurrency: 3, since: "2026-04-15T00:00:00.000Z" }));
  expect(mocks.aggregateIssues).toHaveBeenCalledWith(expect.objectContaining({ repo, similarityThreshold: 0.75, useLlmMerge: true }));
  expect(process.exitCode).toBeUndefined();
});

it("stops fetching after auth failure, but allows an isolated transient failure", async () => {
  mocks.fetchIssues.mockRejectedValueOnce(new Error("timeout"));
  await fetchCommand(undefined, opts);
  expect(process.exitCode).toBeUndefined();
  mocks.fetchIssues.mockClear().mockRejectedValueOnce({ status: 403 });
  await fetchCommand(undefined, opts);
  expect(mocks.fetchIssues).toHaveBeenCalledTimes(1);
  expect(process.exitCode).toBe(1);
});

it("blocks high model error rates and fatal aggregation errors", async () => {
  mocks.analyzeIssues.mockResolvedValue({ ...result, errors: 2, attempted: 3 });
  await analyzeCommand(repo, opts);
  expect(process.exitCode).toBe(1);
  process.exitCode = undefined;
  mocks.aggregateIssues.mockRejectedValueOnce({ status: 402 });
  await aggregateCommand(undefined, opts);
  expect(mocks.aggregateIssues).toHaveBeenCalledTimes(1);
  expect(process.exitCode).toBe(1);
});

it("uses the same window and limit throughout run", async () => {
  await runCommand(repo, opts);
  const since = "2026-05-01T00:00:00.000Z";
  expect(mocks.fetchIssues).toHaveBeenCalledWith(expect.objectContaining({ repo, since, maxPages: 2 }));
  for (const fn of [mocks.analyzeIssues, mocks.aggregateIssues]) {
    expect(fn).toHaveBeenCalledWith(expect.objectContaining({ repo, since, limit: 5 }));
  }
  expect(mocks.generateReports).toHaveBeenCalledWith(expect.objectContaining({ repo, maxAgeHours: 24 }));
  expect(process.exitCode).toBeUndefined();
});

it("keeps publication blocked for empty or failed runs and stops after billing errors", async () => {
  mocks.aggregateIssues.mockResolvedValueOnce({ clusters: [] });
  await runCommand(repo, opts);
  expect(process.exitCode).toBe(1);
  process.exitCode = undefined;
  mocks.analyzeIssues.mockRejectedValueOnce({ status: 402 });
  await runCommand(undefined, opts);
  expect(mocks.fetchIssues).toHaveBeenCalledTimes(2);
  expect(mocks.generateReports).not.toHaveBeenCalled();
  expect(process.exitCode).toBe(1);
});

it("stops before aggregation if there are no current analyses", async () => {
  mocks.analyzeIssues.mockResolvedValue({ ...result, totalAnalyzed: 0, newAnalyses: 0, attempted: 0 });
  await runCommand(repo, opts);
  expect(mocks.aggregateIssues).not.toHaveBeenCalled();
  expect(process.exitCode).toBe(1);
});

it("reports every verification failure and sets a failing exit code", async () => {
  await verifyCommand({ outputDir: opts.outputDir, requireArchive: true, checkReadme: false });
  expect(process.exitCode).toBe(1);
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining("Missing cross-product"));
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining("Missing archive"));
});
