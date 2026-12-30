import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const teamoSetupBlock = [
  "LLM_PROVIDER=openai",
  "OPENAI_API_KEY=your_teamorouter_key",
  "OPENAI_BASE_URL=https://api.teamorouter.com/v1",
  "ANALYSIS_MODEL=gemini-4-hydrogen-free",
  "AGGREGATION_MODEL=gemini-4-hydrogen-free",
].join("\n");

function hasTeamoSetupBlock(readme: string): boolean {
  const normalized = readme.replace(/\r\n/g, "\n");
  return `\n${normalized}\n`.includes(`\n${teamoSetupBlock}\n`);
}

describe("public docs and automation", () => {
  for (const [label, newline] of [["LF", "\n"], ["CRLF", "\r\n"]]) {
    it(`checks the complete setup block in ${label} documentation`, () => {
      const lines = teamoSetupBlock.split("\n");
      const fixture = ["Before", ...lines, "After"].join(newline);
      expect(hasTeamoSetupBlock(fixture)).toBe(true);
      expect(hasTeamoSetupBlock(lines.join(newline))).toBe(true);
      expect(hasTeamoSetupBlock(["Before", ...lines.slice(1), "After"].join(newline))).toBe(false);
      expect(hasTeamoSetupBlock(fixture.replace("LLM_PROVIDER=openai", "LLM_PROVIDER=anthropic"))).toBe(false);
      expect(hasTeamoSetupBlock(fixture.replace("LLM_PROVIDER=openai", "MY_LLM_PROVIDER=openai"))).toBe(false);
      expect(hasTeamoSetupBlock(fixture.replace("AGGREGATION_MODEL=gemini-4-hydrogen-free", "AGGREGATION_MODEL=gemini-4-hydrogen-free-alt"))).toBe(false);
      expect(hasTeamoSetupBlock(["Before", lines[1], lines[0], ...lines.slice(2), "After"].join(newline))).toBe(false);
    });
  }

  it("keeps README copy, generator snapshots, and workflow defaults aligned", () => {
    const readme = readFileSync("README.md", "utf-8");
    const readmeZh = readFileSync("README.zh.md", "utf-8");
    const workflow = readFileSync(".github/workflows/weekly-report.yml", "utf-8");
    const generator = readFileSync("src/pipeline/generator.ts", "utf-8");
    const constants = readFileSync("src/config/constants.ts", "utf-8");
    const readmeTemplates = readFileSync("src/pipeline/readme-templates.ts", "utf-8");

    const observatoryOutputLines = [
      "reports/latest/<repo>.md",
      "reports/latest/<repo>.zh.md",
      "reports/latest/cross-product.json",
      "site/en/index.html",
      "site/en/compare/index.html",
      "site/en/products/<slug>.html",
      "site/zh/index.html",
      "site/zh/compare/index.html",
      "site/zh/products/<slug>.html",
    ];

    expect(readme).toContain("public multi-product observatory");
    expect(readme).toContain("[Compare](https://study8677.github.io/ReadYourUsers/en/compare/index.html)");
    expect(readme).toContain("[Product page](https://study8677.github.io/ReadYourUsers/en/products/");
    expect(hasTeamoSetupBlock(readme)).toBe(true);
    for (const line of observatoryOutputLines) {
      expect(readme).toContain(line);
    }

    expect(readmeZh).toContain("多产品观测站");
    expect(readmeZh).toContain("[对比页](https://study8677.github.io/ReadYourUsers/zh/compare/index.html)");
    expect(readmeZh).toContain("[产品页](https://study8677.github.io/ReadYourUsers/zh/products/");
    expect(hasTeamoSetupBlock(readmeZh)).toBe(true);
    for (const line of observatoryOutputLines) {
      expect(readmeZh).toContain(line);
    }

    expect(workflow).toContain(
      "OPENAI_BASE_URL: ${{ vars.OPENAI_BASE_URL || 'https://api.teamorouter.com/v1' }}"
    );
    expect(workflow).toContain(
      "OPENROUTER_HTTP_REFERER: ${{ vars.OPENROUTER_HTTP_REFERER || format('{0}/{1}', github.server_url, github.repository) }}"
    );
    expect(workflow).toContain("OPENROUTER_APP_TITLE: ${{ vars.OPENROUTER_APP_TITLE || 'ReadYourUsers' }}");
    expect(workflow).toContain("ANALYSIS_MODEL: ${{ vars.ANALYSIS_MODEL || 'gemini-4-hydrogen-free' }}");
    expect(workflow).toContain("AGGREGATION_MODEL: ${{ vars.AGGREGATION_MODEL || 'gemini-4-hydrogen-free' }}");
    expect(workflow).toContain("MAX_PAGES_DEFAULT: ${{ vars.DEFAULT_FETCH_MAX_PAGES || '1' }}");

    // URL constants are now centralized in config/constants.ts
    expect(constants).toContain(
      "const PUBLIC_SITE_COMPARE_EN_URL = `${PUBLIC_SITE_URL}en/compare/index.html`;"
    );
    expect(constants).toContain(
      "const PUBLIC_SITE_COMPARE_ZH_URL = `${PUBLIC_SITE_URL}zh/compare/index.html`;"
    );
    expect(constants).toContain('const PROJECT_GITHUB_URL = "https://github.com/study8677/ReadYourUsers";');

    // README templates moved to readme-templates.ts
    expect(readmeTemplates).toContain("[Compare](${PUBLIC_SITE_COMPARE_EN_URL})");
    expect(readmeTemplates).toContain("[Product page](${PUBLIC_SITE_URL}en/products/${slug}.html)");
    expect(readmeTemplates).toContain("[对比页](${PUBLIC_SITE_COMPARE_ZH_URL})");
    expect(readmeTemplates).toContain("[产品页](${PUBLIC_SITE_URL}zh/products/${slug}.html)");

    // Cross-product output path referenced in README templates
    expect(readmeTemplates).toContain("reports/latest/cross-product.json");
  });
});
