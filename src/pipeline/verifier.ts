import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { crossProductSummary, feedbackSnapshot } from "../schemas/artifacts.js";
import { readJSON } from "../utils/files.js";
import { isoDate } from "../utils/dates.js";
import { scriptJSON } from "../site/html.js";
import { getWeekString } from "../utils/markdown.js";

export interface VerifyOptions {
  rootDir?: string;
  outputDir?: string;
  siteDir?: string;
  maxAgeHours?: number;
  requireArchive?: boolean;
  expectedWeek?: string;
  checkReadme?: boolean;
  now?: Date;
}

export interface VerifyResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  stats: {
    productsCount: number;
    latestReportsCount: number;
    archiveWeek: string;
    archiveFilesCount: number;
    summaryGeneratedAt: string | null;
  };
}

function isNonEmptyFile(filePath: string): boolean {
  if (!existsSync(filePath)) return false;
  try {
    const stat = statSync(filePath);
    if (!stat.isFile() || stat.size === 0) return false;
    return readFileSync(filePath, "utf-8").trim().length > 0;
  } catch {
    return false;
  }
}

function readFeedback(path: string, errors: string[]) {
  try {
    return readJSON(path, feedbackSnapshot);
  } catch (error) {
    errors.push(String(error));
    return null;
  }
}

function extractGeneratedDate(markdown: string): string | null {
  const match = markdown.match(/^\*\*(?:Generated|生成日期):\*\*\s*(\d{4}-\d{2}-\d{2})\b/m);
  return match ? match[1] : null;
}

function extractSnapshotBlock(readmeContent: string): string | null {
  const startMarker = "<!-- READYOURUSERS:START -->";
  const endMarker = "<!-- READYOURUSERS:END -->";
  const startIdx = readmeContent.indexOf(startMarker);
  const endIdx = readmeContent.indexOf(endMarker);
  if (startIdx === -1 || endIdx <= startIdx || startIdx !== readmeContent.lastIndexOf(startMarker) ||
      endIdx !== readmeContent.lastIndexOf(endMarker)) {
    return null;
  }
  const inner = readmeContent.slice(startIdx + startMarker.length, endIdx).trim();
  return inner.length > 0 ? inner : null;
}

function isTimestampFresh(iso: string, maxAgeHours: number, now: Date): boolean {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return false;
  const ageMs = now.getTime() - ts;
  return ageMs <= maxAgeHours * 3600_000 && ageMs >= -3600_000;
}

function isGeneratedDateFresh(dateStr: string, maxAgeHours: number, now: Date): boolean {
  const dayEndMs = Date.parse(`${dateStr}T23:59:59.999Z`);
  const dayStartMs = Date.parse(`${dateStr}T00:00:00.000Z`);
  if (!Number.isFinite(dayEndMs) || !Number.isFinite(dayStartMs)) return false;
  // Date must not be older than maxAgeHours from end of that UTC day,
  // and must not be more than 1 day ahead of now.
  const ageFromEndOfDay = now.getTime() - dayEndMs;
  const aheadOfNow = dayStartMs - now.getTime();
  return ageFromEndOfDay <= maxAgeHours * 3600_000 && aheadOfNow <= 24 * 3600_000;
}

