import { spawn } from "node:child_process";
import { createServer } from "node:http";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RepoConfig } from "../../src/config/repos.js";
import type { RawIssue } from "../../src/models/issue.js";
import type { RepoAggregation } from "../../src/models/cluster.js";
import type { CrossProductSummary } from "../../src/models/site.js";
import { readJSON, writeJSON } from "../../src/utils/cache.js";
import { verifyReports } from "../../src/pipeline/verifier.js";
import { verifyCommand } from "../../src/commands/verify.js";
import { aggregateCommand } from "../../src/commands/aggregate.js";
import { generateCommand } from "../../src/commands/generate.js";
import { getWeekString } from "../../src/utils/markdown.js";

const REPO_CONFIG: RepoConfig = {
  repo: "openai/codex",
  display_name: "OpenAI Codex CLI",
  category: "AI Coding Assistant",
  include_in_homepage: true,
  weight: 1,
};

const SAMPLE_ISSUE: RawIssue = {
  id: 101,
  number: 101,
  title: "Add headless resume flag",
  body: "Need a way to resume sessions from CLI",
  state: "open",
  labels: [{ name: "enhancement" }],
  reactions: {
    total_count: 4,
    "+1": 4,
    "-1": 0,
    laugh: 0,
    hooray: 0,
    confused: 0,
    heart: 0,
    rocket: 0,
    eyes: 0,
  },
  comments: 1,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  closed_at: null,
  user: { login: "alice", id: 1 },
  html_url: "https://github.com/openai/codex/issues/101",
};

function makeAggregation(generatedAt: string): RepoAggregation {
  return {
    repo: "openai/codex",
    display_name: "OpenAI Codex CLI",
    generated_at: generatedAt,
    window_start: "2026-04-01T00:00:00.000Z",
    window_end: generatedAt,
    total_issues_analyzed: 10,
    total_issues_included: 8,
    category_breakdown: { Workflow: 1 },
    clusters: [
      {
        cluster_id: "codex-resume",
        title: "Session resume support",
        summary: "Users want headless resume.",
        category: "Workflow",
        representative_need: "Support headless session resume",
        issue_numbers: [101, 102],
        issue_urls: ["https://github.com/openai/codex/issues/101"],
        sample_titles: ["Add headless resume flag"],
        demand_score: 8.5,
        rising_score: 2.5,
        volume: 8,
        open_count: 7,
        closed_count: 1,
        avg_reactions: 4,
        avg_comments: 1,
        date_first_seen: "2026-04-01T00:00:00.000Z",
        date_last_seen: generatedAt,
        repos_affected: ["openai/codex"],
      },
    ],
  };
}

function makeSummary(aggregation: RepoAggregation): CrossProductSummary {
  return {
    generatedAt: aggregation.generated_at,
    products: [
      {
        repo: aggregation.repo,
        slug: "openai-codex",
        displayName: aggregation.display_name,
        category: "AI Coding Assistant",
        generatedAt: aggregation.generated_at,
        totalIssuesAnalyzed: aggregation.total_issues_analyzed,
        totalIssuesIncluded: aggregation.total_issues_included,
        totalClusters: aggregation.clusters.length,
        topNeed: aggregation.clusters[0],
        risingNeed: aggregation.clusters[0],
        dominantCategory: "Workflow",
        reportPaths: {
          en: "reports/latest/openai-codex.md",
          zh: "reports/latest/openai-codex.zh.md",
        },
        aggregation,
      },
    ],
    hottestSignals: [
      {
        repo: aggregation.repo,
        slug: "openai-codex",
        productName: aggregation.display_name,
        title: aggregation.clusters[0].title,
        category: "Workflow",
        demandScore: 8.5,
        risingScore: 2.5,
        volume: 8,
        reportPath: "reports/latest/openai-codex.md",
      },
    ],
    sharedThemes: [],
    uniqueThemes: { "openai-codex": ["workflow"] },
  };
}

