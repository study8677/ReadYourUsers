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

function readNonEmptyFile(filePath: string): string | null {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile() || stat.size === 0) return null;
    const content = readFileSync(filePath, "utf8");
    return content.trim() ? content : null;
  } catch {
    return null;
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

function extractGeneratedDate(markdown: string, lang: "en" | "zh"): string | null {
  const match = markdown.match(/^\*\*(Generated|生成日期):\*\*[ \t]*(\d{4}-\d{2}-\d{2})[ \t]*$/m);
  if (match?.[1] !== (lang === "en" ? "Generated" : "生成日期")) return null;
  return isoDate.safeParse(match[2]).success ? match[2] : null;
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
  const reportCopies = new Map<string, string>();
  const languages = [["en", "", "English"], ["zh", ".zh", "Chinese"]] as const;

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
        for (const [lang, suffix, language] of languages) {
          const file = `${product.slug}${suffix}.md`;
          const path = resolve(latestDir, file);
          const content = readNonEmptyFile(path);
          if (!content) {
            errors.push(`Missing or empty ${language} report: ${path}`);
            continue;
          }
          if (!suffix) latestReportsCount++;
          reportCopies.set(`reports/latest/${file}`, content);
          const date = extractGeneratedDate(content, lang);
          if (!date) {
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
  const validWeek = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(expectedWeek);
  if (!validWeek) {
    errors.push(`Invalid archive week: ${expectedWeek}`);
  } else {
    const dir = resolve(outputDir, "archive", expectedWeek);
    if (!existsSync(dir)) {
      if (options.requireArchive) errors.push(`Missing archive directory for week ${expectedWeek}: ${dir}`);
    } else {
      try {
        const files = new Map<string, string>();
        for (const file of readdirSync(dir)) {
          if (!file.endsWith(".md")) continue;
          const content = readNonEmptyFile(resolve(dir, file));
          if (content) files.set(file, content);
        }
        archiveFilesCount = files.size;
        if (options.requireArchive) {
          for (const { slug } of summary?.products ?? []) {
            for (const [lang, suffix] of languages) {
              const file = `${slug}${suffix}.md`;
              const content = files.get(file);
              if (!content) {
                errors.push(`Missing or empty archive report: ${resolve(dir, file)}`);
                continue;
              }
              const week = content.match(/^\*\*(?:Week|周):\*\*[ \t]*(\d{4}-W\d{2})[ \t]*$/m)?.[1];
              const date = extractGeneratedDate(content, lang);
              if (week !== expectedWeek || !date || getWeekString(new Date(date)) !== expectedWeek) {
                errors.push(`Invalid archive week or generated date in ${resolve(dir, file)}`);
              }
              reportCopies.set(`reports/archive/${expectedWeek}/${file}`, content);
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
      const content = readNonEmptyFile(readmePath);
      if (!content) {
        errors.push(`Missing or empty ${filename} at ${readmePath}`);
      } else if (!extractSnapshotBlock(content)) {
        errors.push(`${filename} is missing a non-empty READYOURUSERS snapshot block`);
      }
    }
  }

  // 4. Validate built static site if siteDir provided
  if (options.siteDir !== undefined) {
    const resolvedSiteDir = resolve(rootDir, options.siteDir);
    const requiredSiteFiles = ["index.html", ".nojekyll", "assets/style.css", ...reportCopies.keys()];
    for (const lang of ["en", "zh"]) {
      for (const page of ["", "compare/", "latest/", "archive/", "tools/"]) {
        requiredSiteFiles.push(`${lang}/${page}index.html`);
      }
      for (const { slug } of summary?.products ?? []) {
        requiredSiteFiles.push(
          `${lang}/latest/${slug}.html`, `${lang}/products/${slug}.html`,
          `${lang}/print/${slug}.html`, `${lang}/print/product-${slug}.html`
        );
        if (options.requireArchive && validWeek) {
          requiredSiteFiles.push(`${lang}/archive/${expectedWeek}/${slug}.html`);
        }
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
        const content = readNonEmptyFile(script);
        if (content && content !== "window.feedbackData=" + scriptJSON(sample) + ";") {
          errors.push(`Feedback script mismatch: ${script}`);
        }
      }
    }
    for (const rel of requiredSiteFiles) {
      const fullPath = resolve(resolvedSiteDir, rel);
      if (!statSync(fullPath, { throwIfNoEntry: false })?.isFile()) {
        errors.push(`Missing built site artifact: ${fullPath}`);
        continue;
      }
      if (rel === ".nojekyll") continue;
      const content = readNonEmptyFile(fullPath);
      if (!content) {
        errors.push(`Empty built site artifact: ${fullPath}`);
      } else if (reportCopies.has(rel) && reportCopies.get(rel) !== content) {
        errors.push(`Built report mismatch: ${fullPath}`);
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
