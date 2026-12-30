import { readFileSync } from "node:fs";
import type { UiLang } from "../i18n.js";
import { ui } from "../i18n.js";
import {
  escapeHtml,
  formatDate,
  markdownToHtml,
  pageTemplate,
  prefix,
  routeFor,
  type ReportLang,
  type SiteReportEntry,
} from "../html.js";

const COPY_BY_UI_LANG: Record<UiLang, ReportLang> = {
  en: "en",
  zh: "zh",
};

export function buildLatestIndex(
  uiLang: UiLang,
  entries: SiteReportEntry[],
  allEntries: SiteReportEntry[] = entries
): string {
  const t = ui[uiLang];
  const langsBySlug = new Map<string, Set<ReportLang>>();
  for (const e of allEntries) {
    if (!langsBySlug.has(e.slug)) langsBySlug.set(e.slug, new Set());
    langsBySlug.get(e.slug)!.add(e.reportLang);
  }
  const cards = entries
    .filter((entry) => entry.reportLang === COPY_BY_UI_LANG[uiLang])
    .sort((a, b) => (b.aggregation?.generated_at ?? "").localeCompare(a.aggregation?.generated_at ?? ""))
    .map((entry) => {
      const available = langsBySlug.get(entry.slug) ?? new Set<ReportLang>([entry.reportLang]);
      const links = [
        available.has("en") ? `<a href="../../${routeFor("en", `latest/${entry.slug}.html`)}">${t.reportEn}</a>` : "",
        available.has("zh") ? `<a href="../../${routeFor("zh", `latest/${entry.slug}.html`)}">${t.reportZh}</a>` : "",
        `<a href="../../reports/latest/${entry.slug}${uiLang === "zh" ? ".zh" : ""}.md">${t.markdown}</a>`,
      ].filter(Boolean).join("\n        ");
      return `<article class="repo-card">
      <div class="repo-card-head">
        <h2><a href="./${entry.slug}.html">${escapeHtml(entry.displayName)}</a></h2>
        <span>${formatDate(entry.aggregation?.generated_at)}</span>
      </div>
      <p>${entry.aggregation?.total_issues_analyzed ?? 0} ${t.repoCardIssues} · ${entry.aggregation?.clusters.length ?? 0} ${t.repoCardClusters}</p>
      <div class="report-links">
        ${links}
      </div>
    </article>`;
    })
    .join("\n");

  return pageTemplate({
    uiLang,
    title: `${t.navLatest} — ${t.siteName}`,
    description: t.latestIntroTitle,
    body: `<section class="page-intro"><p class="eyebrow">${t.latestIntroEyebrow}</p><h1>${t.latestIntroTitle}</h1><p>${t.latestIntroCopy}</p></section><section class="repo-grid">${cards}</section>`,
    depth: 2,
    routePath: routeFor(uiLang, "latest/index.html"),
    alternateRoutePath: routeFor(uiLang === "en" ? "zh" : "en", "latest/index.html"),
  });
}

