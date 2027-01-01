import { expect, it } from "vitest";
import { applyInlineMarkdown, buildClusterCard, buildSignalCard, escapeHtml, formatDate,
  markdownToHtml, pageTemplate, scriptJSON } from "../../src/site/html.js";
import { generateRankingTable, generateRisingTable } from "../../src/utils/markdown.js";
import { cluster } from "../artifacts.js";

it("rejects script data without a JSON representation", () => {
  for (const value of [undefined, () => {}]) {
    expect(() => scriptJSON(value)).toThrow(new TypeError("Cannot serialize script data as JSON"));
  }
});

it("escapes text, attributes and script data in the correct context", () => {
  expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  const value = { text: "</script><!-- \u2028\u2029 > &" };
  expect(scriptJSON(value)).not.toMatch(/[<>&\u2028\u2029]/);
  expect(JSON.parse(scriptJSON(value))).toEqual(value);
  const route = 'app" data-bad="x';
  const page = pageTemplate({ title: "<bad>", description: route, uiLang: "zh", depth: 2,
    body: "<p>ok</p>", routePath: route, alternateRoutePath: route });
  expect(page).not.toMatch(/<bad>|" data-bad="/);
  expect(page).toContain("<p>ok</p>");
  expect(page).toContain("../../assets/style.css");
  expect(formatDate("2026-02-30")).toBe("");
  expect(formatDate("2026-04-03T01:00:00+02:00")).toBe("2026-04-02");
});

it.each(["javascript:bad", "JaVaScRiPt:bad", "java\tscript:bad", "data:text/html,bad",
  "file:///x", "//bad", "\\\\bad", 'https://example.org/" bad="x'])(
  "omits unsafe href %j while preserving escaped labels", href => {
    expect(applyInlineMarkdown(`[<x>](${href})`)).toBe("&lt;x&gt;");
    expect(buildClusterCard({ ...cluster, issue_urls: [href] }, "en")).not.toContain("href=");
    const signal = { title: "<b>", productName: "P", category: "C", slug: "p", demandScore: 1, volume: 2 };
    expect(buildSignalCard(signal, "zh", href)).not.toContain("href=");
  }
);

it("keeps safe URLs intact, including Markdown punctuation inside links and code", () => {
  expect(applyInlineMarkdown("[a](https://x.test/a*b*c?x=1&y=2)")).toBe('<a href="https://x.test/a*b*c?x=1&amp;y=2">a</a>');
  expect(applyInlineMarkdown("*By [RYU](https://x.test)*")).toBe('<em>By <a href="https://x.test">RYU</a></em>');
  expect(applyInlineMarkdown("[a](../x) [b](#ok)")).toBe('<a href="../x">a</a> <a href="#ok">b</a>');
  expect(applyInlineMarkdown("`[a](x)` **bold** *em*")).toBe("<code>[a](x)</code> <strong>bold</strong> <em>em</em>");
  expect(buildClusterCard({ ...cluster, issue_urls: ["https://x.test/<b>"] }, "zh")).toContain("#&lt;b&gt;");
});

it("renders escaped table pipes, fenced code, headings and lists", () => {
  const html = markdownToHtml("# Title\n\n| A | B |\n| --- | --- |\n| x \\| y | <b> |\n\n- one\n- two\n\n```\n<hello>\n```");
  expect(html).toContain("<h1>Title</h1>");
  expect(html).toContain("<tr><td>x | y</td><td>&lt;b&gt;</td></tr>");
  expect(html).toContain("<ul><li>one</li><li>two</li></ul>");
  expect(html).toContain("<pre><code>&lt;hello&gt;</code></pre>");
});

it.each([0, 1, 2, 3])(
  "round-trips generated table cells with %i backslashes before a pipe",
  (backslashes) => {
    const title = `a${"\\".repeat(backslashes)}|b`;
    const category = `Import${"\\".repeat(backslashes)}|Export`;
    const item = {
      ...cluster,
      title,
      category,
      demand_score: 4.5,
      rising_score: 1.2,
      volume: 3,
      issue_urls: ["https://github.com/owner/repo/issues/42"],
    };

    const rankingHtml = markdownToHtml(generateRankingTable([item], 10, "en"));
    const rankingCells = rankingHtml.match(/<td>[\s\S]*?<\/td>/g) ?? [];
    expect(rankingCells).toEqual([
      "<td>1</td>",
      `<td>${escapeHtml(title)}</td>`,
      "<td>3</td>",
      "<td>4.5</td>",
      `<td>${escapeHtml(category)}</td>`,
      '<td><a href="https://github.com/owner/repo/issues/42">#42</a></td>',
    ]);

    const risingHtml = markdownToHtml(generateRisingTable([item], 5, "en"));
    const risingCells = risingHtml.match(/<td>[\s\S]*?<\/td>/g) ?? [];
    expect(risingCells).toEqual([
      `<td>${escapeHtml(title)}</td>`,
      "<td>1.2x</td>",
      "<td>3</td>",
      `<td>${escapeHtml(category)}</td>`,
    ]);
  }
);

it("round-trips trailing backslashes in generated tables and unescapes inline code pipes", () => {
  for (const title of ["path\\", "path\\\\", "path\\\\\\"]) {
    const html = markdownToHtml(
      generateRankingTable(
        [{ ...cluster, title, category: "Paths\\", demand_score: 2, volume: 1, issue_urls: ["https://github.com/owner/repo/issues/7"] }],
        10,
        "en"
      )
    );
    const bodyCells = html.match(/<td>[\s\S]*?<\/td>/g) ?? [];
    expect(bodyCells).toEqual([
      "<td>1</td>",
      `<td>${escapeHtml(title)}</td>`,
      "<td>1</td>",
      "<td>2.0</td>",
      "<td>Paths\\</td>",
      '<td><a href="https://github.com/owner/repo/issues/7">#7</a></td>',
    ]);
  }

  const inline = markdownToHtml("| Key | Value |\n| --- | --- |\n| path\\\\ | `a \\| b` <tag> |");
  expect(inline.match(/<td>[\s\S]*?<\/td>/g) ?? []).toEqual([
    "<td>path\\</td>",
    "<td><code>a | b</code> &lt;tag&gt;</td>",
  ]);
});
