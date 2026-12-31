import { z } from "zod";
import { conflictingReportSlug, RepoName } from "../config/repos.js";
import { isoDate, timestamp } from "../utils/dates.js";
import { topics } from "../pipeline/feedback.js";
import { IssueAnalysisSchema } from "./analysis.js";

const count = z.number().int().safe().nonnegative();
const score = z.number().finite().nonnegative();
const state = z.enum(["open", "closed"]);
const text = z.string().min(1);
const issueUrl = z.string().url().regex(/^https?:\/\/[^\s<>"()|\\]+$/i);

function uniqueIssueNumbers(rows: { number: number }[]): boolean {
  return new Set(rows.map(issue => issue.number)).size === rows.length;
}

export const rawIssue = z.object({
  id: count, number: count, title: z.string(), body: z.string().nullable(), state,
  labels: z.array(z.object({ name: z.string() })),
  reactions: z.object({
    total_count: count, "+1": count, "-1": count, laugh: count, hooray: count,
    confused: count, heart: count, rocket: count, eyes: count,
  }),
  comments: count, created_at: timestamp, updated_at: timestamp, closed_at: timestamp.nullable(),
  user: z.object({ login: z.string(), id: count }), html_url: issueUrl,
});

export const rawIssues = rawIssue.array().refine(uniqueIssueNumbers, "Duplicate issue number");

// Aggregation also accepts older, version-only snapshots.
export const issueVersions = z.array(z.object({
  number: count, created_at: text, updated_at: text,
  state: state.optional(), comments: count.optional(), html_url: issueUrl.optional(),
  reactions: z.object({ total_count: count }).optional(),
})).refine(uniqueIssueNumbers, "Duplicate issue number");

export const cacheMeta = (repo: string) => z.object({
  repo: z.literal(repo).optional(), last_fetched: timestamp, etag: z.string().nullable(),
  etag_complete_since: isoDate.nullish(), incomplete_since: isoDate.nullish(),
  total_issues: count.optional(),
});

export const analysisCache = (repo: string) => z.object({
  repo: z.literal(repo), last_analyzed: timestamp.optional(),
  issue_versions: z.record(z.string().regex(/^\d+$/), text),
  analyses: z.array(IssueAnalysisSchema.extend({
    repo: z.literal(repo), issue_number: count, issue_url: issueUrl,
    reactions_total: count, comments_count: count, created_at: text, state,
  })).refine(rows => new Set(rows.map(a => a.issue_number)).size === rows.length,
    "Duplicate analysis for issue number"),
});

const cluster = z.object({
  cluster_id: text, title: text, summary: text, category: text, representative_need: text,
  issue_numbers: count.array(), issue_urls: issueUrl.array(), sample_titles: z.string().array(),
  demand_score: score, rising_score: score, volume: count, open_count: count, closed_count: count,
  avg_reactions: score, avg_comments: score, date_first_seen: isoDate, date_last_seen: isoDate,
  repos_affected: RepoName.array(),
});

// Preserve own keys such as "__proto__" which z.record drops when cloning.
const breakdown = z.custom<Record<string, number>>(value =>
  !!value && typeof value === "object" && !Array.isArray(value) &&
  Object.values(value).every(n => count.safeParse(n).success), "Invalid category counts");

const aggregation = z.object({
  repo: RepoName, display_name: text, generated_at: timestamp,
  window_start: isoDate, window_end: isoDate,
  total_issues_analyzed: count, total_issues_included: count,
  clusters: cluster.array(), category_breakdown: breakdown,
}).refine(a => a.total_issues_included <= a.total_issues_analyzed, "Included issues exceed analyzed issues");

export const repoAggregation = (repo: string) =>
  aggregation.refine(a => a.repo === repo, `Expected aggregation for ${repo}`);

const product = z.object({
  repo: RepoName, slug: text, displayName: text, category: text, generatedAt: timestamp,
  totalIssuesAnalyzed: count, totalIssuesIncluded: count, totalClusters: count,
  topNeed: cluster.nullable(), risingNeed: cluster.nullable(), dominantCategory: z.string().nullable(),
  reportPaths: z.object({ en: text, zh: text }), aggregation,
}).refine(p => p.slug === p.repo.replace("/", "-") && p.repo === p.aggregation.repo,
  "Invalid product slug or repository")
  .refine(p => p.reportPaths.en === `reports/latest/${p.slug}.md` &&
    p.reportPaths.zh === `reports/latest/${p.slug}.zh.md`, "Invalid product report paths")
  .refine(p => p.totalIssuesIncluded === p.aggregation.total_issues_included &&
    p.totalIssuesAnalyzed === p.aggregation.total_issues_analyzed &&
    p.totalClusters === p.aggregation.clusters.length &&
    Date.parse(p.generatedAt) === Date.parse(p.aggregation.generated_at),
    "Product counts or timestamp disagree with aggregation");

export const crossProductSummary = z.object({
  generatedAt: timestamp,
  products: product.array().refine(products =>
    !conflictingReportSlug(products.map(p => p.slug)), "Duplicate or conflicting product path"),
  hottestSignals: z.array(z.object({
    repo: RepoName, slug: text, productName: text, title: text, category: text,
    demandScore: score, risingScore: score, volume: count, reportPath: text,
  }).refine(s => s.slug === s.repo.replace("/", "-") && s.reportPath === `reports/latest/${s.slug}.md`,
    "Invalid signal slug or report path")),
  sharedThemes: text.array(), uniqueThemes: z.record(text.array()),
});

const feedbackTopics = new Set(["other", ...topics.map(([id]) => id)]);

export const feedbackSnapshot = z.object({
  from: isoDate, to: isoDate, sampled: count,
  products: z.array(z.object({ repo: RepoName, name: text })).nonempty("Empty feedback sample"),
  issues: z.array(z.object({
    repo: RepoName, number: count, title: z.string(), date: isoDate,
    open: z.boolean(), comments: count, author: count.nullable(),
    topic: text.refine(id => feedbackTopics.has(id), "Unknown feedback topic"),
  })).nonempty("Empty feedback sample"),
}).superRefine((data, ctx) => {
  const start = Date.parse(data.from);
  const end = Date.parse(data.to);
  const repos = new Set(data.products.map(p => p.repo));
  if (start > end) ctx.addIssue({ code: "custom", message: "Invalid feedback window" });
  if (repos.size !== data.products.length || repos.size > data.sampled) {
    ctx.addIssue({ code: "custom", path: ["products"], message: "Duplicate or excess feedback products" });
  }
  const seen = new Set<string>();
  data.issues.forEach((issue, index) => {
    const key = `${issue.repo}#${issue.number}`;
    const date = Date.parse(issue.date);
    if (!repos.has(issue.repo) || seen.has(key) || date < start || date > end) {
      ctx.addIssue({ code: "custom", path: ["issues", index], message: "Unlisted, duplicate or out-of-window issue" });
    }
    seen.add(key);
  });
});
