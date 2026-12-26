import { loadRepoConfigs } from "../config/repos.js";
import { fetchIssues } from "../pipeline/fetcher.js";
import { analyzeIssues } from "../pipeline/analyzer.js";
import { aggregateIssues } from "../pipeline/aggregator.js";
import { generateReports } from "../pipeline/generator.js";
import { isFatalModelError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

interface RunCommandOptions {
  config: string;
  dataDir: string;
  outputDir: string;
  concurrency: number;
  sinceDays: number;
  maxPages?: number;
  limit?: number;
  minClusterSize?: number;
  llmThemes?: boolean;
}

export async function runCommand(
  repo: string | undefined,
  options: RunCommandOptions
): Promise<void> {
  const configs = loadRepoConfigs(options.config);
  const repos = repo !== undefined ? [repo] : configs.map((c) => c.repo);
  let succeededRepos = 0;
  let failedRepos = 0;

  for (const r of repos) {
    const config = configs.find((c) => c.repo === r);
    if (!config) {
      logger.warn(`Repository ${r} not found in config, skipping`);
      continue;
    }

    const repoIndex = repos.indexOf(r) + 1;
    const repoTotal = repos.length;
    logger.info(`\n${"=".repeat(60)}`);
    logger.info(`[${repoIndex}/${repoTotal}] Running full pipeline for ${config.display_name} (${r})`);
    logger.info(`${"=".repeat(60)}\n`);

    try {
      // Step 1: Fetch
      logger.info(`[${repoIndex}/${repoTotal}] Step 1/4: Fetching issues...`);
      const sinceDate = new Date(Date.now() - options.sinceDays * 86400000).toISOString();
      const fetchResult = await fetchIssues({
        repo: r,
        dataDir: options.dataDir,
        maxPages: options.maxPages,
        since: sinceDate,
      });
      logger.info(
        `Fetched ${fetchResult.totalFetched} issues (${fetchResult.newIssues} new)`
      );

      // Step 2: Analyze (configurable window, default 30 days)
      logger.info(`\n[${repoIndex}/${repoTotal}] Step 2/4: Analyzing issues (last ${options.sinceDays} days, since ${sinceDate.slice(0, 10)})...`);
      const analyzeResult = await analyzeIssues({
        repo: r,
        dataDir: options.dataDir,
        concurrency: options.concurrency,
        since: sinceDate,
        limit: options.limit,
      });
      logger.info(
        `Analyzed ${analyzeResult.totalAnalyzed} issues (${analyzeResult.newAnalyses} new, ${analyzeResult.errors} errors)`
      );
      if (analyzeResult.authErrors > 0) {
        throw new Error(
          `LLM authentication failed (${analyzeResult.authErrors} auth errors) for ${r}`
        );
      }
      if (analyzeResult.attempted > 0 && analyzeResult.newAnalyses === 0 && analyzeResult.errors > 0) {
        throw new Error(
          `All ${analyzeResult.errors} new issue analyses failed for ${r}; aborting before aggregation/reporting`
        );
      }
      if (analyzeResult.errors > 0 && analyzeResult.errors > analyzeResult.newAnalyses) {
        throw new Error("More than half of new analyses failed. Keeping previous reports.");
      }

      if (analyzeResult.totalAnalyzed === 0) {
        throw new Error(`No usable analyses for ${r} in the requested window`);
      }

      // Step 3: Aggregate
      logger.info(`\n[${repoIndex}/${repoTotal}] Step 3/4: Aggregating clusters...`);
      const aggregation = await aggregateIssues({
        repo: r,
        repoConfig: config,
        dataDir: options.dataDir,
        minClusterSize: options.minClusterSize,
        since: sinceDate,
        limit: options.limit,
      });
      logger.info(
        `Generated ${aggregation.clusters.length} clusters from ${aggregation.total_issues_included} issues`
      );
      if (aggregation.clusters.length === 0) {
        throw new Error(`Aggregation produced 0 clusters for ${r}`);
      }

      // Step 4: Generate
      logger.info(`\n[${repoIndex}/${repoTotal}] Step 4/4: Generating reports...`);
      const genResult = await generateReports({
        repo: r,
        repoConfig: config,
        repoConfigs: configs,
        dataDir: options.dataDir,
        outputDir: options.outputDir,
        useLlmThemes: options.llmThemes,
        maxAgeHours: 24,
      });
      logger.info(`Report: ${genResult.reportPath}`);

      succeededRepos += 1;
      logger.info(`\n✓ [${repoIndex}/${repoTotal}] Pipeline complete for ${r}\n`);
    } catch (error) {
      failedRepos += 1;
      logger.error(`Pipeline failed for ${r}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exitCode = 1;
      if (isFatalModelError(error)) break;
    }
  }

  if (succeededRepos === 0 || (repo && failedRepos > 0)) {
    logger.error(
      `Pipeline completed with zero usable repository outputs (${failedRepos} failed).`
    );
    process.exitCode = 1;
  }
}
