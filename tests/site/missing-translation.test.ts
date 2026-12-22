import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { SiteReportEntry } from "../../src/site/html.js";
import { buildLatestIndex, buildReportPage } from "../../src/site/pages/reports.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function makeEntry(slug: string, lang: "en" | "zh", dir: string): SiteReportEntry {
  const src = join(dir, `${slug}.${lang}.md`);
  writeFileSync(src, `# ${slug} (${lang})\n`);
  return {
    repo: `owner/${slug}`,
    slug,
    displayName: slug,
    reportLang: lang,
    sourcePath: src,
    outputHtmlPath: join(dir, `${lang}-${slug}.html`),
    outputRawPath: join(dir, `${slug}.${lang}.md`),
    routePath: `${lang}/latest/${slug}.html`,
    rawRoutePath: `reports/latest/${slug}${lang === "zh" ? ".zh" : ""}.md`,
  };
}

describe("missing report translations", () => {
  it("omits nonexistent alternate links in cards, navigation, and metadata", () => {
    const dir = mkdtempSync(join(tmpdir(), "ryu-i18n-"));
    dirs.push(dir);

    const alphaEn = makeEntry("alpha", "en", dir);
    const alphaZh = makeEntry("alpha", "zh", dir);
    const betaEn = makeEntry("beta", "en", dir);
    const gammaZh = makeEntry("gamma", "zh", dir);
    const all = [alphaEn, alphaZh, betaEn, gammaZh];

    const enIndex = buildLatestIndex("en", [alphaEn, betaEn], all);
    expect(enIndex).toContain("zh/latest/alpha.html");
    expect(enIndex).not.toContain("zh/latest/beta.html");
    expect(enIndex).toContain("reports/latest/beta.md");

    const zhIndex = buildLatestIndex("zh", [alphaZh, gammaZh], all);
    expect(zhIndex).toContain("en/latest/alpha.html");
    expect(zhIndex).not.toContain("en/latest/gamma.html");
    expect(zhIndex).toContain("reports/latest/gamma.zh.md");

    const betaPage = buildReportPage("en", betaEn, false);
    expect(betaPage).not.toContain("zh/latest/beta.html");
    expect(betaPage).not.toContain('hreflang="zh"');
    expect(betaPage).toContain("reports/latest/beta.md");
    expect(betaPage).toContain("en/print/beta.html");

    const gammaPage = buildReportPage("zh", gammaZh, false);
    expect(gammaPage).not.toContain("en/latest/gamma.html");
    expect(gammaPage).not.toContain('hreflang="en"');
    expect(gammaPage).toContain("reports/latest/gamma.zh.md");
    expect(gammaPage).toContain("zh/print/gamma.html");

    const alphaPage = buildReportPage("en", alphaEn, true);
    expect(alphaPage).toContain("zh/latest/alpha.html");
    expect(alphaPage).toContain('hreflang="zh"');
  });
});
