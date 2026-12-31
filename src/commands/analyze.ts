import { loadRepoConfigs } from "../config/repos.js";
import { analyzeIssues } from "../pipeline/analyzer.js";
import { TREND_WINDOW_DAYS } from "../config/constants.js";
import { resolveOpenAIBaseUrl } from "../llm/client.js";
import { mapWithConcurrency } from "../utils/concurrency.js";
import { isAuthenticationError, isFatalModelError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

interface AnalyzeCommandOptions {
  config: string;
  dataDir: string;
  model?: string;
  concurrency: number;
  reAnalyze?: boolean;
  since?: string;
  parallel: number;
}

export async function analyzeCommand(
  repo: string | undefined,
  options: AnalyzeCommandOptions
): Promise<void> {
  if ((process.env.LLM_PROVIDER ?? "anthropic") === "openai") {
    resolveOpenAIBaseUrl(process.env.OPENAI_BASE_URL);
  }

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
    logger.error("No valid repositories configured to analyze.");
    process.exitCode = 1;
    return;
  }

  let failedRepos = 0;
  let reposWithAnalyses = 0;
  let totalNewAnalyses = 0;
  let totalErrors = 0;
  let totalAttempted = 0;
  let totalAuthErrors = 0;
  let blocked = false;

  await mapWithConcurrency(validRepos, options.parallel, async (r, index) => {
    if (blocked) return;
    try {
      const result = await analyzeIssues({
        repo: r,
        dataDir: options.dataDir,
        model: options.model,
        concurrency: options.concurrency,
        reAnalyze: options.reAnalyze,
        since: options.since ?? new Date(Date.now() - TREND_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString(),
      });
      logger.info(
        `✓ [${index + 1}/${validRepos.length}] ${r}: ${result.totalAnalyzed} analyzed (${result.newAnalyses} new, ${result.skipped} skipped, ${result.errors} errors)`
      );
      totalNewAnalyses += result.newAnalyses;
      totalErrors += result.errors;
      totalAttempted += result.attempted;
      totalAuthErrors += result.authErrors;

      if (result.attempted > 0 && result.newAnalyses === 0 && result.errors > 0) {
        failedRepos += 1;
      } else if (result.newAnalyses > 0 || result.totalAnalyzed > 0) {
        reposWithAnalyses += 1;
      }
    } catch (error) {
      failedRepos += 1;
      if (isFatalModelError(error)) blocked = true;
      if (isAuthenticationError(error)) {
        totalAuthErrors += 1;
      }
      logger.error(`Failed to analyze ${r}`, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  if (totalAuthErrors > 0) {
    logger.error(
      "LLM authentication failed (HTTP 401/403 or missing API key). Check OPENAI_API_KEY and OPENAI_BASE_URL; aborting to prevent deploying stale/empty data."
    );
    process.exitCode = 1;
  } else if (blocked) {
    logger.error("LLM access blocked. Check quota, billing and model routing before retrying.");
    process.exitCode = 1;
  } else if (totalAttempted > 0 && totalErrors > 0 && totalNewAnalyses === 0) {
    logger.error(
      "All new LLM analyses failed with zero successes. Check LLM credentials and endpoint configuration."
    );
    process.exitCode = 1;
  } else if (totalErrors > totalNewAnalyses) {
    logger.error("More than half of new analyses failed. Keeping previous reports.");
    process.exitCode = 1;
  } else if (
    (repo && failedRepos > 0) ||
    (failedRepos > 0 && reposWithAnalyses === 0) ||
    reposWithAnalyses === 0
  ) {
    logger.error(
      "LLM analysis produced no usable results. Check OPENAI_API_KEY and OPENAI_BASE_URL " +
        "(must be a valid https URL such as https://openrouter.ai/api/v1)."
    );
    process.exitCode = 1;
  }
}