export function verifyReports(options: VerifyOptions = {}): VerifyResult {
  const rootDir = options.rootDir ?? process.cwd();
  const outputDir = resolve(rootDir, options.outputDir ?? "reports");
  const now = options.now ?? new Date();
  if (!Number.isFinite(now.getTime())) {
    return {
      ok: false, errors: ["Invalid verification date"], warnings: [],
      stats: { productsCount: 0, latestReportsCount: 0, archiveWeek: "", archiveFilesCount: 0, summaryGeneratedAt: null },
    };
  }
  const expectedWeek = options.expectedWeek ?? getWeekString(now);
  const checkReadme = options.checkReadme ?? true;

  const errors: string[] = [];
  const warnings: string[] = [];

  const latestDir = resolve(outputDir, "latest");
  const summaryPath = resolve(latestDir, "cross-product.json");

  let productsCount = 0;
  let latestReportsCount = 0;
  let archiveFilesCount = 0;
  let summaryGeneratedAt: string | null = null;

  // 1. Validate cross-product.json exists and has non-empty products
  const { maxAgeHours } = options;
  const hasValidMaxAge = maxAgeHours !== undefined && Number.isSafeInteger(maxAgeHours) && maxAgeHours > 0;
  if (maxAgeHours !== undefined && !hasValidMaxAge) {
    errors.push("maxAgeHours must be a positive integer");
  }
  let summary;
  try {
    summary = readJSON(summaryPath, crossProductSummary);
    if (!summary) errors.push(`Missing cross-product summary at ${summaryPath}`);
  } catch (error) {
    errors.push(String(error));
  }

  if (summary) {
    summaryGeneratedAt = summary.generatedAt;

    if (summary.products.length === 0) {
      errors.push(`Cross-product summary at ${summaryPath} contains zero products`);
    } else {
      productsCount = summary.products.length;

      if (hasValidMaxAge && !isTimestampFresh(summaryGeneratedAt, maxAgeHours, now)) {
        errors.push(
          `Cross-product summary is stale (generatedAt=${summaryGeneratedAt}, maxAgeHours=${maxAgeHours}, now=${now.toISOString()})`
        );
      }

      let validProductsCount = 0;
      for (const product of summary.products) {
        if (hasValidMaxAge && !isTimestampFresh(product.generatedAt, maxAgeHours, now)) {
          errors.push(`Product ${product.slug} has stale aggregation data`);
        }
        for (const [suffix, language] of [["", "English"], [".zh", "Chinese"]]) {
          const path = resolve(latestDir, `${product.slug}${suffix}.md`);
          if (!isNonEmptyFile(path)) {
            errors.push(`Missing or empty ${language} report: ${path}`);
            continue;
          }
          if (!suffix) latestReportsCount++;
          const date = extractGeneratedDate(readFileSync(path, "utf8"));
          if (!date || !isoDate.safeParse(date).success) {
            errors.push(`Missing or invalid generated date in ${path}`);
          } else if (hasValidMaxAge && !isGeneratedDateFresh(date, maxAgeHours, now)) {
            errors.push(`Stale ${language} report: ${path}`);
          }
        }

        if (!product.totalClusters || !product.topNeed) {
          warnings.push(`Product ${product.slug} in cross-product.json has zero clusters or missing topNeed`);
        } else {
          validProductsCount++;
        }
      }

      if (validProductsCount === 0) {
        errors.push(`Cross-product summary at ${summaryPath} has zero products with valid clusters`);
      }
    }
  }

  // 2. Validate each product's archive pair before accepting the week.
  if (!/^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(expectedWeek)) {
    errors.push(`Invalid archive week: ${expectedWeek}`);
  } else {
    const dir = resolve(outputDir, "archive", expectedWeek);
    if (!existsSync(dir)) {
      if (options.requireArchive) errors.push(`Missing archive directory for week ${expectedWeek}: ${dir}`);
    } else {
      try {
        const files = new Set(readdirSync(dir).filter(f => f.endsWith(".md") && isNonEmptyFile(resolve(dir, f))));
        archiveFilesCount = files.size;
        if (options.requireArchive) {
          for (const { slug } of summary?.products ?? []) {
            for (const file of [slug + ".md", slug + ".zh.md"]) {
              if (!files.has(file)) errors.push(`Missing or empty archive report: ${resolve(dir, file)}`);
            }
          }
        }
      } catch (error) {
        errors.push(`Cannot read archive directory ${dir}: ${error}`);
      }
    }
  }

  // 3. Validate README snapshots
  if (checkReadme) {
    for (const filename of ["README.md", "README.zh.md"]) {
      const readmePath = resolve(rootDir, filename);
      if (!isNonEmptyFile(readmePath)) {
        errors.push(`Missing or empty ${filename} at ${readmePath}`);
      } else {
        const content = readFileSync(readmePath, "utf-8");
        if (!extractSnapshotBlock(content)) {
          errors.push(`${filename} is missing a non-empty READYOURUSERS snapshot block`);
        }
      }
    }
  }

  // 4. Validate built static site if siteDir provided
  if (options.siteDir !== undefined) {
    const resolvedSiteDir = resolve(rootDir, options.siteDir);
    const requiredSiteFiles = ["index.html", ".nojekyll", "assets/style.css"];
    for (const lang of ["en", "zh"]) {
      for (const page of ["", "compare/", "latest/", "archive/", "tools/"]) {
        requiredSiteFiles.push(`${lang}/${page}index.html`);
      }
      for (const { slug } of summary?.products ?? []) {
        requiredSiteFiles.push(
          `${lang}/latest/${slug}.html`, `${lang}/products/${slug}.html`,
          `${lang}/print/${slug}.html`, `${lang}/print/product-${slug}.html`,
          `reports/latest/${slug}${lang === "zh" ? ".zh" : ""}.md`
        );
      }
    }
    // Local previews without a feedback sample use the observatory homepage.
    const feedbackPath = resolve(latestDir, "feedback.json");
    if (existsSync(feedbackPath)) {
      requiredSiteFiles.push("assets/feedback.json", "assets/feedback-data.js", "assets/feedback.js");
      const sample = readFeedback(feedbackPath, errors);
      if (sample) {
        const asset = resolve(resolvedSiteDir, "assets/feedback.json");
        const builtSample = readFeedback(asset, errors);
        if (builtSample && JSON.stringify(builtSample) !== JSON.stringify(sample)) {
          errors.push(`Feedback sample mismatch: ${asset}`);
        }

        const script = resolve(resolvedSiteDir, "assets/feedback-data.js");
        try {
          if (isNonEmptyFile(script) && readFileSync(script, "utf8") !== "window.feedbackData=" + scriptJSON(sample) + ";") {
            errors.push(`Feedback script mismatch: ${script}`);
          }
        } catch (error) {
          errors.push(String(error));
        }
      }
    }
    for (const rel of requiredSiteFiles) {
      const fullPath = resolve(resolvedSiteDir, rel);
      if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
        errors.push(`Missing built site artifact: ${fullPath}`);
      } else if (rel !== ".nojekyll" && !isNonEmptyFile(fullPath)) {
        errors.push(`Empty built site artifact: ${fullPath}`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      productsCount,
      latestReportsCount,
      archiveWeek: expectedWeek,
      archiveFilesCount,
      summaryGeneratedAt,
    },
  };
}
