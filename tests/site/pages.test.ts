import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { buildCrossProductSummary } from "../../src/pipeline/cross-product.js";
import { ui } from "../../src/site/i18n.js";
import { buildComparePage, formatCompareProductNames } from "../../src/site/pages/compare.js";
import { buildProductPage } from "../../src/site/pages/product.js";
import { buildToolsPage } from "../../src/site/pages/tools.js";
import { buildHomePage } from "../../src/site/pages/home.js";
import { buildObservatoryHomePage } from "../../src/site/pages/observatory.js";
import { buildArchiveIndex, buildLatestIndex, buildReportPage } from "../../src/site/pages/reports.js";
import { buildProductPrintPage, buildReportPrintPage } from "../../src/site/pages/print.js";
import { setup, config, aggregation, repo } from "../artifacts.js";

it.each(["en", "zh"] as const)("escapes product, archive, report and print content in %s", lang => {
  const displayName = '<bad> $& " title="';
  const slug = 'org-app" data-bad="1';
  const summary = buildCrossProductSummary([{ config, aggregation }]);
  const product = { ...summary.products[0], displayName, slug, reportPaths: { en: slug, zh: slug } };
  const products = [product];
  const sourcePath = setup().path("test.md");
  writeFileSync(sourcePath, "# <bad>\n\n[x](javascript:bad)");
  const entry = { displayName, repo, slug, sourcePath, aggregation, reportLang: lang,
    routePath: slug, rawRoutePath: slug, outputHtmlPath: "", outputRawPath: "" };
  const weeks = new Map([[slug, [entry]]]);
  const home = buildHomePage(lang, entry, [], weeks);
  expect(home).toContain("&lt;bad&gt; $&amp;");
  expect(home).not.toContain("&amp;lt;");
  for (const page of [home, buildObservatoryHomePage(lang, summary, products, weeks),
    buildComparePage(lang, summary, products), buildProductPage(lang, product),
    buildToolsPage(lang, products), buildArchiveIndex(lang, weeks), buildLatestIndex(lang, [entry]),
    buildReportPage(lang, entry), buildReportPrintPage(lang, entry), buildProductPrintPage(lang, product)]) {
    expect(page).toContain(`lang="${ui[lang].htmlLang}"`);
    expect(page).toContain("&lt;bad&gt;");
    expect(page).not.toMatch(/<bad>|" data-bad="|href="javascript:/);
  }
  expect(buildHomePage(lang, { ...entry, aggregation: { ...aggregation, clusters: [] } }, [], weeks))
    .toContain(ui[lang].productNeedsEmpty);
  expect(buildComparePage(lang, null, [])).toContain(ui[lang].compareEmptyCopy);
  expect(formatCompareProductNames(lang, ["A", "B", "C"].map(displayName => ({ ...product, displayName }))))
    .toBe(lang === "zh" ? "A、B、C" : "A, B, and C");
});