function seedPublishedWorkspace(
  root: string,
  options: { generatedDate: string; generatedIso: string; week: string }
): void {
  writeJSON(resolve(root, "config", "repos.json"), { repos: [REPO_CONFIG] });
  const agg = makeAggregation(options.generatedIso);
  writeJSON(resolve(root, "data", "aggregated", "openai-codex", "clusters.json"), agg);
  writeJSON(resolve(root, "reports", "latest", "cross-product.json"), makeSummary(agg));

  const enMd = `# OpenAI Codex CLI — User Demand Report\n\n**Week:** ${options.week}\n**Generated:** ${options.generatedDate}\n**Issues analyzed:** 10 (8 included)\n**Need clusters:** 1\n`;
  const zhMd = `# OpenAI Codex CLI — 用户需求报告\n\n**周:** ${options.week}\n**生成日期:** ${options.generatedDate}\n`;

  mkdirSync(resolve(root, "reports", "latest"), { recursive: true });
  writeFileSync(resolve(root, "reports", "latest", "openai-codex.md"), enMd, "utf-8");
  writeFileSync(resolve(root, "reports", "latest", "openai-codex.zh.md"), zhMd, "utf-8");

  mkdirSync(resolve(root, "reports", "archive", options.week), { recursive: true });
  writeFileSync(resolve(root, "reports", "archive", options.week, "openai-codex.md"), enMd, "utf-8");
  writeFileSync(resolve(root, "reports", "archive", options.week, "openai-codex.zh.md"), zhMd, "utf-8");

  writeFileSync(
    resolve(root, "README.md"),
    "# ReadYourUsers\n\n<!-- READYOURUSERS:START -->\nSnapshot\n<!-- READYOURUSERS:END -->\n",
    "utf-8"
  );
  writeFileSync(
    resolve(root, "README.zh.md"),
    "# ReadYourUsers\n\n<!-- READYOURUSERS:START -->\n快照\n<!-- READYOURUSERS:END -->\n",
    "utf-8"
  );
}

const tempDirs: string[] = [];
const previousCwd = process.cwd();

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(resolve(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  process.chdir(previousCwd);
  process.exitCode = undefined;
  vi.doUnmock("../../src/llm/client.js");
  vi.doUnmock("../../src/pipeline/fetcher.js");
  vi.resetModules();
  vi.unstubAllEnvs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  }
});

