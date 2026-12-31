import { cacheMeta, rawIssue, rawIssues } from "../schemas/artifacts.js";
import { cutoffTime } from "../utils/dates.js";
import { Octokit } from "@octokit/rest";
import { throttling } from "@octokit/plugin-throttling";
import { resolve } from "node:path";
import type { RawIssue, RepoCacheMeta } from "../models/issue.js";
import { readJSON, writeJSON } from "../utils/cache.js";
import { repoSlug } from "../config/repos.js";
import { GITHUB_PER_PAGE } from "../config/constants.js";
import { logger } from "../utils/logger.js";

const ThrottledOctokit = Octokit.plugin(throttling);

function isNotModified(error: unknown): boolean {
  if (typeof error === "object" && error !== null && "status" in error) {
    return (error as { status: number }).status === 304;
  }
  return false;
}

function createOctokit(): InstanceType<typeof ThrottledOctokit> {
  const token =
    process.env.READYOURUSERS_GITHUB_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) {
    throw new Error(
      "READYOURUSERS_GITHUB_TOKEN (or GITHUB_TOKEN) not set. Copy .env.example to .env and add your token."
    );
  }

  return new ThrottledOctokit({
    auth: token,
    throttle: {
      onRateLimit: (retryAfter: number, options: Record<string, unknown>, _octokit: unknown, retryCount: number) => {
        logger.warn(`Rate limited, retrying after ${retryAfter}s`, {
          method: options.method as string,
          url: options.url as string,
          retryCount,
        });
        return retryCount < 3;
      },
      onSecondaryRateLimit: (retryAfter: number, options: Record<string, unknown>) => {
        logger.warn(`Secondary rate limit hit, retrying after ${retryAfter}s`, {
          method: options.method as string,
          url: options.url as string,
        });
        return true;
      },
    },
  });
}

export interface FetchOptions {
  repo: string;
  dataDir: string;
  since?: string;
  maxPages?: number;
  force?: boolean;
}

export interface FetchResult {
  repo: string;
  totalFetched: number;
  newIssues: number;
  updatedIssues: number;
  cachedPath: string;
}

