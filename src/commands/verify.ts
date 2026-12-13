import { verifyReports } from "../pipeline/verifier.js";
import { logger } from "../utils/logger.js";

interface VerifyCommandOptions {
  outputDir: string;
  siteDir?: string;
  maxAgeHours?: number;
  requireArchive?: boolean;
  expectedWeek?: string;
  checkReadme?: boolean;
}

export async function verifyCommand(options: VerifyCommandOptions): Promise<void> {
  const result = verifyReports({
    outputDir: options.outputDir,
    siteDir: options.siteDir,
    maxAgeHours: options.maxAgeHours,
    requireArchive: options.requireArchive,
    expectedWeek: options.expectedWeek,
    checkReadme: options.checkReadme,
  });

  for (const warning of result.warnings) {
    logger.warn(warning);
  }

  if (!result.ok) {
    for (const err of result.errors) {
      logger.error(`Verification failed: ${err}`);
    }
    logger.error(
      `Report artifact verification failed with ${result.errors.length} error(s); blocking commit and deployment.`
    );
    process.exitCode = 1;
    return;
  }

  logger.info("✓ Report artifact verification passed", result.stats);
}
