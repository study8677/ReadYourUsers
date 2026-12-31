import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  generateReports, MissingAggregatedDataError, StaleAggregatedDataError, writeCrossProductSummary,
} from "../../src/pipeline/generator.js";
import { readJSON, writeJSON } from "../../src/utils/cache.js";
import { aggregation, cluster, config, repo, setup } from "../artifacts.js";
import { workspace } from "../workspace.js";

it.each([Infinity, 0, -1, NaN, 1.5, Number.MAX_SAFE_INTEGER + 1])(
  "rejects maxAgeHours=%s before reading inputs or skipping an empty summary", async maxAgeHours => {
    const root = workspace();
    const error = new RangeError("maxAgeHours must be a positive integer");
    await expect(generateReports({
      repo, repoConfig: config, repoConfigs: [config], dataDir: root, outputDir: root, maxAgeHours,
    })).rejects.toThrow(error);
    await expect(writeCrossProductSummary([], root, root, false, maxAgeHours)).rejects.toThrow(error);
  }
);

it("writes both languages and their archives, updating only the marked sections on reruns", async () => {
  const { path, clusters, generate, summary } = setup();
  const readme = path("README.md");
  writeFileSync(readme, "intro");
  const result = await generate();
  expect(result).toMatchObject({ reportPath: path("reports/latest/org-app.md"), readmeUpdated: true });
  const initial = readFileSync(readme, "utf8");
  writeFileSync(readme, initial + "\noutro");
  writeJSON(clusters, { ...aggregation, clusters: [{ ...cluster, title: "New title", rising_score: 3 }] });
  await generate();
  expect(readJSON(summary)).toMatchObject({ uniqueThemes: { "org-app": ["__proto__"] } });
  for (const suffix of ["", ".zh"]) {
    const report = readFileSync(path(`reports/latest/org-app${suffix}.md`), "utf8");
    expect(report).toEqual(readFileSync(path(`reports/archive/2026-W01/org-app${suffix}.md`), "utf8"));
    expect(report).toContain(suffix ? "上升最快的需求" : "Rising Needs");
    expect(report).toContain("**__proto__**: 1");
    const md = readFileSync(path(`README${suffix}.md`), "utf8");
    expect(md.match(/READYOURUSERS:START/g)).toHaveLength(1);
    expect(md).toContain("New title");
    expect(md).not.toContain("Export");
    if (!suffix) expect(md).toMatch(/^intro[\s\S]*outro$/);
  }
});

it("rejects malformed, stale, future, empty and missing input before publishing", async () => {
  const { clusters, generate, summary } = setup();
  for (const generated_at of ["2025-12-31T09:59:59Z", "2026-01-01T11:00:01Z"]) {
    writeJSON(clusters, { ...aggregation, generated_at });
    await expect(generate()).rejects.toBeInstanceOf(StaleAggregatedDataError);
  }
  for (const changes of [{ repo: "org/other" }, { generated_at: "bad" }, { clusters: [{}] },
    { clusters: [{ ...cluster, issue_urls: ["javascript:bad"] }] }]) {
    writeJSON(clusters, { ...aggregation, ...changes });
    await expect(generate()).rejects.toThrow(/clusters.json/);
  }
  writeJSON(clusters, { ...aggregation, clusters: [] });
  await expect(generate()).rejects.toBeInstanceOf(MissingAggregatedDataError);
  rmSync(clusters);
  await expect(generate()).rejects.toBeInstanceOf(MissingAggregatedDataError);
  expect(existsSync(summary)).toBe(false);
});

it("preserves malformed README sections instead of deleting unrelated content", async () => {
  const { path, generate } = setup();
  const text = "<!-- READYOURUSERS:END -->keep<!-- READYOURUSERS:START -->";
  writeFileSync(path("README.md"), text);
  await expect(generate()).rejects.toThrow(/markers/);
  expect(readFileSync(path("README.md"), "utf8")).toBe(text);
});

it("validates both snapshots before replacing any previously published files", async () => {
  const { path, clusters, generate } = setup();
  await generate();
  const files = ["README.md", "README.zh.md", "reports/latest/cross-product.json",
    ...["latest", "archive/2026-W01"].flatMap(dir =>
      ["", ".zh"].map(suffix => `reports/${dir}/org-app${suffix}.md`))];
  const contents = () => files.map(file => readFileSync(path(file), "utf8"));
  writeFileSync(path("README.zh.md"), "<!-- READYOURUSERS:START -->unfinished");
  const before = contents();
  writeJSON(clusters, { ...aggregation, clusters: [{ ...cluster, title: "Replacement" }] });
  await expect(generate()).rejects.toThrow(/markers.*README.zh.md/);
  expect(contents()).toEqual(before);
});

it("keeps CRLF line endings when appending and replacing snapshot sections", async () => {
  const { path, generate } = setup();
  const readme = path("README.md");
  writeFileSync(readme, "intro\r\n");
  await generate();
  const first = readFileSync(readme, "utf8");
  expect(first).not.toMatch(/(?<!\r)\n/);
  await generate();
  expect(readFileSync(readme, "utf8")).toBe(first);
});
