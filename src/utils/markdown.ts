import type { NeedCluster } from "../models/cluster.js";

export type Lang = "en" | "zh";

const i18n = {
  en: {
    rank: "Rank",
    need: "Need",
    issues: "Issues",
    score: "Score",
    category: "Category",
    examples: "Examples",
    risingScore: "Rising Score",
    windowVolume: "Window Volume",
    new: "NEW",
  },
  zh: {
    rank: "排名",
    need: "需求",
    issues: "Issue 数",
    score: "得分",
    category: "分类",
    examples: "示例",
    risingScore: "上升倍率",
    windowVolume: "窗口总量",
    new: "新增",
  },
} as const;

/**
 * Make a plain-text value safe for one Markdown table cell: literal backslashes
 * and pipes are escaped so they round-trip unambiguously, and line breaks join
 * with a single space.
 */
export function escapeTableCell(value: string): string {
  return value
    .replace(/[^\S\r\n]*(?:\r\n|\r|\n)+\s*/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|");
}

export function markdownTable(
  headers: string[],
  rows: string[][]
): string {
  const headerLine = `| ${headers.join(" | ")} |`;
  const separatorLine = `| ${headers.map(() => "---").join(" | ")} |`;
  const dataLines = rows.map((row) => `| ${row.join(" | ")} |`);
  return [headerLine, separatorLine, ...dataLines].join("\n");
}

export function clusterToTableRow(
  cluster: NeedCluster,
  rank: number
): string[] {
  const issueLinks = cluster.issue_urls
    .slice(0, 3)
    .map((url) => {
      const num = url.split("/").pop();
      return `[#${num}](${url})`;
    })
    .join(", ");

  return [
    String(rank),
    escapeTableCell(cluster.title),
    String(cluster.volume),
    cluster.demand_score.toFixed(1),
    escapeTableCell(cluster.category),
    issueLinks,
  ];
}

export function generateRankingTable(clusters: NeedCluster[], limit = 10, lang: Lang = "en"): string {
  const t = i18n[lang];
  const headers = [t.rank, t.need, t.issues, t.score, t.category, t.examples];
  const rows = clusters
    .slice(0, limit)
    .map((c, i) => clusterToTableRow(c, i + 1));
  return markdownTable(headers, rows);
}

export function generateRisingTable(clusters: NeedCluster[], limit = 5, lang: Lang = "en"): string {
  const t = i18n[lang];
  const headers = [t.need, t.risingScore, t.windowVolume, t.category];
  const rows = clusters.slice(0, limit).map((c) => [
    escapeTableCell(c.title),
    c.rising_score === Infinity ? t.new : `${c.rising_score.toFixed(1)}x`,
    String(c.volume),
    escapeTableCell(c.category),
  ]);
  return markdownTable(headers, rows);
}

export function getWeekString(date: Date = new Date()): string {
  // ISO weeks start on Monday and belong to the year of their Thursday.
  const thursday = new Date(date);
  thursday.setUTCHours(0, 0, 0, 0);
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const year = thursday.getUTCFullYear();
  const week = 1 + Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / 604800000);
  return `${year}-W${String(week).padStart(2, "0")}`;
}
