import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { verifyReports } from "../../src/pipeline/verifier.js";
import { buildSite } from "../../src/site/build.js";
import { readJSON, writeJSON } from "../../src/utils/cache.js";
import type { CrossProductSummary } from "../../src/models/site.js";
import { now, setup } from "../artifacts.js";

it("only enforces freshness for a valid maxAgeHours", async () => {
  const { root, generate } = setup();
  await generate();
  const options = { rootDir: root, now: new Date("2026-02-01T00:00:00Z") };
  for (const maxAgeHours of [NaN, Infinity, 0, -1, 1.5]) {
    expect(verifyReports({ ...options, maxAgeHours }).errors).toEqual(["maxAgeHours must be a positive integer"]);
  }
  const stale = verifyReports({ ...options, maxAgeHours: 24 }).errors;
  expect(stale).toHaveLength(4);
  expect(stale.every(error => /stale/i.test(error))).toBe(true);
});

it("reports invalid JSON, nulls and invalid product fields without throwing or using invalid paths", async () => {
  const { root, summary, generate } = setup();
  await generate();
  const valid = readJSON<CrossProductSummary>(summary)!;
  const product = valid.products[0];
  for (const input of ["", "{", "null", "false", "[]", '{"products":[null]}',
    JSON.stringify({ ...valid, generatedAt: "2026-02-30T00:00:00Z" }),
    JSON.stringify({ ...valid, products: [product, product] }),
    ...[{ slug: "../outside" }, { reportPaths: { en: "../bad", zh: "bad" } }, { generatedAt: "bad" }, { totalClusters: -1 },
      { totalIssuesIncluded: -1 }, { totalIssuesAnalyzed: 1.5 }, { totalClusters: 2 },
      { topNeed: { ...product.topNeed, demand_score: null } }].map(changes =>
        JSON.stringify({ ...valid, products: [{ ...product, ...changes }] })),
  ]) {
    writeFileSync(summary, input);
    const result = verifyReports({ rootDir: root, now });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain(summary);
  }
});

it("checks both reports, each archive pair and README markers, independently of age enforcement", async () => {
  const { root, path, generate } = setup();
  await generate();
  const options = { rootDir: root, now, requireArchive: true };
  expect(verifyReports(options)).toMatchObject({ ok: true, stats: { archiveFilesCount: 2, latestReportsCount: 1 } });
  expect(verifyReports({ ...options, now: new Date(NaN) }).ok).toBe(false);
  expect(verifyReports({ ...options, expectedWeek: "../latest" }).errors.join(" ")).toContain("Invalid archive week");
  writeFileSync(path("reports/latest/org-app.md"), "**Generated:** 2026-02-30");
  writeFileSync(path("reports/latest/org-app.zh.md"), "  ");
  writeFileSync(path("README.zh.md"), "<!-- READYOURUSERS:START --><!-- READYOURUSERS:END -->");
  const dir = path("reports/archive/2026-W01");
  rmSync(path("reports/archive/2026-W01/org-app.zh.md"));
  writeFileSync(path("reports/archive/2026-W01/unrelated.zh.md"), "wrong");
  const errors = verifyReports(options).errors.join(" ");
  for (const file of ["reports/latest/org-app.md", "reports/latest/org-app.zh.md",
    "reports/archive/2026-W01/org-app.zh.md"]) {
    expect(errors).toContain(path(file));
  }
  expect(errors).toContain("README.zh.md");
  rmSync(dir, { recursive: true });
  writeFileSync(dir, "file");
  expect(verifyReports(options).errors.join(" ")).toContain("Cannot read archive");
});

it("verifies both site modes, checks feedback payloads and rejects missing pages or directories posing as files", async () => {
  const { root, path, generate } = setup();
  await generate();
  const verify = () => verifyReports({ rootDir: root, siteDir: "site", now, maxAgeHours: 24 });
  buildSite(root);
  expect(verify().errors).toEqual([]);
  const title = "</script><!--\u2028\u2029&";
  const repo = "org/app";
  const sample = {
    from: "2025-12-26", to: "2026-01-01", sampled: 1, products: [{ repo, name: "App" }],
    issues: [{ repo, number: 1, date: "2026-01-01", title, comments: 0, author: null, open: true, topic: "other" }],
  };
  const input = path("reports/latest/feedback.json");
  writeJSON(input, sample);
  buildSite(root);
  expect(verify().errors).toEqual([]);
  const script = path("site/assets/feedback-data.js");
  const js = readFileSync(script, "utf8");
  expect(js).not.toMatch(/[<>&\u2028\u2029]/);
  expect(JSON.parse(js.slice("window.feedbackData=".length, -1))).toEqual(sample);
  const asset = path("site/assets/feedback.json");
  rmSync(asset);
  expect(verify().errors).toEqual([`Missing built site artifact: ${asset}`]);
  writeFileSync(asset, "{");
  writeFileSync(script, "window.feedbackData={};");
  expect(verify().errors).toEqual(expect.arrayContaining([
    expect.stringContaining(`Invalid JSON in ${asset}`), `Feedback script mismatch: ${script}`,
  ]));
  writeJSON(asset, { ...sample, sampled: 2 });
  expect(verify().errors).toContain(`Feedback sample mismatch: ${asset}`);
  writeJSON(asset, sample);
  writeFileSync(script, js);
  writeJSON(input, { ...sample, issues: [] });
  expect(() => buildSite(root)).toThrow(/feedback.json/);
  expect(readFileSync(script, "utf8")).toBe(js);
  writeJSON(input, sample);
  for (const rel of ["assets/feedback.js", "zh/products/org-app.html", "en/tools/index.html", ".nojekyll"]) {
    rmSync(path("site/" + rel));
  }
  mkdirSync(path("site/.nojekyll"));
  writeFileSync(asset, "{");
  writeFileSync(script, "  ");
  const errors = verify().errors.join(" ");
  for (const name of ["assets/feedback.js", "assets/feedback.json", "assets/feedback-data.js",
    ".nojekyll", "zh/products/org-app.html", "en/tools/index.html"]) {
    expect(errors).toContain(path("site/" + name));
  }
});

it("rejects swapped languages, stale site copies and incomplete published archives", async () => {
  const { root, path, generate } = setup();
  await generate();
  buildSite(root);
  const verify = () => verifyReports({ rootDir: root, siteDir: "site", requireArchive: true, now });
  expect(verify().errors).toEqual([]);
  const en = readFileSync(path("reports/latest/org-app.md"), "utf8");
  const zh = path("reports/latest/org-app.zh.md");
  const builtEn = path("site/reports/latest/org-app.md");
  const archived = path("reports/archive/2026-W01/org-app.md");
  const builtArchive = path("site/reports/archive/2026-W01/org-app.zh.md");
  const html = path("site/en/archive/2026-W01/org-app.html");
  writeFileSync(zh, en);
  writeFileSync(builtEn, "previous build");
  writeFileSync(archived, en.replace("2026-W01", "2025-W52"));
  writeFileSync(builtArchive, "previous archive");
  rmSync(html);
  const errors = verify().errors.join("\n");
  for (const file of [zh, builtEn, archived, builtArchive, html]) expect(errors).toContain(file);
});
