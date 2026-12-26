import { expect, it } from "vitest";
import { applyInlineMarkdown, buildClusterCard, buildSignalCard, escapeHtml, formatDate,
  markdownToHtml, pageTemplate, scriptJSON } from "../../src/site/html.js";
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