export async function fetchIssues(options: FetchOptions): Promise<FetchResult> {
  const { repo, dataDir, since, maxPages, force } = options;
  const [owner, repoName] = repo.split("/");

  const slug = repoSlug(repo);
  const dir = resolve(dataDir, "raw", slug);
  const issuesPath = resolve(dir, "issues.json");
  const metaPath = resolve(dir, "meta.json");

  const startedAt = new Date().toISOString();
  if (maxPages !== undefined && (!Number.isSafeInteger(maxPages) || maxPages < 1)) {
    throw new Error("maxPages must be a positive integer");
  }

  // Load existing cache
  let existingIssues: RawIssue[] = [];
  let meta;
  if (!force) {
    const cached = readJSON(issuesPath, rawIssues);
    existingIssues = cached ?? [];
    if (cached) meta = readJSON(metaPath, cacheMeta(repo));
    if (meta?.total_issues !== undefined && meta.total_issues !== existingIssues.length) {
      logger.warn(`Ignoring inconsistent cache metadata at ${metaPath}`);
      meta = null;
    }
  }

  const existingMap = new Map(existingIssues.map((i) => [i.number, i]));
  // GitHub timestamps have whole-second precision. Replay the second in
  // which the previous request started, but keep explicit cutoffs exact.
  let resumeSince = meta?.incomplete_since;
  if (meta && resumeSince === undefined) {
    resumeSince = new Date(Math.floor(Date.parse(meta.last_fetched) / 1000) * 1000).toISOString();
  }
  const sinceDate = since ?? resumeSince ?? undefined;

  logger.info(`Fetching issues from ${repo}`, {
    cached: existingMap.size,
    since: sinceDate ?? "beginning",
  });

  // GitHub filters by last update, before ordering and pagination. Ask for
  // the preceding whole second so an update exactly at our cutoff survives
  // an exclusive API boundary; apply the precise cutoff below.
  const cutoff = sinceDate !== undefined ? cutoffTime(sinceDate) : NaN;
  const octokit = createOctokit();
  const apiSince = Number.isFinite(cutoff)
    ? new Date((Math.ceil(cutoff / 1000) - 1) * 1000).toISOString()
    : undefined;
  const window = sinceDate ?? null;
  let currentEtag: string | null = null;
  let completeWindow: string | null | undefined;
  // A narrower explicit query cannot close a gap left by an earlier request.
  const hasGap = since !== undefined && (resumeSince === null ||
    (resumeSince !== undefined && Date.parse(resumeSince) < cutoff));
  let incompleteSince = hasGap ? resumeSince : undefined;
  let page = 1;
  let newCount = 0;
  let updatedCount = 0;

  while (true) {
    if (maxPages && page > maxPages) {
      if (!hasGap) incompleteSince = window;
      break;
    }

    logger.debug(`Fetching page ${page}`, { repo, page });

    // A first-page validator cannot certify later pages or a different window.
    const validator = page === 1 && existingIssues.length && meta?.etag_complete_since === window
      ? meta.etag : null;
    let response;
    try {
      response = await octokit.issues.listForRepo({
        owner,
        repo: repoName,
        state: "all",
        sort: "created",
        direction: "desc",
        since: apiSince,
        per_page: GITHUB_PER_PAGE,
        page,
        ...(validator && { headers: { "If-None-Match": validator } }),
      });
    } catch (error) {
      if (!validator || !isNotModified(error)) throw error;
      logger.info(`ETag match — no changes for ${repo}, using cache`);
      return { repo, totalFetched: existingIssues.length, newIssues: 0, updatedIssues: 0, cachedPath: issuesPath };
    }

    const items = response.data;
    if (page === 1) {
      currentEtag = response.headers.etag ?? null;
      if (items.length < GITHUB_PER_PAGE) completeWindow = window;
    }
    if (items.length === 0) break;

    for (const item of items) {
      // Skip pull requests
      if (item.pull_request) continue;

      if (Date.parse(item.updated_at) < cutoff) continue;

      const issue: RawIssue = {
        id: item.id,
        number: item.number,
        title: item.title,
        body: item.body ?? null,
        state: item.state as "open" | "closed",
        labels: (item.labels ?? [])
          .filter((l): l is { name: string } => typeof l === "object" && l !== null && "name" in l)
          .map((l) => ({ name: l.name ?? "" })),
        reactions: item.reactions
          ? {
              total_count: item.reactions.total_count ?? 0,
              "+1": item.reactions["+1"] ?? 0,
              "-1": item.reactions["-1"] ?? 0,
              laugh: item.reactions.laugh ?? 0,
              hooray: item.reactions.hooray ?? 0,
              confused: item.reactions.confused ?? 0,
              heart: item.reactions.heart ?? 0,
              rocket: item.reactions.rocket ?? 0,
              eyes: item.reactions.eyes ?? 0,
            }
          : {
              total_count: 0,
              "+1": 0,
              "-1": 0,
              laugh: 0,
              hooray: 0,
              confused: 0,
              heart: 0,
              rocket: 0,
              eyes: 0,
            },
        comments: item.comments,
        created_at: item.created_at,
        updated_at: item.updated_at,
        closed_at: item.closed_at ?? null,
        user: {
          login: item.user?.login ?? "unknown",
          id: item.user?.id ?? 0,
        },
        html_url: item.html_url,
      };

      const checked = rawIssue.safeParse(issue);
      if (!checked.success) {
        throw new Error(`Invalid GitHub issue ${repo}#${issue.number}: ${checked.error.issues[0].path.join(".")}`);
      }
      const existing = existingMap.get(issue.number);
      if (existing && Date.parse(existing.updated_at) > Date.parse(issue.updated_at)) continue;
      if (!existing) {
        newCount++;
      } else if (existing.updated_at !== issue.updated_at) {
        updatedCount++;
      }
      existingMap.set(issue.number, issue);
    }

    if (items.length < GITHUB_PER_PAGE) break;
    page++;
  }

  // Write results
  const allIssues = Array.from(existingMap.values()).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  writeJSON(issuesPath, allIssues);

  const newMeta: RepoCacheMeta = {
    repo,
    etag: currentEtag,
    etag_complete_since: completeWindow,
    incomplete_since: incompleteSince,
    last_fetched: startedAt,
    total_issues: allIssues.length,
    oldest_created_at: allIssues.length > 0 ? allIssues[allIssues.length - 1].created_at : null,
    newest_created_at: allIssues.length > 0 ? allIssues[0].created_at : null,
  };
  writeJSON(metaPath, newMeta);

  logger.info(`Fetch complete for ${repo}`, {
    total: allIssues.length,
    new: newCount,
    updated: updatedCount,
  });

  return {
    repo,
    totalFetched: allIssues.length,
    newIssues: newCount,
    updatedIssues: updatedCount,
    cachedPath: issuesPath,
  };
}
