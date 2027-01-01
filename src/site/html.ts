import type { NeedCluster } from "../models/cluster.js";
import { isoDate } from "../utils/dates.js";
import { PROJECT_GITHUB_URL } from "../config/constants.js";
import { ui, type UiLang } from "./i18n.js";

export type ReportLang = "en" | "zh";

export interface SiteReportEntry {
  repo: string;
  slug: string;
  displayName: string;
  week?: string;
  reportLang: ReportLang;
  sourcePath: string;
  outputHtmlPath: string;
  outputRawPath: string;
  routePath: string;
  rawRoutePath: string;
  aggregation?: import("../models/cluster.js").RepoAggregation;
}

export interface SitePaths {
  rootDir: string;
  reportsDir: string;
  dataDir: string;
  siteDir: string;
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatDate(value: string | undefined): string {
  return value && isoDate.safeParse(value).success ? new Date(value).toISOString().slice(0, 10) : "";
}

export function prefix(depth: number): string {
  return depth === 0 ? "." : Array.from({ length: depth }, () => "..").join("/");
}

export function routeFor(uiLang: UiLang, path: string): string {
  return `${uiLang}/${path}`;
}

export function scriptJSON(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) throw new TypeError("Cannot serialize script data as JSON");
  return json.replace(/[<>&\u2028\u2029]/g,
    c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

function link(href: string, label: string): string {
  const text = escapeHtml(label);
  if (!href || /[\x00-\x20\x7f\\<>"]/.test(href) || href.startsWith("//")) return text;
  try {
    const url = new URL(href, "https://local.invalid/");
    if (url.protocol !== "https:" && url.protocol !== "http:") return text;
  } catch {
    return text;
  }
  return `<a href="${escapeHtml(href)}">${text}</a>`;
}

export function applyInlineMarkdown(text: string): string {
  // Parse raw text only, including inside emphasis, never generated attributes.
  const tokens = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let html = "";
  let start = 0;
  for (const match of text.matchAll(tokens)) {
    const [token, code, label, href, bold, italic] = match;
    html += escapeHtml(text.slice(start, match.index));
    if (code) html += `<code>${escapeHtml(code)}</code>`;
    else if (href) html += link(href, label);
    else if (bold) html += `<strong>${applyInlineMarkdown(bold)}</strong>`;
    else html += `<em>${applyInlineMarkdown(italic)}</em>`;
    start = match.index + token.length;
  }
  return html + escapeHtml(text.slice(start));
}

function splitTableRow(row: string): string[] {
  const cells: string[] = [];
  let current = "";
  const inner = row.slice(1, -1);
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i] === "\\" && (inner[i + 1] === "|" || inner[i + 1] === "\\")) {
      current += inner[i + 1];
      i += 1;
    } else if (inner[i] === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += inner[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (line.startsWith("```")) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith("```")) {
        code.push(lines[i]);
        i += 1;
      }
      i += 1;
      out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    if (/^\|.*\|$/.test(line) && i + 1 < lines.length && /^\|(?:\s*:?-+:?\s*\|)+$/.test(lines[i + 1])) {
      const tableLines: string[] = [line, lines[i + 1]];
      i += 2;
      while (i < lines.length && /^\|.*\|$/.test(lines[i])) {
        tableLines.push(lines[i]);
        i += 1;
      }

      const rows = tableLines.map((row) => splitTableRow(row).map((cell) => applyInlineMarkdown(cell)));
      const [header, , ...body] = rows;
      out.push(
        "<table><thead><tr>" +
          header.map((cell) => `<th>${cell}</th>`).join("") +
          "</tr></thead><tbody>" +
          body.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("") +
          "</tbody></table>"
      );
      continue;
    }

    if (/^#{1,3}\s/.test(line)) {
      const level = line.match(/^#+/)?.[0].length ?? 1;
      const text = line.replace(/^#{1,3}\s*/, "");
      out.push(`<h${level}>${applyInlineMarkdown(text)}</h${level}>`);
      i += 1;
      continue;
    }

    if (line.trim() === "---") {
      out.push("<hr />");
      i += 1;
      continue;
    }

    if (line.startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith("- ")) {
        items.push(`<li>${applyInlineMarkdown(lines[i].slice(2))}</li>`);
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    const paragraph: string[] = [line.trim()];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].startsWith("```") &&
      !/^#{1,3}\s/.test(lines[i]) &&
      lines[i].trim() !== "---" &&
      !lines[i].startsWith("- ") &&
      !/^\|.*\|$/.test(lines[i])
    ) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    out.push(`<p>${applyInlineMarkdown(paragraph.join(" "))}</p>`);
  }

  return out.join("\n");
}

export function pageTemplate(params: {
  uiLang: UiLang;
  title: string;
  description: string;
  body: string;
  depth: number;
  routePath: string;
  alternateRoutePath: string;
}): string {
  const { uiLang, title, description, body, depth, routePath, alternateRoutePath } = params;
  const t = ui[uiLang];
  const base = prefix(depth);
  const styleHref = `${base}/assets/style.css`;
  const homeHref = `${base}/${routeFor(uiLang, "index.html")}`;
  const latestHref = `${base}/${routeFor(uiLang, "latest/index.html")}`;
  const archiveHref = `${base}/${routeFor(uiLang, "archive/index.html")}`;
  const compareHref = `${base}/${routeFor(uiLang, "compare/index.html")}`;
  const toolsHref = `${base}/${routeFor(uiLang, "tools/index.html")}`;
  const altHref = `${base}/${escapeHtml(alternateRoutePath)}`;

  return `<!doctype html>
<html lang="${t.htmlLang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23073f41'/%3E%3Cpath d='M9 25V13M23 25V10' stroke='white' stroke-width='4'/%3E%3Cpath d='M16 25V7' stroke='%2378f2cb' stroke-width='4'/%3E%3C/svg%3E" />
    <link rel="stylesheet" href="${styleHref}" />
    <link rel="alternate" hreflang="en" href="${uiLang === "en" ? `${base}/${escapeHtml(routePath)}` : altHref}" />
    <link rel="alternate" hreflang="zh" href="${uiLang === "zh" ? `${base}/${escapeHtml(routePath)}` : altHref}" />
    <link rel="alternate" hreflang="x-default" href="${base}/index.html" />
  </head>
  <body>
    <div class="shell">
      <header class="site-header">
        <a class="brand" href="${homeHref}">${t.siteName}</a>
        <div class="header-actions">
          <nav class="nav">
            <a href="${homeHref}"${depth===1?' aria-current="page"':''}>${t.navHome}</a>
            <a href="${compareHref}"${routePath.includes("/compare/")?' aria-current="page"':''}>${t.navCompare}</a>
            <a href="${latestHref}">${t.navLatest}</a>
            <a href="${toolsHref}">${t.navTools}</a>
            <a href="${archiveHref}">${t.navArchive}</a>
            <a href="${PROJECT_GITHUB_URL}">${t.navGitHub} ↗</a>
          </nav>
          <a class="lang-switch" href="${altHref}">${uiLang === "en" ? t.switchToChinese : t.switchToEnglish}</a>
        </div>
      </header>
      <main>
        ${body}
      </main>
      <footer class="site-footer">
        <p>${t.footer}</p>
      </footer>
    </div>
  </body>
</html>`;
}

export function shortTitle(text: string, max = 52): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function formatRisingScore(value: number): string {
  return value === Infinity ? "NEW" : `${value.toFixed(1)}x`;
}

export function titleCase(text: string): string {
  return text.replace(/\b\w/g, (match) => match.toUpperCase());
}

export function listOrFallback(items: string[], fallback: string): string {
  return items.length > 0 ? items.map((item) => titleCase(item)).join(", ") : fallback;
}

export function buildClusterCard(cluster: NeedCluster, uiLang: UiLang): string {
  const t = ui[uiLang];
  const issues = cluster.issue_urls
    .slice(0, 3)
    .map((url) => {
      const id = url.split("/").pop() ?? "issue";
      return link(url, `#${id}`);
    })
    .join(" · ");

  return `<article class="cluster-card">
    <div class="cluster-meta"><span class="pill">${escapeHtml(cluster.category)}</span><span>${cluster.volume} ${t.clusterIssues}</span><span>${cluster.demand_score.toFixed(1)} ${t.clusterDemand}</span></div>
    <h3>${escapeHtml(cluster.title)}</h3>
    <p>${escapeHtml(cluster.summary)}</p>
    <div class="cluster-links">${issues}</div>
  </article>`;
}

export function buildSignalCard(
  signal: {
    slug: string;
    productName: string;
    title: string;
    category: string;
    demandScore: number;
    volume: number;
  },
  uiLang: UiLang,
  href: string
): string {
  const t = ui[uiLang];

  return `<article class="cluster-card">
    <div class="cluster-meta"><span class="pill">${escapeHtml(signal.productName)}</span><span>${signal.volume} ${t.clusterIssues}</span><span>${signal.demandScore.toFixed(1)} ${t.clusterDemand}</span></div>
    <h3>${link(href, signal.title)}</h3>
    <p>${escapeHtml(signal.category)}</p>
  </article>`;
}

export function topFiveRow(cluster: NeedCluster, index: number, uiLang: UiLang): string {
  const t = ui[uiLang];
  return `<li class="top-five-item">
    <div class="top-five-rank">${index + 1}</div>
    <div class="top-five-body">
      <div class="top-five-main">
        <h3>${escapeHtml(cluster.title)}</h3>
        <span class="pill">${escapeHtml(cluster.category)}</span>
      </div>
      <p>${escapeHtml(cluster.summary)}</p>
      <div class="top-five-meta">
        <span>${cluster.volume} ${t.topFiveIssues}</span>
        <span>${cluster.demand_score.toFixed(1)} ${t.topFiveScore}</span>
      </div>
    </div>
  </li>`;
}
