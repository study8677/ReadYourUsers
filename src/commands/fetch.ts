import { loadRepoConfigs } from "../config/repos.js";
import { fetchIssues } from "../pipeline/fetcher.js";
import { mapWithConcurrency } from "../utils/concurrency.js";
import { isAuthenticationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

interface FetchCommandOptions {
  config: string;
  dataDir: string;
  since?: string;
  maxPages?: number;
  force?: boolean;
  parallel: number;
}

export async function fetchCommand(
  repo: string | undefined,
  options: FetchCommandOptions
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
    logger.error("No valid repositories configured to fetch.");
    process.exitCode = 1;
    return;
  }

  let succeededRepos = 0;
  let failedRepos = 0;
  let authFailed = false;

  await mapWithConcurrency(validRepos, options.parallel, async (r, index) => {
    if (authFailed) return;
    try {
      const result = await fetchIssues({
        repo: r,
        dataDir: options.dataDir,
        since: options.since,
        maxPages: options.maxPages,
        force: options.force,
      });
      succeededRepos += 1;
      logger.info(`✓ [${index + 1}/${validRepos.length}] ${r}: ${result.totalFetched} issues (${result.newIssues} new, ${result.updatedIssues} updated)`);
    } catch (error) {
      failedRepos += 1;
      if (isAuthenticationError(error)) {
        authFailed = true;
      }
      logger.error(`Failed to fetch ${r}`, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  if (authFailed) {
    logger.error("GitHub authentication failed during fetch. Check READYOURUSERS_GITHUB_TOKEN / GITHUB_TOKEN.");
    process.exitCode = 1;
  } else if ((repo && failedRepos > 0) || (failedRepos > 0 && succeededRepos === 0)) {
    logger.error(`Fetch failed (${failedRepos}/${validRepos.length} repositories failed).`);
    process.exitCode = 1;
  }
}
