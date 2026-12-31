import { expect, it } from "vitest";
import { buildEnglishReadme, buildChineseReadme } from "../../src/pipeline/readme-templates.js";
import { repo, config, aggregation, cluster, now } from "../artifacts.js";

it.each(["en", "zh"])("creates one replaceable %s snapshot with working localized links", lang => {
  const zh = lang === "zh";
  const render = zh ? buildChineseReadme : buildEnglishReadme;
  const data = [{ ...cluster, title: "a | b\n<!-- READYOURUSERS:END -->" }];
  const { section, fullPage } = render(repo, config, "org-app", aggregation, data, [], now);
  expect(fullPage).toContain(section);
  expect(section).toContain(`/${lang}/products/org-app.html`);
  expect(section).toContain(`reports/latest/org-app${zh ? ".zh" : ""}.md`);
  expect(section).toContain("a \\| b ");
  expect(section.match(/<!-- READYOURUSERS:/g)).toHaveLength(2);
  expect(section).not.toContain(zh ? "上升最快" : "Rising fastest");
  expect(section).toContain("2026-01-01");
});
