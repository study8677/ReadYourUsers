import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import type { IssueAnalysis, AnalysisCache } from "../../src/models/analysis.js";
import type { RepoConfig } from "../../src/config/repos.js";
import { writeJSON, readJSON } from "../../src/utils/cache.js";
import type { RepoAggregation } from "../../src/models/cluster.js";

let nextIssue = 1;
function makeAnalysis(overrides: Partial<IssueAnalysis> = {}): IssueAnalysis {
  return {
    issue_number: nextIssue++,
    issue_url: "https://github.com/test/test/issues/1",
    repo: "test/test",
    issue_type: "feature_request",
    normalized_need: "Improve CLI performance",
    module_tags: ["cli"],
    user_intent: "Faster CLI",
    severity_hint: "moderate",
    confidence: 0.9,
    should_include: true,
    reactions_total: 5,
    comments_count: 3,
    created_at: new Date().toISOString(),
    state: "open",
    ...overrides,
  };
}

const repoConfig: RepoConfig = {
  repo: "test/test",
  display_name: "Test Product",
  category: "Test",
  include_in_homepage: true,
  weight: 1,
};

describe("aggregateIssues", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(resolve(tmpdir(), "ryu-aggregator-"));

    // Mock the LLM client to avoid real API calls
    vi.doMock("../../src/llm/client.js", () => ({
      callStructured: vi.fn().mockResolvedValue({
        title: "Test Cluster",
        summary: "Test summary",
        category: "Developer Experience",
      }),
    }));
  });

  afterEach(() => {
    vi.doUnmock("../../src/llm/client.js");
    vi.resetModules();
    try { rmSync(dataDir, { recursive: true }); } catch {}
  });

  it("finds chronological bounds for clusters larger than the function argument limit", async () => {
    const { clusterDateRange } = await import("../../src/pipeline/aggregator.js");
    const analyses = new Array<IssueAnalysis>(200_000).fill(makeAnalysis({ created_at: "2026-01-01T00:00:00Z" }));
    analyses[1] = makeAnalysis({ created_at: "2025-12-31T22:00:00-03:00" });
    analyses[100_000] = makeAnalysis({ created_at: "2026-01-01T01:00:00+02:00" });
    expect(clusterDateRange(analyses)).toEqual({
      date_first_seen: "2025-12-31T23:00:00.000Z",
      date_last_seen: "2026-01-01T01:00:00.000Z",
    });
  });

  it("keeps sample titles in issue order while computing a stable cluster ID", async () => {
    const { aggregateIssues } = await import("../../src/pipeline/aggregator.js");
    const analyses = [
      makeAnalysis({ issue_number: 8, normalized_need: "Improve CLI startup time" }),
      makeAnalysis({ issue_number: 3, normalized_need: "Improve CLI startup speed" }),
    ];
    async function cluster(items: IssueAnalysis[]) {
      writeJSON(resolve(dataDir, "analyzed", "test-test", "analyses.json"), {
        repo: "test/test", last_analyzed: new Date().toISOString(),
        analyses: items, issue_versions: {},
      });
      const result = await aggregateIssues({ repo: "test/test", repoConfig, dataDir });
      return result.clusters[0];
    }

    const first = await cluster(analyses);
    expect(first.issue_numbers).toEqual([8, 3]);
    expect(first.sample_titles).toEqual(analyses.map(a => a.normalized_need));
    expect(first.representative_need).toBe(analyses[0].normalized_need);
    expect((await cluster([...analyses].reverse())).cluster_id).toBe(first.cluster_id);
  });

  it("clusters analyses by module tag and produces aggregation", async () => {
    const cache: AnalysisCache = {
      repo: "test/test",
      last_analyzed: new Date().toISOString(),
      analyses: [
        makeAnalysis({ normalized_need: "Improve CLI speed", module_tags: ["cli"] }),
        makeAnalysis({ normalized_need: "Improve CLI startup time", module_tags: ["cli"] }),
        makeAnalysis({ normalized_need: "Fix auth token refresh", module_tags: ["auth"] }),
        makeAnalysis({ normalized_need: "Fix auth session expiry", module_tags: ["auth"] }),
        makeAnalysis({ normalized_need: "Random singleton", module_tags: ["other"], should_include: false }),
      ],
      issue_versions: {},
    };
    writeJSON(resolve(dataDir, "analyzed", "test-test", "analyses.json"), cache);

    const { aggregateIssues } = await import("../../src/pipeline/aggregator.js");
    const result = await aggregateIssues({
      repo: "test/test",
      repoConfig,
      dataDir,
    });

    expect(result.repo).toBe("test/test");
    expect(result.total_issues_analyzed).toBe(5);
    // should_include=false filtered out 1
    expect(result.total_issues_included).toBe(4);
    expect(result.clusters.length).toBeGreaterThanOrEqual(1);
    // Clusters should be sorted by demand score
    for (let i = 1; i < result.clusters.length; i++) {
      expect(result.clusters[i - 1].demand_score).toBeGreaterThanOrEqual(result.clusters[i].demand_score);
    }
  });

  it("uses global max engagement for fair scoring across clusters", async () => {
    const cache: AnalysisCache = {
      repo: "test/test",
      last_analyzed: new Date().toISOString(),
      analyses: [
        makeAnalysis({ normalized_need: "Hot issue A", module_tags: ["hot"], reactions_total: 100, comments_count: 50 }),
        makeAnalysis({ normalized_need: "Hot issue B", module_tags: ["hot"], reactions_total: 80, comments_count: 40 }),
        makeAnalysis({ normalized_need: "Cold issue A", module_tags: ["cold"], reactions_total: 1, comments_count: 0 }),
        makeAnalysis({ normalized_need: "Cold issue B", module_tags: ["cold"], reactions_total: 2, comments_count: 1 }),
      ],
      issue_versions: {},
    };
    writeJSON(resolve(dataDir, "analyzed", "test-test", "analyses.json"), cache);

    const { aggregateIssues } = await import("../../src/pipeline/aggregator.js");
    const result = await aggregateIssues({ repo: "test/test", repoConfig, dataDir });

    // Hot cluster should have significantly higher demand score than cold cluster
    const hotCluster = result.clusters.find((c) => c.demand_score > 1);
    const coldCluster = result.clusters.find((c) => c.demand_score <= 1);
    expect(result.clusters).toHaveLength(2);
    expect(hotCluster?.issue_numbers).toEqual(cache.analyses.slice(0, 2).map(a => a.issue_number));
    expect(coldCluster?.issue_numbers).toEqual(cache.analyses.slice(2).map(a => a.issue_number));
    expect(hotCluster!.demand_score).toBeGreaterThan(coldCluster!.demand_score * 2);
  });

  it("rejects duplicate analyses instead of counting one issue as a corroborated need", async () => {
    const { aggregateIssues } = await import("../../src/pipeline/aggregator.js");
    const issue = makeAnalysis();
    writeJSON(resolve(dataDir, "analyzed/test-test/analyses.json"), {
      repo: repoConfig.repo, analyses: [issue, issue], issue_versions: {},
    });
    await expect(aggregateIssues({ repo: repoConfig.repo, repoConfig, dataDir }))
      .rejects.toThrow(/analyses.json.*duplicate/i);
  });

  it("writes output to aggregated directory", async () => {
    const cache: AnalysisCache = {
      repo: "test/test",
      last_analyzed: new Date().toISOString(),
      analyses: [
        makeAnalysis({ module_tags: ["cli"] }),
        makeAnalysis({ module_tags: ["cli"] }),
      ],
      issue_versions: {},
    };
    writeJSON(resolve(dataDir, "analyzed", "test-test", "analyses.json"), cache);

    const { aggregateIssues } = await import("../../src/pipeline/aggregator.js");
    await aggregateIssues({ repo: "test/test", repoConfig, dataDir });

    const output = readJSON<RepoAggregation>(
      resolve(dataDir, "aggregated", "test-test", "clusters.json")
    );
    expect(output).not.toBeNull();
    expect(output?.repo).toBe("test/test");
  });

  it.each([false, true])("uses an inclusive chronological cutoff (raw issues present: %s)", async (withRaw) => {
    const since = "2025-01-01T00:00:00.500Z";
    const analyses = [
      "2025-01-01T00:00:00Z",          // before, despite sorting after the cutoff
      "!invalid",
      "2024-12-31T19:00:00.500-05:00", // same instant as the cutoff
      "2024-12-31T19:00:01-05:00",     // after, despite sorting before the cutoff
      since,
      "2025-01-01T00:00:02Z",
    ].map((created_at, i) => makeAnalysis({ issue_number: i + 1, created_at, module_tags: [`tag-${i}`] }));
    writeJSON(resolve(dataDir, "analyzed", "test-test", "analyses.json"), {
      repo: "test/test", analyses,
      issue_versions: Object.fromEntries(analyses.map(a => [a.issue_number, since])),
    });
    if (withRaw) {
      writeJSON(resolve(dataDir, "raw", "test-test", "issues.json"), analyses.map(a => ({
        number: a.issue_number, created_at: a.created_at, updated_at: since,
      })));
    }

    const { aggregateIssues } = await import("../../src/pipeline/aggregator.js");
    const result = await aggregateIssues({ repo: "test/test", repoConfig, dataDir, since,
      limit: withRaw ? 3 : undefined, minClusterSize: 1 });
    expect(result.clusters.flatMap(c => c.issue_numbers).sort()).toEqual(withRaw ? [3, 4, 5] : [3, 4, 5, 6]);
  });

  it("clusters connected needs the same in every input order (#38)", async () => {
    const needs = ["export pdf", "export pdf print preview", "print preview"];
    const permutations = [
      [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
    ];
    for (const order of permutations) {
      const analyses = order.map((idx) =>
        makeAnalysis({ issue_number: idx + 1, normalized_need: needs[idx], module_tags: ["export"] })
      );
      writeJSON(resolve(dataDir, "analyzed", "test-test", "analyses.json"), {
        repo: "test/test", analyses, issue_versions: {},
      });
      const { aggregateIssues } = await import("../../src/pipeline/aggregator.js");
      const result = await aggregateIssues({ repo: "test/test", repoConfig, dataDir });
      expect(result.clusters).toHaveLength(1);
      expect([...result.clusters[0].issue_numbers].sort()).toEqual([1, 2, 3]);
    }
  });

  it("keeps distinct single observations separate and excludes outdated versions", async () => {
    const analyses = ["修复登录", "添加暗色模式", "Outdated need"].map((normalized_need, i) =>
      makeAnalysis({ issue_number: i + 1, normalized_need }));
    writeJSON(resolve(dataDir, "analyzed", "test-test", "analyses.json"), {
      repo: "test/test", analyses, issue_versions: { 1: "a", 2: "b", 3: "c" },
    });
    writeJSON(resolve(dataDir, "raw", "test-test", "issues.json"), analyses.map((a, i) => ({
      number: a.issue_number, created_at: a.created_at, updated_at: ["a", "b", "changed"][i],
    })));
    const { aggregateIssues } = await import("../../src/pipeline/aggregator.js");
    const result = await aggregateIssues({ repo: "test/test", repoConfig, dataDir, minClusterSize: 1 });
    expect(result.total_issues_analyzed).toBe(2);
    expect(result.clusters.map(c => c.title).sort()).toEqual(["修复登录", "添加暗色模式"].sort());
    expect(result.clusters.every(c => c.volume === 1 && c.rising_score === 0)).toBe(true);
  });

  it("counts inherited key names as data, defaults empty tag roots and excludes future dates", async () => {
    const { aggregateIssues } = await import("../../src/pipeline/aggregator.js");
    const tags = ["__proto__", "constructor", "toString", ":empty"];
    const analyses = tags.map((tag, i) => makeAnalysis({ issue_number: i + 1, module_tags: [tag] }));
    analyses.push(makeAnalysis({ issue_number: 5, created_at: "9999-01-01T00:00:00Z" }));
    writeJSON(resolve(dataDir, "analyzed/test-test/analyses.json"), {
      repo: repoConfig.repo, analyses, issue_versions: {},
    });
    const opts = { repo: repoConfig.repo, repoConfig, dataDir, minClusterSize: 1 };
    const result = await aggregateIssues(opts);
    expect(result.total_issues_included).toBe(4);
    expect(Object.entries(result.category_breakdown)).toEqual([
      ["__proto__", 1], ["constructor", 1], ["tostring", 1], ["other", 1],
    ]);
    await expect(aggregateIssues({ ...opts, since: "bad" })).rejects.toThrow(/since/);
  });
});
