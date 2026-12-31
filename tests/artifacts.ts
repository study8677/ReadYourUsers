import { join } from "node:path";
import type { RepoAggregation } from "../src/models/cluster.js";
import { generateReports } from "../src/pipeline/generator.js";
import { writeJSON } from "../src/utils/cache.js";
import { workspace } from "./workspace.js";

export const now = new Date("2026-01-01T10:00:00Z");
export const repo = "org/app";
export const config = { repo, display_name: "App & Co", weight: 1, category: "Tools", include_in_homepage: true };
export const cluster = {
  cluster_id: "one", title: "Export | data", summary: "Support <CSV>", category: "__proto__",
  representative_need: "Export", issue_numbers: [1], issue_urls: ["https://github.com/org/app/issues/1"],
  sample_titles: ["Export"], volume: 1, open_count: 1, closed_count: 0,
  demand_score: 2, rising_score: 1, avg_reactions: 1, avg_comments: 2,
  date_first_seen: now.toISOString(), date_last_seen: now.toISOString(), repos_affected: [repo],
};
export const aggregation: RepoAggregation = {
  repo, display_name: config.display_name, generated_at: now.toISOString(),
  window_start: "2025-12-01", window_end: now.toISOString(), total_issues_analyzed: 2,
  total_issues_included: 1, category_breakdown: { ["__proto__"]: 1 }, clusters: [cluster],
};

export function setup() {
  const root = workspace();
  const path = (file: string) => join(root, file);
  const outputDir = path("reports");
  const dataDir = path("data");
  const clusters = path("data/aggregated/org-app/clusters.json");
  const summary = path("reports/latest/cross-product.json");
  writeJSON(path("config/repos.json"), { repos: [config] });
  writeJSON(clusters, aggregation);
  async function generate() {
    const cwd = process.cwd();
    process.chdir(root);
    try {
      return await generateReports({
        repo, repoConfig: config, repoConfigs: [config], dataDir, outputDir, maxAgeHours: 24, now,
      });
    } finally {
      process.chdir(cwd);
    }
  }
  return { root, path, outputDir, clusters, summary, generate };
}