export function buildArchiveIndex(uiLang: UiLang, archiveWeeks: Map<string, SiteReportEntry[]>): string {
  const t = ui[uiLang];
  const weeks = Array.from(archiveWeeks.keys()).sort().reverse();
  const sections = weeks
    .map((week) => {
      const weekAll = archiveWeeks.get(week) ?? [];
      const langsBySlug = new Map<string, Set<ReportLang>>();
      for (const e of weekAll) {
        if (!langsBySlug.has(e.slug)) langsBySlug.set(e.slug, new Set());
        langsBySlug.get(e.slug)!.add(e.reportLang);
      }
      const entries = weekAll.filter((entry) => entry.reportLang === COPY_BY_UI_LANG[uiLang]);
      return `<section class="panel archive-panel" id="${week}">
      <div class="panel-header"><h2>${week}</h2><span>${entries.length} ${t.reportsCount}</span></div>
      <ul class="archive-list">
        ${entries
          .map((entry) => {
            const available = langsBySlug.get(entry.slug) ?? new Set<ReportLang>([entry.reportLang]);
            const links = [
              available.has("en") ? `<a href="../../${routeFor("en", `archive/${week}/${entry.slug}.html`)}">${t.reportEn}</a>` : "",
              available.has("zh") ? `<a href="../../${routeFor("zh", `archive/${week}/${entry.slug}.html`)}">${t.reportZh}</a>` : "",
              `<a href="../../reports/archive/${week}/${entry.slug}${uiLang === "zh" ? ".zh" : ""}.md">${t.markdown}</a>`,
            ].filter(Boolean).join(" · ");
            return `<li><a href="./${week}/${entry.slug}.html">${escapeHtml(entry.displayName)}</a><span>${links}</span></li>`;
          })
          .join("")}
      </ul>
    </section>`;
    })
    .join("\n");

  return pageTemplate({
    uiLang,
    title: `${t.navArchive} — ${t.siteName}`,
    description: t.archiveIntroTitle,
    body: `<section class="page-intro"><p class="eyebrow">${t.archiveIntroEyebrow}</p><h1>${t.archiveIntroTitle}</h1><p>${t.archiveIntroCopy}</p></section>${sections}`,
    depth: 2,
    routePath: routeFor(uiLang, "archive/index.html"),
    alternateRoutePath: routeFor(uiLang === "en" ? "zh" : "en", "archive/index.html"),
  });
}

export function buildReportPage(uiLang: UiLang, entry: SiteReportEntry, hasAlternate = true): string {
  const t = ui[uiLang];
  const markdown = readFileSync(entry.sourcePath, "utf-8");
  const html = markdownToHtml(markdown);
  const reportLabel = entry.week ? `${entry.displayName} · ${entry.week}` : `${entry.displayName} · ${t.navLatest}`;
  const depth = entry.week ? 3 : 2;
  const base = prefix(depth);
  const rawHref = `${base}/${entry.rawRoutePath}`;
  const alternateRoutePath = hasAlternate
    ? (entry.week
      ? routeFor(uiLang === "en" ? "zh" : "en", `archive/${entry.week}/${entry.slug}.html`)
      : routeFor(uiLang === "en" ? "zh" : "en", `latest/${entry.slug}.html`))
    : undefined;
  const alternateLink = alternateRoutePath
    ? `<a href="${base}/${alternateRoutePath}">${uiLang === "en" ? t.switchToChinese : t.switchToEnglish}</a>`
    : "";
  const currentRoutePath = entry.week
    ? routeFor(uiLang, `archive/${entry.week}/${entry.slug}.html`)
    : routeFor(uiLang, `latest/${entry.slug}.html`);
  const printHref = entry.week ? "" : `${base}/${routeFor(uiLang, `print/${entry.slug}.html`)}`;
  const pdfLink = printHref ? `<a href="${printHref}" target="_blank">${t.downloadPdf}</a>` : "";
  const date = formatDate(entry.aggregation?.generated_at);
  const note = date ? (uiLang === "zh" ? "底层分析日期 " : "Underlying analysis date ") + date :
    (uiLang === "zh" ? "历史归档 · 报告生成日期不代表重新采集了数据" : "Archive · The report date may differ from the collection date");
  const body = `<section class="page-intro narrow"><p>${note}</p><p class="eyebrow">${entry.week ? t.reportPageArchive : t.reportPageLatest}</p><h1>${escapeHtml(reportLabel)}</h1><div class="report-links">${pdfLink}<a href="${rawHref}">${t.rawMarkdown}</a>${alternateLink}</div></section><article class="markdown-body">${html}</article>`;

  return pageTemplate({
    uiLang,
    title: `${reportLabel} — ${t.siteName}`,
    description: `${entry.displayName} report`,
    body,
    depth,
    routePath: currentRoutePath,
    alternateRoutePath,
  });
}
