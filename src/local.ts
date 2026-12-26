import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { writeJSON } from "./utils/cache.js";
import { loadRepoConfigs } from "./config/repos.js";

async function preview(): Promise<void> {
  // Select Ollama before importing modules that read their defaults on startup.
  const model = process.env.OLLAMA_MODEL || "qwen2.5:1.5b";
  Object.assign(process.env, {
    LLM_PROVIDER: "openai",
    OPENAI_BASE_URL: "http://127.0.0.1:11434/v1",
    OPENAI_API_KEY: "ollama",
    ANALYSIS_MODEL: model,
    AGGREGATION_MODEL: model,
  });
  if (!process.env.READYOURUSERS_GITHUB_TOKEN && !process.env.GITHUB_TOKEN) {
    process.env.GITHUB_TOKEN = execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
  }

  const { runCommand } = await import("./commands/run.js");
  const { verifyReports } = await import("./pipeline/verifier.js");
  const { buildSite } = await import("./site/build.js");
  const repos = loadRepoConfigs().filter(({ repo }) =>
    ["anthropics/claude-code", "openai/codex"].includes(repo)
  );
  const root = resolve(".preview");
  mkdirSync(resolve(root, "config"), { recursive: true });
  process.chdir(root);
  const config = "config/repos.json";
  writeJSON(config, { repos });
  await runCommand(undefined, {
    config, dataDir: "data", outputDir: "reports", concurrency: 1,
    maxPages: 1, limit: 20, sinceDays: 30, minClusterSize: 1,
  });
  if (process.exitCode) return;
  buildSite();
  const result = verifyReports({ siteDir: "site", requireArchive: true, maxAgeHours: 24 });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  console.log("Verified local preview", result.stats, resolve("site/zh/index.html"));
}

preview().catch(error => {
  console.error(error instanceof Error ? error.message : "Local preview failed");
  process.exitCode = 1;
});
