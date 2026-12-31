import { loadRepoConfigs } from "../config/repos.js";
import {
  generateReports,
  MissingAggregatedDataError,
  StaleAggregatedDataError,
} from "../pipeline/generator.js";
import { logger } from "../utils/logger.js";
import { isFatalModelError } from "../utils/errors.js";

interface GenerateCommandOptions {
  config: string;
  dataDir: string;
  outputDir: string;
  llmThemes?: boolean;
  maxAgeHours?: number;
}

export async function generateCommand(
  repo: string | undefined,
  options: GenerateCommandOptions
): Promise<void> {
  const configs = loadRepoConfigs(options.config);
  const repos = repo !== undefined ? [repo] : configs.map((c) => c.repo);
  let generatedCount = 0;

  for (const r of repos) {
    const config = configs.find((c) => c.repo === r);
    if (!config) {
      logger.warn(`Repository ${r} not found in config, skipping`);
      continue;
    }

    try {
      const result = await generateReports({
        repo: r,
        repoConfig: config,
        repoConfigs: configs,
        dataDir: options.dataDir,
        outputDir: options.outputDir,
        useLlmThemes: options.llmThemes,
        maxAgeHours: options.maxAgeHours,
      });
      generatedCount += 1;
      logger.info(`✓ ${r}: Report at ${result.reportPath}`, {
        readmeUpdated: result.readmeUpdated,
      });
    } catch (error) {
      if (
        !repo &&
        (error instanceof MissingAggregatedDataError ||
          error instanceof StaleAggregatedDataError)
      ) {
        logger.warn(`Skipping ${r}: aggregated data is missing or stale`, {
          error: error.message,
        });
        continue;
      }

      logger.error(`Failed to generate reports for ${r}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exitCode = 1;
      if (isFatalModelError(error)) break;
    }
  }

  if (generatedCount === 0) {
    logger.error(
      "Report generation produced zero reports (all aggregated inputs were missing, empty, or stale)."
    );
    process.exitCode = 1;
  }
}
