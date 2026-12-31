#!/usr/bin/env node
import "dotenv/config";
import { DEFAULT_SIMILARITY_THRESHOLD } from "./config/constants.js";
import { Command } from "commander";
import { setLogLevel } from "./utils/logger.js";
import { parseDecimalInt, parseRepo, parseSince, parseSimilarity, parseWorkerCount } from "./parse.js";
import { fetchCommand } from "./commands/fetch.js";
import { analyzeCommand } from "./commands/analyze.js";
import { aggregateCommand } from "./commands/aggregate.js";
import { generateCommand } from "./commands/generate.js";
import { runCommand } from "./commands/run.js";
import { verifyCommand } from "./commands/verify.js";

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const program = new Command();

program
  .name("ryu")
  .description("ReadYourUsers — Turn public GitHub issues into user demand maps")
  .version("0.1.0")
  .option("--verbose", "Enable verbose logging")
  .hook("preAction", (thisCommand) => {
    if (thisCommand.opts().verbose) {
      setLogLevel("debug");
    }
  });

program
  .command("fetch")
  .description("Fetch issues from GitHub API")
  .argument("[repo]", "Repository in owner/repo format", parseRepo)
  .option("--config <path>", "Path to repos.json", "./config/repos.json")
  .option("--data-dir <path>", "Data directory", "./data")
  .option("--since <date>", "Only fetch issues updated on or after this date (ISO 8601)", parseSince)
  .option("--max-pages <n>", "Maximum pages to fetch", parseDecimalInt)
  .option("--force", "Ignore cache, re-fetch everything")
  .option("--parallel <n>", "Number of repos to process in parallel", parseWorkerCount, 1)
  .action(fetchCommand);

program
  .command("analyze")
  .description("Run LLM analysis on fetched issues")
  .argument("[repo]", "Repository in owner/repo format", parseRepo)
  .option("--config <path>", "Path to repos.json", "./config/repos.json")
  .option("--data-dir <path>", "Data directory", "./data")
  .option("--model <name>", "LLM model to use")
  .option("--concurrency <n>", "Parallel analysis requests", parseWorkerCount, 5)
  .option("--re-analyze", "Re-analyze all issues, not just new ones")
  .option("--since <date>", "Only analyze issues created after this date (ISO 8601)", parseSince)
  .option("--parallel <n>", "Number of repos to analyze in parallel", parseWorkerCount, 1)
  .action(analyzeCommand);

program
  .command("aggregate")
  .description("Cluster and rank analyzed issues")
  .argument("[repo]", "Repository in owner/repo format", parseRepo)
  .option("--config <path>", "Path to repos.json", "./config/repos.json")
  .option("--data-dir <path>", "Data directory", "./data")
  .option("--similarity <n>", "Similarity threshold for clustering", parseSimilarity, DEFAULT_SIMILARITY_THRESHOLD)
  .option("--min-cluster-size <n>", "Minimum issues per cluster", parseDecimalInt, 2)
  .option("--model <name>", "Model for cluster summarization")
  .option("--llm-merge", "Use LLM to merge semantically similar clusters")
  .option("--parallel <n>", "Number of repos to aggregate in parallel", parseWorkerCount, 1)
  .action(aggregateCommand);

program
  .command("generate")
  .description("Generate reports and update README")
  .argument("[repo]", "Repository in owner/repo format", parseRepo)
  .option("--config <path>", "Path to repos.json", "./config/repos.json")
  .option("--data-dir <path>", "Data directory", "./data")
  .option("--output-dir <path>", "Reports output directory", "./reports")
  .option("--llm-themes", "Use LLM-based semantic theme matching across products")
  .option("--max-age-hours <n>", "Reject aggregated inputs older than N hours", parseDecimalInt)
  .action(generateCommand);

program
  .command("verify")
  .description("Verify generated reports and site artifacts are non-empty and fresh")
  .option("--output-dir <path>", "Reports output directory", "./reports")
  .option("--site-dir <path>", "Built Pages site directory to validate")
  .option("--max-age-hours <n>", "Require reports and cross-product summary to be within N hours", parseDecimalInt)
  .option("--require-archive", "Require non-empty archive reports for the current week")
  .option("--expected-week <week>", "Expected archive week string (e.g. 2026-W50)")
  .option("--no-check-readme", "Skip README snapshot check")
  .action(verifyCommand);

program
  .command("run")
  .description("Run full pipeline: fetch → analyze → aggregate → generate")
  .argument("[repo]", "Repository in owner/repo format", parseRepo)
  .option("--config <path>", "Path to repos.json", "./config/repos.json")
  .option("--data-dir <path>", "Data directory", "./data")
  .option("--output-dir <path>", "Reports output directory", "./reports")
  .option("--concurrency <n>", "Parallel analysis requests", parseWorkerCount, 5)
  .option("--max-pages <n>", "Maximum GitHub pages per repository", parseDecimalInt)
  .option("--min-cluster-size <n>", "Minimum issues per cluster", parseDecimalInt, 2)
  .option("--since-days <n>", "Analysis window in days", parseDecimalInt, 30)
  .option("--llm-themes", "Use LLM-based semantic theme matching across products")
  .action(runCommand);

function isDirectRun(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  try {
    await program.parseAsync();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
