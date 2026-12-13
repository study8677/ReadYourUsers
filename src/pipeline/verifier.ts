import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { CrossProductSummary } from "../models/site.js";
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

function extractGeneratedDate(markdown: string): string | null {
  const match = markdown.match(/^\*\*(?:Generated|生成日期):\*\*\s*(\d{4}-\d{2}-\d{2})\b/m);
  return match ? match[1] : null;
}

function extractSnapshotBlock(readmeContent: string): string | null {
  const startMarker = "<!-- READYOURUSERS:START -->";
  const endMarker = "<!-- READYOURUSERS:END -->";
  const startIdx = readmeContent.indexOf(startMarker);
  const endIdx = readmeContent.indexOf(endMarker);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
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
  let summary: CrossProductSummary | null = null;
  if (!existsSync(summaryPath)) {
    errors.push(`Missing cross-product summary at ${summaryPath}`);
  } else {
    try {
      const raw = readFileSync(summaryPath, "utf-8");
      if (!raw.trim()) {
        errors.push(`Empty cross-product summary at ${summaryPath}`);
      } else {
        summary = JSON.parse(raw) as CrossProductSummary;
      }
    } catch (error) {
      errors.push(
        `Invalid JSON in ${summaryPath}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  if (summary) {
    summaryGeneratedAt = typeof summary.generatedAt === "string" ? summary.generatedAt : null;

    if (!Array.isArray(summary.products) || summary.products.length === 0) {
      errors.push(`Cross-product summary at ${summaryPath} contains zero products`);
    } else {
      productsCount = summary.products.length;

      if (options.maxAgeHours !== undefined) {
        if (!summaryGeneratedAt || !isTimestampFresh(summaryGeneratedAt, options.maxAgeHours, now)) {
          errors.push(
            `Cross-product summary is stale (generatedAt=${summaryGeneratedAt ?? "missing"}, maxAgeHours=${options.maxAgeHours}, now=${now.toISOString()})`
          );
        }
      }

      let freshLatestReports = 0;
      let validProductsCount = 0;
      for (const product of summary.products) {
        if (options.maxAgeHours !== undefined &&
          !isTimestampFresh(product.generatedAt, options.maxAgeHours, now)) {
          errors.push(`Product ${product.slug} has stale aggregation data`);
        }
        const enPath = resolve(latestDir, `${product.slug}.md`);
        const zhPath = resolve(latestDir, `${product.slug}.zh.md`);

        if (!isNonEmptyFile(enPath)) {
          errors.push(`Missing or empty English report: ${enPath}`);
        } else {
          latestReportsCount += 1;
          if (options.maxAgeHours !== undefined) {
            const content = readFileSync(enPath, "utf-8");
            const genDate = extractGeneratedDate(content);
            if (!genDate) {
              errors.push(`Missing '**Generated:** YYYY-MM-DD' header in ${enPath}`);
            } else if (isGeneratedDateFresh(genDate, options.maxAgeHours, now)) {
              freshLatestReports += 1;
            } else {
              errors.push(`Stale English report: ${enPath}`);
            }
          }
        }

        if (!isNonEmptyFile(zhPath)) {
          errors.push(`Missing or empty Chinese report: ${zhPath}`);
        } else if (options.maxAgeHours !== undefined) {
          const date = extractGeneratedDate(readFileSync(zhPath, "utf-8"));
          if (!date || !isGeneratedDateFresh(date, options.maxAgeHours, now)) {
            errors.push(`Stale or undated Chinese report: ${zhPath}`);
          }
        }

        if (!product.totalClusters || product.totalClusters <= 0 || !product.topNeed) {
          warnings.push(`Product ${product.slug} in cross-product.json has zero clusters or missing topNeed`);
        } else {
          validProductsCount += 1;
        }
      }

      if (validProductsCount === 0) {
        errors.push(`Cross-product summary at ${summaryPath} has zero products with valid clusters`);
      }

      if (options.maxAgeHours !== undefined && freshLatestReports === 0) {
        errors.push(
          `No fresh latest reports found within ${options.maxAgeHours}h of ${now.toISOString().slice(0, 10)}`
        );
      }
    }
  }

  // 2. Validate archive directory if required
  const archiveWeekDir = resolve(outputDir, "archive", expectedWeek);
  if (existsSync(archiveWeekDir)) {
    const mdFiles = readdirSync(archiveWeekDir).filter(
      (f) => f.endsWith(".md") && isNonEmptyFile(resolve(archiveWeekDir, f))
    );
    archiveFilesCount = mdFiles.length;
  }

  if (options.requireArchive) {
    if (!existsSync(archiveWeekDir)) {
      errors.push(`Missing archive directory for week ${expectedWeek}: ${archiveWeekDir}`);
    } else if (archiveFilesCount === 0) {
      errors.push(`Archive directory ${archiveWeekDir} contains zero non-empty report files`);
    } else {
      const hasEn = readdirSync(archiveWeekDir).some(
        (f) => f.endsWith(".md") && !f.endsWith(".zh.md") && isNonEmptyFile(resolve(archiveWeekDir, f))
      );
      const hasZh = readdirSync(archiveWeekDir).some(
        (f) => f.endsWith(".zh.md") && isNonEmptyFile(resolve(archiveWeekDir, f))
      );
      if (!hasEn || !hasZh) {
        errors.push(`Archive directory ${archiveWeekDir} is missing English or Chinese report files`);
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
  if (options.siteDir) {
    const resolvedSiteDir = resolve(rootDir, options.siteDir);
    const requiredSiteFiles = [
      "index.html",
      ".nojekyll",
      "assets/style.css",
      "en/index.html",
      "zh/index.html",
      "en/compare/index.html",
      "zh/compare/index.html",
      "en/latest/index.html",
      "zh/latest/index.html",
    ];
    for (const rel of requiredSiteFiles) {
      const fullPath = resolve(resolvedSiteDir, rel);
      if (!existsSync(fullPath)) {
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
