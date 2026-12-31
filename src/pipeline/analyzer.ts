import { analysisCache, rawIssues } from "../schemas/artifacts.js";
import { InvalidJSONError } from "../utils/files.js";
import { matchesIssue } from "./issue-version.js";
import { cutoffTime } from "../utils/dates.js";
import { z } from "zod";
import { resolve } from "node:path";
import type { RawIssue } from "../models/issue.js";
import type { IssueAnalysis, AnalysisCache } from "../models/analysis.js";
import { IssueAnalysisSchema } from "../schemas/analysis.js";
import { callStructured } from "../llm/client.js";
import {
  ISSUE_ANALYSIS_SYSTEM_PROMPT,
  buildIssueAnalysisUserPrompt,
} from "../llm/prompts.js";
import { readJSON, writeJSON } from "../utils/cache.js";
import { repoSlug } from "../config/repos.js";
import { ANALYSIS_MODEL } from "../config/constants.js";
import { mapWithConcurrency } from "../utils/concurrency.js";
import { isAuthenticationError, isFatalModelError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export interface AnalyzeOptions {
  repo: string;
  dataDir: string;
  model?: string;
  concurrency?: number;
  reAnalyze?: boolean;
  /** Only analyze issues created after this date */
  since?: string;
  limit?: number;
}

export interface AnalyzeResult {
  repo: string;
  totalAnalyzed: number;
  newAnalyses: number;
  skipped: number;
  errors: number;
  attempted: number;
  authErrors: number;
}

export async function analyzeIssues(options: AnalyzeOptions): Promise<AnalyzeResult> {
  const {
    repo,
    dataDir,
    model = ANALYSIS_MODEL,
    concurrency = 5,
    reAnalyze = false,
    since,
  } = options;

  const slug = repoSlug(repo);
  const issuesPath = resolve(dataDir, "raw", slug, "issues.json");
  const cachePath = resolve(dataDir, "analyzed", slug, "analyses.json");

  // Load issues, optionally filter by date
  let issues = readJSON(issuesPath, rawIssues);
  if (!issues || issues.length === 0) {
    throw new Error(
      `No issues found at ${issuesPath}. Run 'ryu fetch ${repo}' first.`
    );
  }

  const now = Date.now();
  const sinceDate = since === undefined ? -Infinity : cutoffTime(since);
  issues = issues.filter(issue => {
    const created = Date.parse(issue.created_at);
    return created >= sinceDate && created <= now;
  });
  if (since !== undefined) {
    logger.info(`Filtered to ${issues.length} issues since ${since}`);
  }

  if (options.limit) issues = issues.slice(0, options.limit);

  // Refresh only the selected issues. Explicit re-analysis can also
  // rebuild a malformed cache, but must still propagate read failures.
  let cache: z.infer<ReturnType<typeof analysisCache>> | null = null;
  try {
    cache = readJSON(cachePath, analysisCache(repo));
  } catch (error) {
    if (!reAnalyze || !(error instanceof InvalidJSONError)) throw error;
    logger.warn(`Rebuilding invalid analysis cache at ${cachePath}`);
  }

  const existingMap = new Map(cache?.analyses.map(a => [a.issue_number, a]));

  // Determine which issues need analysis
  const toAnalyze = issues.filter((issue) => {
    if (reAnalyze) return true;
    const previous = existingMap.get(issue.number);
    const cachedVersion = cache?.issue_versions[issue.number];
    return !previous || !matchesIssue(previous, cachedVersion, issue);
  });

  const skipped = issues.length - toAnalyze.length;
  logger.info(`Analyzing issues for ${repo}`, {
    total: issues.length,
    toAnalyze: toAnalyze.length,
    cached: existingMap.size,
  });

  if (toAnalyze.length === 0) {
    logger.info("All issues already analyzed, skipping");
    return {
      repo,
      totalAnalyzed: skipped,
      newAnalyses: 0,
      skipped: issues.length,
      errors: 0,
      attempted: 0,
      authErrors: 0,
    };
  }

  let fatalError: unknown;
  let errorCount = 0;
  let authErrorCount = 0;
  let newCount = 0;
  let completedCount = 0;
  const progressInterval = Math.max(1, Math.floor(toAnalyze.length / 20)); // Log every ~5%

  const batchSize = model === "gemini-4-hydrogen-free" ? 8 : 1;
  const batches: RawIssue[][] = [];
  for (let i = 0; i < toAnalyze.length; i += batchSize) {
    batches.push(toAnalyze.slice(i, i + batchSize));
  }

  const results = (await mapWithConcurrency(batches, concurrency, async (batch) => {
    if (fatalError) return [];
    try {
      const outputs = await analyzeBatch(repo, model, batch);
      newCount += outputs.length;
      return outputs;
    } catch (error) {
      errorCount += batch.length;
      if (isFatalModelError(error)) fatalError = error;
      if (isAuthenticationError(error)) authErrorCount++;
      logger.error(`Failed to analyze ${repo} issues ${batch.map(i => i.number).join(", ")}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    } finally {
      completedCount += batch.length;
      if (completedCount % progressInterval === 0 || completedCount === toAnalyze.length) {
        logger.info(`Analysis progress: ${completedCount}/${toAnalyze.length}`, {
          new: newCount, errors: errorCount,
        });
      }
    }
  })).flat();

  // Never mark an older cached analysis as current after a failed refresh.
  const issueVersions = { ...cache?.issue_versions };
  const versions = new Map(toAnalyze.map(issue => [issue.number, issue.updated_at]));
  results.forEach(result => {
    existingMap.set(result.issue_number, result);
    issueVersions[result.issue_number] = versions.get(result.issue_number)!;
  });

  const updatedCache: AnalysisCache = {
    repo,
    last_analyzed: new Date().toISOString(),
    analyses: Array.from(existingMap.values()),
    issue_versions: issueVersions,
  };

  if (newCount === 0 && errorCount > 0) {
    logger.warn(`Skipping cache write for ${repo}: all ${errorCount} analyses failed`);
  } else {
    writeJSON(cachePath, updatedCache);
  }

  if (fatalError) throw fatalError;

  logger.info(`Analysis complete for ${repo}`, {
    total: updatedCache.analyses.length,
    new: newCount,
    errors: errorCount,
  });

  // Warn prominently if error rate is high
  const errorRate = toAnalyze.length > 0 ? errorCount / toAnalyze.length : 0;
  if (errorCount > 0) {
    logger.warn(
      `⚠ ${errorCount}/${toAnalyze.length} analyses failed (${(errorRate * 100).toFixed(1)}% error rate)`,
      { repo, errors: errorCount, attempted: toAnalyze.length }
    );
  }
  if (errorRate > 0.5) {
    logger.error(
      `High error rate for ${repo}: ${(errorRate * 100).toFixed(0)}% of analyses failed. Check LLM provider status.`
    );
  }

  return {
    repo,
    totalAnalyzed: skipped + newCount,
    newAnalyses: newCount,
    skipped,
    errors: errorCount,
    attempted: toAnalyze.length,
    authErrors: authErrorCount,
  };
}

async function analyzeBatch(repo: string, model: string, issues: RawIssue[]): Promise<IssueAnalysis[]> {
  const prompts = issues.map(issue => buildIssueAnalysisUserPrompt({
    ...issue, labels: issue.labels.map(l => l.name), repo,
  }));
  const common = { model, systemPrompt: ISSUE_ANALYSIS_SYSTEM_PROMPT, useCache: true };
  const outputs = issues.length === 1
    ? [{ ...await callStructured({
        ...common, userPrompt: prompts[0], schema: IssueAnalysisSchema, schemaName: "issue_analysis",
      }), issue_number: issues[0].number }]
    : (await callStructured({
        ...common,
        systemPrompt: common.systemPrompt + "\nAnalyze each numbered issue independently. Return one result per number. Use identical short normalized needs and the same first tag for matching underlying issues.",
        userPrompt: JSON.stringify(prompts.map((text, index) => ({ issue_number: issues[index].number, text }))),
        schema: z.object({ results: z.array(IssueAnalysisSchema.extend({ issue_number: z.number().int() })) }),
        schemaName: "issue_batch",
        maxTokens: issues.length * 640,
      })).results;
  const byNumber = new Map(outputs.map(item => [item.issue_number, item]));
  if (outputs.length !== issues.length || issues.some(issue => !byNumber.has(issue.number))) {
    throw new Error("Model returned missing, duplicate or unexpected issue numbers");
  }
  return issues.map(issue => ({
    ...byNumber.get(issue.number)!,
    repo, issue_number: issue.number, issue_url: issue.html_url,
    reactions_total: issue.reactions.total_count, comments_count: issue.comments,
    created_at: issue.created_at, state: issue.state,
  }));
}
