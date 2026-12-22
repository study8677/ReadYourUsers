import { describe, expect, it } from "vitest";
import type { RawIssue } from "../../src/models/issue.js";
import { collectFeedback, topics } from "../../src/pipeline/feedback.js";
import { feedbackPage } from "../../src/site/pages/feedback.js";
import { readFileSync } from "node:fs";

const date = "2026-12-13T09:00:00.000Z";
const issue = (number: number, changes: Partial<RawIssue> = {}) => ({
  number, title: "Permission request fails on Windows", created_at: "2026-12-10T01:00:00Z",
  user: { login: "private-author", id: 31777 }, state: "open", comments: 3, ...changes,
} as RawIssue);

describe("feedback sample", () => {
  it("deduplicates by repository, filters by creation time and never publishes logins or bodies", () => {
    const data = collectFeedback([
      {repo:"a/b", name:"A", issues:[issue(1), issue(1), issue(2,{created_at:"2026-12-06T08:59:59Z"}),
        issue(3,{user:{login:"app[bot]",id:37}}), issue(4,{created_at:"2026-12-14T00:00:00Z"})]},
      {repo:"c/d", name:"D", issues:[issue(1,{title:"Different topic",state:"closed",body:"private-body"})]},
    ],date);
    expect(data.issues.map(i=>[i.topic,i.open,i.author])).toEqual([["access",true,1],["other",false,1]]);
    expect(JSON.stringify(data)).not.toMatch(/private-|31777/);
  });

  it("keeps untrusted issue titles out of inline page markup", () => {
    const data = collectFeedback([{repo:"a/b",name:"Demo",issues:[
      issue(1,{title:"</script><script>alert(1)</script> contact user@example.org"}),
    ]}],date);
    expect(data.issues[0].title).not.toContain("user@example.org");
    expect(feedbackPage("zh",data)).not.toContain("alert(1)");
    expect(feedbackPage("en",data,true)).toContain("Compare product feedback");
  });

  it("validates the published sample and its source identifiers", () => {
    const data: ReturnType<typeof collectFeedback> = JSON.parse(readFileSync("reports/latest/feedback.json","utf8"));
    const repos = new Set(data.products.map(p=>p.repo));
    const categories = new Set(["other", ...topics.map(t=>t[0])]);
    expect(repos.size).toBeGreaterThan(1);
    expect(new Set(data.issues.map(i=>i.repo+"#"+i.number)).size).toBe(data.issues.length);
    for(const i of data.issues) {
      expect(repos.has(i.repo) && /^[\w.-]+\/[\w.-]+$/.test(i.repo)).toBe(true);
      expect(Number.isInteger(i.number) && i.number>0).toBe(true);
      expect(categories.has(i.topic)).toBe(true);
      expect(i.date>=data.from && i.date<=data.to).toBe(true);
    }
  });

  it("synchronizes URL and language switch when both comparison selectors choose the same product", () => {
    const script = readFileSync("src/site/feedback.js", "utf8");
    const runCompare = (lang: "en" | "zh", initialSearch: string) => {
      const els: Record<string, any> = {
        "#dataset": { textContent: JSON.stringify({ lang, compare: true, labels: [{ id: "access", title: "Access", question: "Q?" }] }) },
        "#filters": { innerHTML: "", onchange: null },
        "#results": { innerHTML: "" },
        "#method": { onclick: null },
        "#sampling": { showModal() {} },
        ".lang-switch": { search: initialSearch },
        "#a": { value: "" },
        "#b": { value: "" },
      };
      const replaced: string[] = [];
      const document = { querySelector: (sel: string) => els[sel] ?? null };
      const window = {
        feedbackData: {
          products: [
            { repo: "org/a", name: "A" },
            { repo: "org/b", name: "B" },
            { repo: "org/c", name: "C" },
          ],
          issues: [
            { repo: "org/a", number: 1, title: "Issue A", author: 1, comments: 2, open: true, topic: "access", date: "2026-12-10" },
            { repo: "org/b", number: 2, title: "Issue B", author: 2, comments: 1, open: true, topic: "access", date: "2026-12-10" },
            { repo: "org/c", number: 3, title: "Issue C", author: 3, comments: 1, open: true, topic: "access", date: "2026-12-10" },
          ],
          from: "2026-12-06",
          to: "2026-12-13",
        },
      };
      const location = { search: initialSearch, protocol: "https:" };
      const history = { replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url) };
      new Function("document", "window", "location", "history", "URLSearchParams", script)(
        document, window, location, history, URLSearchParams,
      );
      return { els, replaced };
    };

    const en = runCompare("en", "?a=org%2Fa&b=org%2Fb");
    expect(en.replaced.at(-1)).toBe("?a=org%2Fa&b=org%2Fb");
    expect(en.els[".lang-switch"].search).toBe("a=org%2Fa&b=org%2Fb");

    // Switch to A/A: URL and lang-switch update, warning renders
    en.els["#b"].value = "org/a";
    en.els["#filters"].onchange();
    expect(en.replaced.at(-1)).toBe("?a=org%2Fa&b=org%2Fa");
    expect(en.els[".lang-switch"].search).toBe("a=org%2Fa&b=org%2Fa");
    expect(en.els["#results"].innerHTML).toContain("Select two different products.");

    // Reload / switch language from A/A keeps localized warning
    const zh = runCompare("zh", "?" + en.els[".lang-switch"].search);
    expect(zh.replaced.at(-1)).toBe("?a=org%2Fa&b=org%2Fa");
    expect(zh.els["#results"].innerHTML).toContain("请选择两个不同的产品。");

    // Recover to A/C without stale warning
    en.els["#b"].value = "org/c";
    en.els["#filters"].onchange();
    expect(en.replaced.at(-1)).toBe("?a=org%2Fa&b=org%2Fc");
    expect(en.els[".lang-switch"].search).toBe("a=org%2Fa&b=org%2Fc");
    expect(en.els["#results"].innerHTML).toContain("Where do reports overlap?");
    expect(en.els["#results"].innerHTML).not.toContain("Select two different products.");
  });

  it("resets pagination to six rows when reranking switches the selected topic", () => {
    const script = readFileSync("src/site/feedback.js", "utf8");
    const makeRows = (topic: string, count: number, uniqueAuthors: boolean, comments: number) =>
      Array.from({ length: count }, (_, idx) => ({
        repo: "org/a",
        number: (topic === "a" ? 100 : 200) + idx,
        title: `Issue ${topic.toUpperCase()} ${idx}`,
        author: uniqueAuthors ? idx + 1 : 99,
        comments,
        open: true,
        topic,
        date: "2026-12-10",
      }));

    const run = (initialSearch = "") => {
      const focused: number[] = [];
      const evidenceLinks = () => {
        const count = (els["#results"].innerHTML.match(/class="evidence"/g) || []).length;
        return Array.from({ length: count }, (_, idx) => ({ focus: () => focused.push(idx) }));
      };
      const els: Record<string, any> = {
        "#dataset": {
          textContent: JSON.stringify({
            lang: "en",
            compare: false,
            labels: [
              { id: "a", title: "Topic A", question: "QA?" },
              { id: "b", title: "Topic B", question: "QB?" },
            ],
          }),
        },
        "#filters": { innerHTML: "", onchange: null },
        "#results": {
          innerHTML: "",
          querySelectorAll: (sel: string) => (sel === "a.evidence" ? evidenceLinks() : []),
        },
        "#method": { onclick: null },
        "#sampling": { showModal() {} },
        ".lang-switch": { search: initialSearch },
        "#search": { value: "", oninput: null },
        "#repo": { value: "", onchange: null },
        "#state": { value: "open", onchange: null, selectedOptions: [{ textContent: "Open" }] },
        "#reset": { onclick: null },
        "#order": { onchange: null },
        "#mobile-topic": { onchange: null },
        "#more": { onclick: null },
        "#brief": { onclick: null },
      };
      const replaced: string[] = [];
      const document = { querySelector: (sel: string) => els[sel] ?? null };
      const window = {
        feedbackData: {
          products: [{ repo: "org/a", name: "A" }],
          issues: [...makeRows("a", 17, true, 1), ...makeRows("b", 17, false, 5)],
          from: "2026-12-06",
          to: "2026-12-13",
        },
      };
      const location = { search: initialSearch, protocol: "https:", href: "https://example.test/" };
      const history = { replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url) };
      new Function("document", "window", "location", "history", "URLSearchParams", script)(
        document, window, location, history, URLSearchParams,
      );
      return { els, replaced, focused, evidenceCount: () => evidenceLinks().length };
    };

    const app = run();
    expect(app.els["#results"].innerHTML).toContain("<h2>Topic A</h2>");
    expect(app.evidenceCount()).toBe(6);
    expect(app.els["#results"].innerHTML).toContain("Load more (11)");

    app.els["#more"].onclick({ detail: 0 });
    expect(app.evidenceCount()).toBe(16);
    expect(app.els["#results"].innerHTML).toContain("Load more (1)");
    expect(app.focused).toEqual([6]);

    app.els["#order"].onchange({ target: { value: "comments" } });
    expect(app.els["#results"].innerHTML).toContain("<h2>Topic B</h2>");
    expect(app.evidenceCount()).toBe(6);
    expect(app.els["#results"].innerHTML).toContain("Load more (11)");
    expect(app.replaced.at(-1)).toBe("?state=open&topic=b&order=comments");

    app.els["#more"].onclick({ detail: 0 });
    expect(app.evidenceCount()).toBe(16);
    expect(app.els["#results"].innerHTML).toContain("Load more (1)");
    expect(app.focused).toEqual([6, 6]);

    const shared = run("?order=comments");
    expect(shared.els["#results"].innerHTML).toContain("<h2>Topic B</h2>");
    expect(shared.evidenceCount()).toBe(6);
    expect(shared.replaced.at(-1)).toBe("?state=open&topic=b&order=comments");
  });
});
