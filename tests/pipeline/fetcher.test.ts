import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { readJSON, writeJSON } from "../../src/utils/cache.js";
import type { RawIssue, RepoCacheMeta } from "../../src/models/issue.js";

const mockIssues = [
  {
    id: 1,
    number: 1,
    title: "Test issue",
    body: "Test body",
    state: "open",
    labels: [{ name: "bug" }],
    reactions: { total_count: 5, "+1": 3, "-1": 0, laugh: 0, hooray: 0, confused: 0, heart: 1, rocket: 1, eyes: 0 },
    comments: 2,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-02T00:00:00Z",
    closed_at: null,
    user: { login: "testuser", id: 123 },
    html_url: "https://github.com/test/test/issues/1",
    pull_request: undefined,
  },
];

function mockOctokit(listForRepo: ReturnType<typeof vi.fn>) {
  vi.doMock("@octokit/rest", () => ({
    Octokit: class {
      static plugin() { return this; }
      issues = { listForRepo };
    },
  }));
  vi.doMock("@octokit/plugin-throttling", () => ({ throttling: () => {} }));
}

describe("fetchIssues", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(resolve(tmpdir(), "ryu-fetcher-"));
    vi.stubEnv("READYOURUSERS_GITHUB_TOKEN", "ghp_test");
  });

  afterEach(() => {
    vi.doUnmock("@octokit/rest");
    vi.doUnmock("@octokit/plugin-throttling");
    vi.resetModules();
    vi.unstubAllEnvs();
    try { rmSync(dataDir, { recursive: true }); } catch {}
  });

  it("fetches issues and writes cache", async () => {
    mockOctokit(vi.fn().mockResolvedValue({
      data: mockIssues, headers: { etag: '"abc123"' },
    }));

    const { fetchIssues } = await import("../../src/pipeline/fetcher.js");
    const result = await fetchIssues({
      repo: "test/test",
      dataDir,
      maxPages: 1,
    });

    expect(result.repo).toBe("test/test");
    expect(result.totalFetched).toBe(1);
    expect(result.newIssues).toBe(1);

    const cached = readJSON<RawIssue[]>(resolve(dataDir, "raw", "test-test", "issues.json"));
    expect(cached).toHaveLength(1);
    expect(cached?.[0].title).toBe("Test issue");
  });

  it.each([undefined, 1])("refreshes older issues within the window (maxPages: %s)", async (maxPages) => {
    const cutoff = "2026-01-10T00:00:00Z";
    const old = { ...mockIssues[0], created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z" };
    const recent = { ...old, created_at: "2026-01-11T00:00:00Z", updated_at: "2026-01-11T00:00:00Z" };
    const pr = { ...recent, number: 110, pull_request: { url: "pr" } };
    const unchanged = { ...old, number: 2, created_at: old.updated_at };
    // Creation order: 99 new issues and one PR, an unchanged issue, then
    // an older cached issue that was closed exactly at the cutoff.
    const items = [...Array.from({ length: 99 }, (_, i) => ({ ...recent, number: 109 - i })),
      pr, unchanged, { ...old, state: "closed", updated_at: cutoff, closed_at: cutoff }];
    const dir = resolve(dataDir, "raw", "test-test");
    writeJSON(resolve(dir, "issues.json"), [unchanged, old]);
    writeJSON(resolve(dir, "meta.json"), { last_fetched: cutoff, etag: maxPages === 1 ? '"legacy"' : null });
    const list = vi.fn(async ({ page, per_page, since, headers }) => {
      // An unchanged first-created item is not proof that the rest did not change.
      if (headers?.["If-None-Match"]) throw Object.assign(new Error("not modified"), { status: 304 });
      const eligible = items.filter(i => !since || Date.parse(i.updated_at) > Date.parse(since));
      return { data: eligible.slice((page - 1) * per_page, page * per_page), headers: { etag: '"page"' } };
    });
    mockOctokit(list);
    const { fetchIssues } = await import("../../src/pipeline/fetcher.js");
    const result = await fetchIssues({ repo: "test/test", dataDir, maxPages });
    const refreshed = maxPages === undefined;
    expect(result).toMatchObject({ newIssues: 99, updatedIssues: refreshed ? 1 : 0, totalFetched: 101 });
    const issues = readJSON<RawIssue[]>(result.cachedPath)!;
    expect(issues.at(-1)).toMatchObject({ number: 1, state: refreshed ? "closed" : "open" });
    expect(issues.find(i => i.number === 110)).toBeUndefined();
    expect(readJSON<RepoCacheMeta>(resolve(dir, "meta.json"))).toMatchObject({
      total_issues: 101, oldest_created_at: old.created_at, newest_created_at: recent.created_at,
      etag: '"page"',
    });
    expect(list.mock.calls.map(([q]) => q.page)).toEqual(refreshed ? [1, 2] : [1]);
    for (const [q] of list.mock.calls) {
      expect(q).toMatchObject({ state: "all", sort: "created", direction: "desc", per_page: 100 });
      expect(Date.parse(q.since)).toBeGreaterThanOrEqual(Date.parse(cutoff) - 1000);
      expect(Date.parse(q.since)).toBeLessThan(Date.parse(cutoff));
    }
  });

  it.each([undefined, "2026-03-01"])("revisits an incomplete window after a page limit (since: %s)", async (since) => {
    const items = Array.from({ length: 101 }, (_, i) => ({ ...mockIssues[0], number: 101 - i }));
    const list = vi.fn(async ({ page, per_page, since }) => {
      const eligible = items.filter(i => !since || Date.parse(i.updated_at) > Date.parse(since));
      return { data: eligible.slice((page - 1) * per_page, page * per_page), headers: {} };
    });
    mockOctokit(list);
    const { fetchIssues } = await import("../../src/pipeline/fetcher.js");
    const options = { repo: "test/test", dataDir };
    expect(await fetchIssues({ ...options, since, maxPages: 1 })).toMatchObject({ totalFetched: 100 });
    expect(await fetchIssues(options)).toMatchObject({ totalFetched: 101, newIssues: 1 });
    expect(list.mock.calls[1][0].since).toBe(list.mock.calls[0][0].since);
    const meta = readJSON<RepoCacheMeta>(resolve(dataDir, "raw", "test-test", "meta.json"));
    expect(meta?.incomplete_since).toBeUndefined();
  });

  it("skips an out-of-window entry without hiding later updates on the same page", async () => {
    const cutoff = "2026-01-10T00:00:00.500Z";
    const old = { ...mockIssues[0], created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-10T00:00:00Z" };
    mockOctokit(vi.fn().mockResolvedValue({
      data: [old, { ...old, number: 2, updated_at: "2026-01-10T00:00:01Z" }], headers: {},
    }));
    const { fetchIssues } = await import("../../src/pipeline/fetcher.js");
    const result = await fetchIssues({ repo: "test/test", dataDir, since: cutoff });
    expect(readJSON<RawIssue[]>(result.cachedPath)?.map(i => i.number)).toEqual([2]);
  });

  it("replays the entire second of an automatic watermark, including legacy fractional timestamps", async () => {
    const dir = resolve(dataDir, "raw/test-test");
    writeJSON(resolve(dir, "issues.json"), mockIssues);
    writeJSON(resolve(dir, "meta.json"), { last_fetched: "2026-04-02T10:00:00.750Z", etag: null });
    const updated = { ...mockIssues[0], updated_at: "2026-04-02T10:00:00Z", state: "closed" };
    const list = vi.fn(async ({ since }) => ({
      data: Date.parse(updated.updated_at) > Date.parse(since) ? [updated] : [], headers: {},
    }));
    mockOctokit(list);
    const { fetchIssues } = await import("../../src/pipeline/fetcher.js");
    const result = await fetchIssues({ repo: "test/test", dataDir });
    expect(result.updatedIssues).toBe(1);
    expect(readJSON(result.cachedPath)).toEqual([updated]);
  });

  it.each([null, "2026-03-01"])("keeps the unfinished window %s across a narrower fetch", async incomplete_since => {
    const dir = resolve(dataDir, "raw/test-test");
    writeJSON(resolve(dir, "issues.json"), mockIssues);
    writeJSON(resolve(dir, "meta.json"), {
      last_fetched: "2026-04-02T01:00:00Z", incomplete_since, etag: null,
    });
    const list = vi.fn().mockResolvedValue({ data: [], headers: {} });
    mockOctokit(list);
    const { fetchIssues } = await import("../../src/pipeline/fetcher.js");
    const options = { repo: "test/test", dataDir };
    await fetchIssues({ ...options, since: "2026-04-01" });
    await fetchIssues(options);
    expect(list.mock.calls.map(([q]) => q.since)).toEqual([
      "2026-03-31T23:59:59.000Z", incomplete_since ? "2026-02-28T23:59:59.000Z" : undefined,
    ]);
    expect(readJSON(resolve(dir, "meta.json"))).not.toHaveProperty("incomplete_since");
  });

  it("rechecks later pages when the first-page ETag stays the same", async () => {
    const first = Array.from({ length: 100 }, (_, i) => ({ ...mockIssues[0], number: i + 2 }));
    const last = { ...mockIssues[0] };
    const list = vi.fn(async ({ page, headers }) => {
      if (headers?.["If-None-Match"]) throw Object.assign(new Error("not modified"), { status: 304 });
      return { data: page === 1 ? first : [last], headers: { etag: '"unchanged-first-page"' } };
    });
    mockOctokit(list);
    const { fetchIssues } = await import("../../src/pipeline/fetcher.js");
    const opts = { repo: "test/test", dataDir, since: "2026-03-01" };
    await fetchIssues(opts);
    last.updated_at = "2026-04-03T00:00:00Z";
    last.state = "closed";
    expect(await fetchIssues(opts)).toMatchObject({ totalFetched: 101, newIssues: 0, updatedIssues: 1 });
    expect(list.mock.calls.map(([q]) => q.page)).toEqual([1, 2, 1, 2]);
  });

  it("only reuses a complete first-page ETag for the same window", async () => {
    const cutoff = "2026-01-10T00:00:00Z";
    const list = vi.fn(async ({ headers }) => {
      if (headers?.["If-None-Match"] === '"unchanged"') {
        throw Object.assign(new Error("not modified"), { status: 304 });
      }
      return { data: mockIssues, headers: { etag: '"unchanged"' } };
    });
    mockOctokit(list);
    const { fetchIssues } = await import("../../src/pipeline/fetcher.js");
    const fetch = (since: string) => fetchIssues({ repo: "test/test", dataDir, since });
    await fetch(cutoff);
    expect(await fetch(cutoff)).toMatchObject({ totalFetched: 1, newIssues: 0, updatedIssues: 0 });
    await fetch("2026-01-01");
    expect(list.mock.calls.map(([q]) => q.headers?.["If-None-Match"])).toEqual([undefined, '"unchanged"', undefined]);
  });

  it("does not resume from orphaned or mismatched metadata and never downgrades a cached issue", async () => {
    const dir = resolve(dataDir, "raw/test-test");
    const opts = { repo: "test/test", dataDir };
    const list = vi.fn().mockResolvedValue({ data: mockIssues, headers: {} });
    mockOctokit(list);
    const { fetchIssues } = await import("../../src/pipeline/fetcher.js");
    const meta = { last_fetched: "2026-05-01T00:00:00Z", etag: "old", total_issues: 2 };
    writeJSON(resolve(dir, "meta.json"), meta);
    const result = await fetchIssues(opts);
    expect(result.totalFetched).toBe(1);
    const newer = { ...mockIssues[0], updated_at: meta.last_fetched };
    writeJSON(result.cachedPath, [newer]);
    writeJSON(resolve(dir, "meta.json"), meta);
    expect((await fetchIssues(opts)).updatedIssues).toBe(0);
    expect(readJSON(result.cachedPath)).toMatchObject([{ updated_at: newer.updated_at }]);
    expect(list.mock.calls.map(([q]) => q.since)).toEqual([undefined, undefined]);
  });

  it("uses request start as the watermark and rejects corrupt updates without replacing files", async () => {
    const start = "2026-04-02T10:00:00.000Z";
    vi.useFakeTimers().setSystemTime(new Date(start));
    try {
      const list = vi.fn().mockImplementationOnce(async () => {
        vi.advanceTimersByTime(3000);
        return { data: mockIssues, headers: {} };
      }).mockResolvedValue({ data: [{ ...mockIssues[0], updated_at: "bad" }], headers: {} });
      mockOctokit(list);
      const { fetchIssues } = await import("../../src/pipeline/fetcher.js");
      const opts = { repo: "test/test", dataDir };
      await expect(fetchIssues({ ...opts, since: "no" })).rejects.toThrow(/since/);
      await expect(fetchIssues({ ...opts, maxPages: 0 })).rejects.toThrow(/maxPages/);
      const result = await fetchIssues(opts);
      const meta = resolve(dataDir, "raw/test-test/meta.json");
      expect(readJSON(meta)).toMatchObject({ last_fetched: start });
      await expect(fetchIssues(opts)).rejects.toThrow(/updated_at/);
      expect(readJSON(result.cachedPath)).toMatchObject([{ updated_at: mockIssues[0].updated_at }]);
      writeJSON(meta, { last_fetched: "bad", etag: null });
      await expect(fetchIssues(opts)).rejects.toThrow(/meta.json.*last_fetched/);
      expect(list).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
