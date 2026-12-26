import { loadRepoConfigs } from "../config/repos.js";
import { aggregateIssues } from "../pipeline/aggregator.js";
import { mapWithConcurrency } from "../utils/concurrency.js";
import { isFatalModelError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

interface AggregateCommandOptions {
  config: string;
  dataDir: string;
  similarity: number;
  minClusterSize: number;
  model?: string;
  llmMerge?: boolean;
  parallel: number;
}

export async function aggregateCommand(
  repo: string | undefined,
  options: AggregateCommandOptions
): Promise<void> {
  const configs = loadRepoConfigs(options.config);
  const repos = repo !== undefined ? [repo] : configs.map((c) => c.repo);
  const validRepos = repos.filter((r) => {
    if (!configs.find((c) => c.repo === r)) {
      logger.warn(`Repository ${r} not found in config, skipping`);
      return false;
    }
    return true;
  });

  if (validRepos.length === 0) {
    logger.error("No valid repositories configured to aggregate.");
    process.exitCode = 1;
    return;
  }

  let succeededRepos = 0;
  let failedRepos = 0;
  let totalClusters = 0;
  let blocked = false;

  await mapWithConcurrency(validRepos, options.parallel, async (r, index) => {
    if (blocked) return;
    const config = configs.find((c) => c.repo === r)!;
    try {
      const result = await aggregateIssues({
        repo: r,
        repoConfig: config,
        dataDir: options.dataDir,
        similarityThreshold: options.similarity,
        minClusterSize: options.minClusterSize,
        model: options.model,
        useLlmMerge: options.llmMerge,
      });
      if (result.clusters.length > 0) {
        succeededRepos += 1;
        totalClusters += result.clusters.length;
      } else {
        logger.warn(`Aggregation produced 0 clusters for ${r}`);
      }
      logger.info(
        `✓ [${index + 1}/${validRepos.length}] ${r}: ${result.clusters.length} clusters from ${result.total_issues_included} issues`
      );
    } catch (error) {
      if (isFatalModelError(error)) blocked = true;
      failedRepos += 1;
      logger.error(`Failed to aggregate ${r}`, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  if (blocked) {
    logger.error("LLM access failed during aggregation. Blocking report publication.");
    process.exitCode = 1;
  } else if (
    (repo && failedRepos > 0) ||
    (failedRepos > 0 && succeededRepos === 0) ||
    totalClusters === 0
  ) {
    logger.error(
      `Aggregation produced no usable clusters (${failedRepos}/${validRepos.length} failed, ${totalClusters} total clusters).`
    );
    process.exitCode = 1;
  }
}