describe("failure-blocking safeguards", () => {
  it("fails analyzeCommand with exit code 1 on simulated HTTP 401 even when stale cache exists", async () => {
    const root = makeTempDir("ryu-401-analyze-");
    writeJSON(resolve(root, "config", "repos.json"), { repos: [REPO_CONFIG] });
    writeJSON(resolve(root, "data", "raw", "openai-codex", "issues.json"), [SAMPLE_ISSUE]);
    // Seed a stale analyzed cache for a different issue so totalAnalyzed > 0
    writeJSON(resolve(root, "data", "analyzed", "openai-codex", "analyses.json"), {
      repo: "openai/codex",
      last_analyzed: "2026-04-06T00:00:00.000Z",
      analyses: [
        {
          issue_number: 99,
          issue_url: "https://github.com/openai/codex/issues/99",
          repo: "openai/codex",
          issue_type: "bug_report",
          normalized_need: "Stale cached issue",
          module_tags: ["cli"],
          user_intent: "Old",
          severity_hint: "minor",
          confidence: 0.8,
          should_include: true,
          reactions_total: 1,
          comments_count: 0,
          created_at: "2026-04-05T00:00:00.000Z",
          state: "open",
        },
      ],
      issue_versions: { 99: "2026-04-05T00:00:00.000Z" },
    });

    const err401 = Object.assign(new Error("401 status code (no body)"), { status: 401 });
    vi.stubEnv("LLM_PROVIDER", "openai");
    vi.stubEnv("OPENAI_BASE_URL", "https://api.teamorouter.cn/v1");
    vi.doMock("../../src/llm/client.js", () => ({
      resolveOpenAIBaseUrl: (v: string | undefined) => v,
      callStructured: vi.fn().mockRejectedValue(err401),
    }));

    const { analyzeCommand } = await import("../../src/commands/analyze.js");
    await analyzeCommand(undefined, {
      config: resolve(root, "config", "repos.json"),
      dataDir: resolve(root, "data"),
      concurrency: 2,
      parallel: 1,
    });

    expect(process.exitCode).toBe(1);
  });

  it("does not write an empty analyses.json when all LLM calls fail with 401 and no cache existed", async () => {
    const root = makeTempDir("ryu-401-nocache-");
    writeJSON(resolve(root, "config", "repos.json"), { repos: [REPO_CONFIG] });
    writeJSON(resolve(root, "data", "raw", "openai-codex", "issues.json"), [SAMPLE_ISSUE]);

    const err401 = Object.assign(new Error("401 status code (no body)"), { status: 401 });
    vi.stubEnv("LLM_PROVIDER", "openai");
    vi.stubEnv("OPENAI_BASE_URL", "https://api.teamorouter.cn/v1");
    vi.doMock("../../src/llm/client.js", () => ({
      resolveOpenAIBaseUrl: (v: string | undefined) => v,
      callStructured: vi.fn().mockRejectedValue(err401),
    }));

    const { analyzeCommand } = await import("../../src/commands/analyze.js");
    await analyzeCommand(undefined, {
      config: resolve(root, "config", "repos.json"),
      dataDir: resolve(root, "data"),
      concurrency: 2,
      parallel: 1,
    });

    expect(process.exitCode).toBe(1);
    expect(existsSync(resolve(root, "data", "analyzed", "openai-codex", "analyses.json"))).toBe(false);
  });

  it("fails fetchCommand and aggregateCommand when inputs fail or produce empty clusters", async () => {
    const root = makeTempDir("ryu-empty-agg-");
    writeJSON(resolve(root, "config", "repos.json"), { repos: [REPO_CONFIG] });

    // 1. fetchCommand auth failure -> exitCode 1
    vi.doMock("../../src/pipeline/fetcher.js", () => ({
      fetchIssues: vi.fn().mockRejectedValue(Object.assign(new Error("Bad credentials"), { status: 401 })),
    }));
    const { fetchCommand } = await import("../../src/commands/fetch.js");
    await fetchCommand(undefined, {
      config: resolve(root, "config", "repos.json"),
      dataDir: resolve(root, "data"),
      parallel: 1,
    });
    expect(process.exitCode).toBe(1);

    process.exitCode = undefined;

    // 2. aggregateCommand missing analyses -> exitCode 1
    await aggregateCommand(undefined, {
      config: resolve(root, "config", "repos.json"),
      dataDir: resolve(root, "data"),
      similarity: 0.5,
      minClusterSize: 2,
      parallel: 1,
    });
    expect(process.exitCode).toBe(1);

    process.exitCode = undefined;

    // 3. aggregateCommand with 0 included issues -> 0 clusters -> exitCode 1
    writeJSON(resolve(root, "data", "analyzed", "openai-codex", "analyses.json"), {
      repo: "openai/codex",
      last_analyzed: new Date().toISOString(),
      analyses: [
        {
          issue_number: 1,
          issue_url: "https://github.com/openai/codex/issues/1",
          repo: "openai/codex",
          issue_type: "question",
          normalized_need: "Ignored question",
          module_tags: ["docs"],
          user_intent: "Ask",
          severity_hint: "minor",
          confidence: 0.5,
          should_include: false,
          reactions_total: 0,
          comments_count: 0,
          created_at: new Date().toISOString(),
          state: "open",
        },
      ],
      issue_versions: {},
    });
    await aggregateCommand(undefined, {
      config: resolve(root, "config", "repos.json"),
      dataDir: resolve(root, "data"),
      similarity: 0.5,
      minClusterSize: 2,
      parallel: 1,
    });
    expect(process.exitCode).toBe(1);
  });

  it("fails generateCommand on empty or stale aggregated data and preserves last valid reports", async () => {
    const root = makeTempDir("ryu-stale-gen-");
    // 1. Empty aggregated dir -> generateCommand fails with exit code 1
    writeJSON(resolve(root, "config", "repos.json"), { repos: [REPO_CONFIG] });
    process.chdir(root);
    await generateCommand(undefined, {
      config: resolve(root, "config", "repos.json"),
      dataDir: resolve(root, "data"),
      outputDir: resolve(root, "reports"),
    });
    expect(process.exitCode).toBe(1);
    expect(existsSync(resolve(root, "reports", "latest", "cross-product.json"))).toBe(false);

    process.exitCode = undefined;

    // 2. Stale aggregated data (2026-04-06) with existing published report (2026-08-24)
    seedPublishedWorkspace(root, {
      generatedDate: "2026-08-24",
      generatedIso: "2026-04-06T10:19:37.199Z",
      week: "2026-W35",
    });
    const beforeReport = readFileSync(resolve(root, "reports", "latest", "openai-codex.md"), "utf-8");
    const beforeReadme = readFileSync(resolve(root, "README.md"), "utf-8");

    await generateCommand(undefined, {
      config: resolve(root, "config", "repos.json"),
      dataDir: resolve(root, "data"),
      outputDir: resolve(root, "reports"),
      maxAgeHours: 24,
    });

    expect(process.exitCode).toBe(1);
    expect(readFileSync(resolve(root, "reports", "latest", "openai-codex.md"), "utf-8")).toBe(beforeReport);
    expect(readFileSync(resolve(root, "README.md"), "utf-8")).toBe(beforeReadme);
  });

  it("blocks verification on missing, empty, or stale artifacts and passes on fresh artifacts", async () => {
    const root = makeTempDir("ryu-verify-");
    const now = new Date("2026-12-13T09:00:00.000Z");
    const currentWeek = getWeekString(now);

    // 1. Missing artifacts
    const missingRes = verifyReports({ rootDir: root, now, maxAgeHours: 24, requireArchive: true });
    expect(missingRes.ok).toBe(false);
    expect(missingRes.errors.some((e) => e.includes("Missing cross-product summary"))).toBe(true);

    // 2. Empty products array in cross-product.json
    seedPublishedWorkspace(root, {
      generatedDate: "2026-12-13",
      generatedIso: now.toISOString(),
      week: currentWeek,
    });
    writeJSON(resolve(root, "reports", "latest", "cross-product.json"), {
      generatedAt: now.toISOString(),
      products: [],
      hottestSignals: [],
      sharedThemes: [],
      uniqueThemes: {},
    });
    const emptyRes = verifyReports({ rootDir: root, now, maxAgeHours: 24, requireArchive: true });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.errors.some((e) => e.includes("zero products"))).toBe(true);

    // 3. Stale summary (2026-04-06) + stale report (2026-08-24) -> blocked
    const staleRoot = makeTempDir("ryu-verify-stale-");
    seedPublishedWorkspace(staleRoot, {
      generatedDate: "2026-08-24",
      generatedIso: "2026-04-06T10:19:37.199Z",
      week: "2026-W35",
    });
    const staleRes = verifyReports({
      rootDir: staleRoot,
      now,
      maxAgeHours: 24,
      requireArchive: true,
      expectedWeek: currentWeek,
    });
    expect(staleRes.ok).toBe(false);
    expect(staleRes.errors.some((e) => e.includes("stale"))).toBe(true);
    expect(staleRes.errors.some((e) => e.includes("Missing archive directory"))).toBe(true);

    // verifyCommand sets exitCode = 1 when stale
    process.chdir(staleRoot);
    await verifyCommand({
      outputDir: "reports",
      maxAgeHours: 24,
      requireArchive: true,
      expectedWeek: currentWeek,
    });
    expect(process.exitCode).toBe(1);

    process.exitCode = undefined;

    // 4. Fresh, valid artifacts -> passes (and fails when site-dir is missing)
    const freshRoot = makeTempDir("ryu-verify-fresh-");
    seedPublishedWorkspace(freshRoot, {
      generatedDate: "2026-12-13",
      generatedIso: now.toISOString(),
      week: currentWeek,
    });
    const missingSiteRes = verifyReports({
      rootDir: freshRoot,
      siteDir: "site",
      now,
      maxAgeHours: 24,
      requireArchive: true,
      expectedWeek: currentWeek,
    });
    expect(missingSiteRes.ok).toBe(false);
    expect(missingSiteRes.errors.some((e) => e.includes("Missing built site artifact"))).toBe(true);

    const freshRes = verifyReports({
      rootDir: freshRoot,
      now,
      maxAgeHours: 24,
      requireArchive: true,
      expectedWeek: currentWeek,
    });
    expect(freshRes.ok).toBe(true);
    expect(freshRes.errors).toEqual([]);
  });

  it("proves offline HTTP 401 server aborts CLI pipeline with non-zero exit, blocks deployment, and preserves last valid report", async () => {
    const root = makeTempDir("ryu-e2e-401-");
    seedPublishedWorkspace(root, {
      generatedDate: "2026-08-24",
      generatedIso: "2026-04-06T10:19:37.199Z",
      week: "2026-W35",
    });
    writeJSON(resolve(root, "data", "raw", "openai-codex", "issues.json"), [SAMPLE_ISSUE]);

    const snapshotBefore = readFileSync(resolve(root, "reports", "latest", "openai-codex.md"), "utf-8");
    const summaryBefore = readJSON<CrossProductSummary>(resolve(root, "reports", "latest", "cross-product.json"));

    // Start local mock LLM server returning HTTP 401 Unauthorized
    let receivedRequests = 0;
    const server = createServer((_req, res) => {
      receivedRequests += 1;
      res.writeHead(401, { "Content-Type": "application/json", Connection: "close" });
      res.end(JSON.stringify({ error: { message: "Invalid API key" } }));
    });

    await new Promise<void>((resolvePromise) => {
      server.listen(0, "127.0.0.1", () => resolvePromise());
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("Expected numeric port for mock 401 server");
    }
    const baseUrl = `http://127.0.0.1:${address.port}/v1`;
    const cliEntry = resolve(previousCwd, "src", "cli.ts");
    const tsxBin = resolve(previousCwd, "node_modules", ".bin", "tsx");
    const deploySentinel = resolve(root, "DEPLOYED_MARKER");

    try {
      // Simulate the workflow shell pipeline: set -euo pipefail stops on non-zero exit and blocks deploy
      const script = [
        "set -euo pipefail",
        `"${tsxBin}" "${cliEntry}" analyze --config "${resolve(root, "config", "repos.json")}" --data-dir "${resolve(root, "data")}"`,
        `"${tsxBin}" "${cliEntry}" aggregate --config "${resolve(root, "config", "repos.json")}" --data-dir "${resolve(root, "data")}"`,
        `"${tsxBin}" "${cliEntry}" generate --config "${resolve(root, "config", "repos.json")}" --data-dir "${resolve(root, "data")}" --output-dir "${resolve(root, "reports")}" --max-age-hours 24`,
        `"${tsxBin}" "${cliEntry}" verify --output-dir "${resolve(root, "reports")}" --max-age-hours 24 --require-archive`,
        `touch "${deploySentinel}"`,
      ].join("\n");

      const run = await new Promise<{ status: number | null; stdout: string; stderr: string }>(
        (resolveRun, rejectRun) => {
          const child = spawn("bash", ["-c", script], {
            cwd: root,
            env: {
              ...process.env,
              HTTP_PROXY: "",
              HTTPS_PROXY: "",
              http_proxy: "",
              https_proxy: "",
              NO_PROXY: "127.0.0.1,localhost",
              LLM_PROVIDER: "openai",
              OPENAI_API_KEY: "sk-invalid-test",
              OPENAI_BASE_URL: baseUrl,
              ANALYSIS_MODEL: "test-model",
              AGGREGATION_MODEL: "test-model",
            },
          });
          let stdout = "";
          let stderr = "";
          child.stdout.on("data", (chunk) => {
            stdout += String(chunk);
          });
          child.stderr.on("data", (chunk) => {
            stderr += String(chunk);
          });
          child.on("error", rejectRun);
          child.on("close", (code) => {
            resolveRun({ status: code, stdout, stderr });
          });
        }
      );

      expect(receivedRequests).toBeGreaterThanOrEqual(1);
      expect(run.status).not.toBe(0);
      expect(run.stdout + run.stderr).toMatch(/401|authentication failed/i);
      expect(existsSync(deploySentinel)).toBe(false);
      expect(readFileSync(resolve(root, "reports", "latest", "openai-codex.md"), "utf-8")).toBe(snapshotBefore);
      expect(readJSON<CrossProductSummary>(resolve(root, "reports", "latest", "cross-product.json"))).toEqual(summaryBefore);
    } finally {
      server.close();
    }
  });

  it("ensures weekly-report.yml does not mask pipeline failures and gates deploy-pages", () => {
    const workflow = readFileSync(resolve(previousCwd, ".github", "workflows", "weekly-report.yml"), "utf-8");
    expect(workflow).not.toContain("continue-on-error: true");
    expect(workflow).not.toContain("--verbose || true");
    expect(workflow).toContain("set -euo pipefail");
    expect(workflow).toContain("cli.ts verify --max-age-hours 24 --require-archive");
    expect(workflow).toContain("needs: generate-report");
    expect(workflow).not.toContain("if: always()");
  });
});
