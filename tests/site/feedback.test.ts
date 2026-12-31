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

  it("keeps generic application windows out of the Windows topic", () => {
    const topicOf = (title: string) => topics.find(([, pattern]) => pattern.test(title))?.[0] ?? "other";
    expect(["Switch between two editor windows on macOS", "Restore multiple windows on Linux"].map(topicOf))
      .toEqual(["other", "other"]);
    expect(["Cannot open two windows on Windows 11", "WSL2 path mismatch", "Win32 path mismatch", "PowerShell path mismatch", "windows build fails", "WINDOWS 10 laptop", "users on Linux and windows report problems"].map(topicOf))
      .toEqual(["windows", "windows", "windows", "windows", "windows", "windows", "windows"]);
  });

  it("keeps capitalized Windows OS mentions after application-window qualifiers in the Windows topic", () => {
    const topicOf = (title: string) => topics.find(([, pattern]) => pattern.test(title))?.[0] ?? "other";
    expect(["Open Windows Terminal from the menu", "Blank screen on a new Windows 11 PC", "Both Windows and Linux show blank text", "Open Windows Settings"].map(topicOf))
      .toEqual(["windows", "windows", "windows", "windows"]);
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

    // A shared comparison is a specific research subject, even when a product disappears.
    const missingPair = "?a=org%2Fgone&b=org%2Fb";
    const unavailable = runCompare("en", missingPair);
    expect(unavailable.replaced.at(-1)).toBe(missingPair);
    expect(unavailable.els[".lang-switch"].search).toBe(missingPair.slice(1));
    expect(unavailable.els["#a"].value).toBe("org/gone");
    expect(unavailable.els["#results"].innerHTML).toContain("org/gone");
    expect(unavailable.els["#results"].innerHTML).not.toContain('class="matrix"');
    expect(unavailable.els["#filters"].innerHTML).toContain('value="org/gone"');
    unavailable.els["#b"].value = "org/c";
    unavailable.els["#filters"].onchange();
    expect(unavailable.replaced.at(-1)).toBe("?a=org%2Fgone&b=org%2Fc");

    const missingZh = runCompare("zh", "?" + unavailable.els[".lang-switch"].search);
    expect(missingZh.els["#results"].innerHTML).toContain("org/gone");
    expect(missingZh.els["#results"].innerHTML).toContain("不在当前样本");
    expect(missingZh.els["#a"].value).toBe("org/gone");
    missingZh.els["#a"].value = "org/a";
    missingZh.els["#filters"].onchange();
    expect(missingZh.replaced.at(-1)).toBe("?a=org%2Fa&b=org%2Fc");
    expect(missingZh.els["#results"].innerHTML).toContain('class="matrix"');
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
      const topicHandlers: Record<string, (event: { detail: number }) => void> = {};
      const topicButtons = () => [...(els["#results"].innerHTML.matchAll(/data-topic="([^"]+)" aria-pressed="([^"]+)"/g))]
        .map(([, topic, pressed]) => ({ dataset: { topic }, pressed,
          get onclick() { return topicHandlers[topic]; }, set onclick(handler) { topicHandlers[topic] = handler; },
          focus: () => focused.push(topic === "a" ? 1 : 2) }));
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
          querySelectorAll: (sel: string) => sel === "a.evidence" ? evidenceLinks() : sel === "[data-topic]" ? topicButtons() : [],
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
      return { els, replaced, focused, evidenceCount: () => evidenceLinks().length, topicButtons };
    };

    const app = run();
    expect(app.els["#results"].innerHTML).toContain("<h2>Topic A</h2>");
    expect(app.focused).toEqual([]);
    expect(app.evidenceCount()).toBe(6);
    expect(app.els["#results"].innerHTML).toContain("Load more (11)");

    app.topicButtons()[1].onclick({ detail: 0 });
    expect(app.focused).toEqual([2]);
    expect(app.els["#results"].innerHTML).toContain('data-topic="b" aria-pressed="true"');
    expect(app.evidenceCount()).toBe(6);
    expect(app.els["#results"].innerHTML).toContain("Load more (11)");
    expect(app.replaced.at(-1)).toBe("?state=open&topic=b");

    app.topicButtons()[0].onclick({ detail: 0 });
    expect(app.focused).toEqual([2, 1]);
    expect(app.els["#results"].innerHTML).toContain('data-topic="a" aria-pressed="true"');
    expect(app.evidenceCount()).toBe(6);

    app.topicButtons()[1].onclick({ detail: 1 });
    expect(app.focused).toEqual([2, 1]);
    expect(app.els["#results"].innerHTML).toContain('data-topic="b" aria-pressed="true"');
    expect(app.evidenceCount()).toBe(6);

    app.els["#search"].value = "issue";
    app.els["#search"].oninput();
    expect(app.focused).toEqual([2, 1]);
    expect(app.els["#results"].innerHTML).toContain('data-topic="a" aria-pressed="true"');

    app.els["#more"].onclick({ detail: 0 });
    expect(app.evidenceCount()).toBe(16);
    expect(app.els["#results"].innerHTML).toContain("Load more (1)");
    expect(app.focused).toEqual([2, 1, 6]);

    app.els["#order"].onchange({ target: { value: "comments" } });
    expect(app.els["#results"].innerHTML).toContain("<h2>Topic B</h2>");
    expect(app.evidenceCount()).toBe(6);
    expect(app.els["#results"].innerHTML).toContain("Load more (11)");
    expect(app.replaced.at(-1)).toBe("?state=open&q=issue&topic=b&order=comments");

    app.els["#more"].onclick({ detail: 0 });
    expect(app.evidenceCount()).toBe(16);
    expect(app.els["#results"].innerHTML).toContain("Load more (1)");
    expect(app.focused).toEqual([2, 1, 6, 6]);

    const shared = run("?order=comments");
    expect(shared.els["#results"].innerHTML).toContain("<h2>Topic B</h2>");
    expect(shared.evidenceCount()).toBe(6);
    expect(shared.replaced.at(-1)).toBe("?state=open&topic=b&order=comments");

    const sharedTopic = run("?topic=b");
    expect(sharedTopic.els["#results"].innerHTML).toContain('data-topic="b" aria-pressed="true"');
    expect(sharedTopic.evidenceCount()).toBe(6);
  });

  it("preserves focus only for keyboard product facet activation", () => {
    const script = readFileSync("src/site/feedback.js", "utf8");
    const run = () => {
      const focused: string[] = [];
      const handlers: Record<string, (event: { detail: number }) => void> = {};
      const repo = { value: "", focus: () => focused.push("repo") };
      const results: any = {
        innerHTML: "",
        querySelectorAll: (selector: string) => selector === "[data-repo]"
          ? [...results.innerHTML.matchAll(/data-repo="([^"]+)"/g)].map(([, product]) => ({
            dataset: { repo: product },
            get onclick() { return handlers[product]; },
            set onclick(handler) { handlers[product] = handler; },
            focus: () => focused.push(product),
          })) : [],
      };
      const els: Record<string, any> = {
        "#dataset": { textContent: JSON.stringify({ lang: "en", compare: false, labels: [
          { id: "a", title: "Topic A", question: "QA?" }, { id: "b", title: "Topic B", question: "QB?" },
        ] }) },
        "#filters": { innerHTML: "" }, "#results": results,
        "#method": {}, "#sampling": { showModal() {} }, ".lang-switch": { search: "" },
        "#repo": repo, "#search": { value: "" }, "#state": { value: "open", selectedOptions: [{ textContent: "Open" }] },
        "#reset": {}, "#order": {}, "#mobile-topic": {}, "#brief": {},
      };
      const document = { querySelector: (selector: string) => els[selector] ?? null };
      // Five products with two issues each fill the facet list, so "org/rare" is shown only while it is selected.
      const products = ["org/a", "odd/[x]", "org/c", "org/d", "org/e", "org/rare"];
      const issues = products.flatMap((product, i) => (product === "org/rare" ? ["a"] : ["a", "b"]).map((topic, j) => ({
        repo: product, number: i * 2 + j + 1, title: `Issue ${i}-${j}`, author: i * 2 + j + 1, comments: 1, open: true, topic, date: "2026-12-10",
      })));
      const window = { feedbackData: {
        products: products.map(product => ({ repo: product, name: product })), issues, from: "2026-12-06", to: "2026-12-13",
      } };
      new Function("document", "window", "location", "history", "URLSearchParams", script)(
        document, window, { search: "", protocol: "https:", href: "https://example.test/" }, { replaceState() {} }, URLSearchParams,
      );
      return { focused, handlers, repo, results, els };
    };

    const { focused, handlers, repo, results, els } = run();
    const shown = (product: string) => results.innerHTML.includes(`data-repo="${product}"`);
    expect(focused).toEqual([]);

    handlers["odd/[x]"]({ detail: 0 });
    expect(repo.value).toBe("odd/[x]");
    expect(focused).toEqual(["odd/[x]"]);
    handlers["odd/[x]"]({ detail: 0 });
    expect(repo.value).toBe("");
    expect(focused).toEqual(["odd/[x]", "odd/[x]"]);

    focused.length = 0;
    handlers["org/a"]({ detail: 1 });
    expect(repo.value).toBe("org/a");
    handlers["org/a"]({ detail: 1 });
    expect(repo.value).toBe("");
    els["#search"].value = "Issue";
    els["#search"].oninput();
    expect(focused).toEqual([]);

    expect(shown("org/rare")).toBe(false);
    repo.value = "org/rare";
    els["#search"].oninput();
    expect(shown("org/rare")).toBe(true);
    handlers["org/rare"]({ detail: 0 });
    expect(repo.value).toBe("");
    expect(shown("org/rare")).toBe(false);
    expect(focused).toEqual(["repo"]);
  });

  it("preserves focus only for keyboard activation of the unclassified shortcut", () => {
    const script = readFileSync("src/site/feedback.js", "utf8");
    const run = (initialSearch = "") => {
      const focused: number[] = [];
      // Each render replaces the results markup, so the shortcut is a new element
      // per generation; recording the generation proves focus lands on the new one.
      let generation = 0;
      let currentUnknown: any = null;
      const results: any = {
        _innerHTML: "",
        get innerHTML() { return this._innerHTML; },
        set innerHTML(value: string) { this._innerHTML = value; generation++; currentUnknown = null; },
        querySelectorAll: () => [],
      };
      const unknown = () => {
        if (!results.innerHTML.includes('id="unknown"')) return null;
        if (!currentUnknown) {
          const renderedIn = generation;
          currentUnknown = { onclick: null, focus: () => focused.push(renderedIn) };
        }
        return currentUnknown;
      };
      const els: Record<string, any> = {
        "#dataset": { textContent: JSON.stringify({ lang: "en", compare: false, labels: [
          { id: "a", title: "Topic A", question: "QA?" },
        ] }) },
        "#filters": { innerHTML: "" }, "#results": results,
        "#method": {}, "#sampling": { showModal() {} }, ".lang-switch": { search: "" },
        "#repo": { value: "" }, "#search": { value: "" },
        "#state": { value: "open", selectedOptions: [{ textContent: "Open" }] },
        "#reset": {}, "#order": {}, "#mobile-topic": {}, "#brief": {},
      };
      const document = { querySelector: (selector: string) =>
        selector === "#unknown" ? unknown() : els[selector] ?? null };
      const window = { feedbackData: {
        products: [{ repo: "org/a", name: "A" }],
        issues: [
          { repo: "org/a", number: 1, title: "Fictional classified report one", author: 1, comments: 1, open: true, topic: "a", date: "2026-12-10" },
          { repo: "org/a", number: 2, title: "Fictional classified report two", author: 2, comments: 1, open: true, topic: "a", date: "2026-12-10" },
          { repo: "org/a", number: 3, title: "Fictional unclassified report one", author: 3, comments: 1, open: true, topic: "other", date: "2026-12-10" },
          { repo: "org/a", number: 4, title: "Fictional unclassified report two", author: 3, comments: 1, open: true, topic: "other", date: "2026-12-10" },
        ],
        from: "2026-12-06", to: "2026-12-13",
      } };
      const replaced: string[] = [];
      const history = { replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url) };
      new Function("document", "window", "location", "history", "URLSearchParams", script)(
        document, window, { search: initialSearch, protocol: "https:", href: "https://example.test/" }, history, URLSearchParams,
      );
      return { els, results, replaced, focused, unknown, generation: () => generation };
    };

    const app = run();
    expect(app.results.innerHTML).toContain("<h2>Topic A</h2>");
    expect(app.focused).toEqual([]);

    const beforeKeyboard = app.unknown();
    const generationBeforeKeyboard = app.generation();
    beforeKeyboard.onclick({ detail: 0 });
    expect(app.results.innerHTML).toContain("<h2>Unclassified</h2>");
    expect(app.results.innerHTML).toContain('data-topic="other" aria-pressed="true"');
    expect(app.replaced.at(-1)).toBe("?state=open&topic=other");
    expect(app.unknown()).not.toBe(beforeKeyboard);
    expect(app.focused).toEqual([generationBeforeKeyboard + 1]);

    // Resetting and mouse activation select topics without moving focus.
    app.els["#reset"].onclick();
    expect(app.results.innerHTML).toContain("<h2>Topic A</h2>");
    app.unknown().onclick({ detail: 1 });
    expect(app.results.innerHTML).toContain("<h2>Unclassified</h2>");
    expect(app.replaced.at(-1)).toBe("?state=open&topic=other");
    app.els["#search"].value = "fictional";
    app.els["#search"].oninput();
    expect(app.focused).toEqual([generationBeforeKeyboard + 1]);

    // A shared link to the unclassified topic renders without moving focus.
    const shared = run("?topic=other");
    expect(shared.results.innerHTML).toContain("<h2>Unclassified</h2>");
    expect(shared.focused).toEqual([]);
  });

  for (const lang of ["en", "zh"] as const) {
    for (const protocol of ["file:", "https:"] as const) {
      it(`${lang}: copies current and reset brief filters on ${protocol}`, async () => {
        const script = readFileSync("src/site/feedback.js", "utf8");
        const initialQuery = "?repo=org%2Fa&state=open&topic=a&q=old";
        const base = protocol === "file:" ? "file:///synthetic/feedback.html" : "https://feedback.test/en/index.html";
        const location = new URL(base + initialQuery);
        const els: Record<string, any> = {
          "#dataset": { textContent: JSON.stringify({ lang, compare: false, labels: [
            { id: "a", title: "Topic A", question: "QA?" },
            { id: "b", title: "Topic B", question: "QB?" },
          ] }) },
          "#filters": { innerHTML: "" },
          "#results": { innerHTML: "", querySelectorAll: () => [] },
          ".lang-switch": { search: "" },
          "#repo": { value: "" },
          "#state": { value: "open", get selectedOptions() {
            return [{ textContent: this.value === "closed" ? (lang === "zh" ? "已关闭" : "Closed") : (lang === "zh" ? "未关闭" : "Open") }];
          } },
          "#search": { value: "" },
        };
        for (const id of ["#method", "#sampling", "#reset", "#order", "#mobile-topic", "#brief"]) {
          els[id] = {};
        }
        const copied: string[] = [];
        const prompted: string[] = [];
        let rejectClipboard = false;
        const navigator = { clipboard: { async writeText(text: string) {
          if (rejectClipboard) throw new Error("Clipboard unavailable");
          copied.push(text);
        } } };
        const window = {
          feedbackData: {
            products: [{ repo: "org/a", name: "A" }, { repo: "org/b", name: "B" }],
            issues: [
              { repo: "org/a", number: 1, title: "Old issue", author: 1, comments: 1, open: true, topic: "a", date: "2026-12-10" },
              { repo: "org/b", number: 2, title: "New issue + &", author: 2, comments: 2, open: false, topic: "b", date: "2026-12-11" },
            ],
            from: "2026-12-06", to: "2026-12-13",
          },
          prompt: (_label: string, text: string) => prompted.push(text),
        };
        const document = { querySelector: (sel: string) => els[sel] ?? null };
        const replaced: string[] = [];
        const history = { replaceState: (_s: unknown, _t: string, url: string) => {
          replaced.push(url);
          location.search = url;
        } };
        new Function("document", "window", "location", "history", "URLSearchParams", "navigator", "URL", script)(
          document, window, location, history, URLSearchParams, navigator, URL,
        );

        els["#repo"].value = "org/b";
        els["#repo"].onchange();
        els["#state"].value = "closed";
        els["#state"].onchange();
        els["#search"].value = " New issue + & ";
        els["#search"].oninput();
        els["#order"].onchange({ target: { value: "comments" } });
        await els["#brief"].onclick({ currentTarget: els["#brief"] });

        const changed = copied.at(-1)!;
        expect(changed).toContain("Topic B");
        expect(changed).toContain("https://github.com/org/b/issues/2");
        expect(changed).not.toContain("https://github.com/org/a/issues/1");
        expect(changed).toContain(lang === "zh" ? "已关闭" : "Closed");
        const changedUrl = new URL(changed.split("\n").at(-1)!);
        expect(changedUrl.search.slice(1)).toBe(els[".lang-switch"].search);
        expect(Object.fromEntries(changedUrl.searchParams)).toEqual({
          repo: "org/b", state: "closed", q: "new issue + &", topic: "b", order: "comments",
        });
        expect(changedUrl.pathname).toBe(new URL(base).pathname);

        // A failed copy takes back the "Copied" label of an earlier one.
        const brief = els["#brief"];
        const copiedLabel = lang === "zh" ? "已复制" : "Copied";
        const copyLabel = els["#results"].innerHTML.match(/<button id="brief">([^<]+)/)[1];
        expect(copyLabel).toBe(lang === "zh" ? "复制调研提纲" : "Copy brief");
        expect(brief.textContent).toBe(copiedLabel);
        rejectClipboard = true;
        await brief.onclick({ currentTarget: brief });
        expect(brief.textContent).toBe(copyLabel);
        expect(prompted).toEqual([changed]);
        rejectClipboard = false;
        await brief.onclick({ currentTarget: brief });
        expect(brief.textContent).toBe(copiedLabel);
        expect(copied).toEqual([changed, changed]);

        rejectClipboard = true;
        els["#reset"].onclick();
        await els["#brief"].onclick({ currentTarget: els["#brief"] });
        const reset = prompted.at(-1)!;
        expect(reset).toContain("https://github.com/org/a/issues/1");
        expect(reset).not.toContain("https://github.com/org/b/issues/2");
        const resetUrl = new URL(reset.split("\n").at(-1)!);
        expect(resetUrl.search.slice(1)).toBe(els[".lang-switch"].search);
        expect(Object.fromEntries(resetUrl.searchParams)).toEqual({ state: "open", topic: "a" });
        if (protocol === "file:") {
          expect(replaced).toEqual([]);
          expect(location.search).toBe(initialQuery);
        } else {
          expect(resetUrl.href).toBe(location.href);
        }
      });
    }
  }

  it("matches topic titles in both languages and shows only the current one", () => {
    const script = readFileSync("src/site/feedback.js", "utf8");
    const data = collectFeedback([{ repo: "org/a", name: "A", issues: [
      issue(1, { title: "SSO returns 401" }),
      issue(2, { title: "Different subject" }),
    ] }], date);
    const run = (lang: "en" | "zh", initialSearch: string) => {
      const page = feedbackPage(lang, data);
      const dataset = page.match(/<script id="dataset" type="application\/json">(.*?)<\/script>/s)![1];
      const els: Record<string, any> = {
        "#dataset": { textContent: dataset },
        "#filters": { innerHTML: "" },
        "#results": { innerHTML: "", querySelectorAll: () => [] },
        ".lang-switch": { search: "" },
        "#repo": { value: "" },
        "#state": { value: "open" },
      };
      for (const id of ["#method", "#sampling", "#search", "#reset", "#order", "#mobile-topic", "#brief"]) {
        els[id] = { value: "" };
      }
      const document = { querySelector: (sel: string) => els[sel] ?? null };
      const location = { search: initialSearch, protocol: "https:" };
      new Function("document", "window", "location", "history", "URLSearchParams", script)(
        document, { feedbackData: data }, location, { replaceState() {} }, URLSearchParams,
      );
      const html: string = els["#results"].innerHTML;
      return {
        html,
        next: "?" + els[".lang-switch"].search,
        numbers: [...html.matchAll(/<\/b> #(\d+) /g)].map(m => Number(m[1])),
      };
    };
    const search = (q: string) => "?" + new URLSearchParams({ repo: "org/a", state: "all", q });

    for (const [from, to] of [["zh", "en"], ["en", "zh"]] as const) {
      for (const [q, number] of [["登录", 1], ["authentication", 1], ["SSO", 1], ["未归类", 2], ["unclassified", 2]] as const) {
        const first = run(from, search(q));
        const second = run(to, first.next);
        expect(first.numbers, `${from} ${q}`).toEqual([number]);
        expect(second.numbers, `${from} to ${to} ${q}`).toEqual([number]);
        expect(second.next).toBe(first.next);
        expect(Object.fromEntries(new URLSearchParams(second.next))).toMatchObject({ repo: "org/a", state: "all", q: q.toLowerCase() });
      }
      expect(run(from, search("no such words")).numbers).toEqual([]);
    }

    const en = run("en", search("登录")).html;
    expect(en).toContain("<h2>Sign-in & authentication</h2>");
    expect(en).not.toContain("登录与身份认证");
    const zh = run("zh", search("authentication")).html;
    expect(zh).toContain("<h2>登录与身份认证</h2>");
    expect(zh).not.toContain("Sign-in & authentication");
  });

  it("restores focus to the mobile topic selector after changing topics without stealing focus elsewhere", () => {
    const script = readFileSync("src/site/feedback.js", "utf8");
    const focused: string[] = [];
    const makeRows = (topic: string, count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        repo: "org/a",
        number: (topic === "a" ? 100 : 200) + idx,
        title: `Issue ${topic.toUpperCase()} ${idx}`,
        author: idx + 1,
        comments: 1,
        open: true,
        topic,
        date: "2026-12-10",
      }));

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
      "#filters": { innerHTML: "" },
      "#results": { innerHTML: "", querySelectorAll: () => [] },
      ".lang-switch": { search: "" },
      "#search": { value: "", oninput: null },
      "#repo": { value: "", onchange: null },
      "#state": { value: "open", onchange: null, selectedOptions: [{ textContent: "Open" }] },
      "#reset": { onclick: null },
      "#method": { onclick: null },
      "#sampling": { showModal() {} },
      "#order": { onchange: null, focus: () => focused.push("order") },
      "#mobile-topic": { onchange: null, focus: () => focused.push("mobile-topic") },
      "#more": { onclick: null },
      "#brief": { onclick: null },
    };
    const replaced: string[] = [];
    const document = { querySelector: (sel: string) => els[sel] ?? null };
    const window = {
      feedbackData: {
        products: [{ repo: "org/a", name: "A" }],
        issues: [...makeRows("a", 8), ...makeRows("b", 8)],
        from: "2026-12-06",
        to: "2026-12-13",
      },
    };
    const location = { search: "", protocol: "https:", href: "https://example.test/" };
    const history = { replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url) };
    new Function("document", "window", "location", "history", "URLSearchParams", script)(
      document, window, location, history, URLSearchParams,
    );

    // Initial render does not steal focus.
    expect(focused).toEqual([]);

    // Switching A -> B -> A restores focus to #mobile-topic, resets pagination, and updates URL.
    els["#more"].onclick({ detail: 1 });
    expect((els["#results"].innerHTML.match(/class="evidence"/g) || []).length).toBe(8);
    els["#mobile-topic"].onchange({ target: { value: "b" } });
    expect(focused).toEqual(["mobile-topic"]);
    expect(els["#results"].innerHTML).toContain("<h2>Topic B</h2>");
    expect((els["#results"].innerHTML.match(/class="evidence"/g) || []).length).toBe(6);
    expect(replaced.at(-1)).toBe("?state=open&topic=b");
    expect(els[".lang-switch"].search).toBe("state=open&topic=b");

    els["#mobile-topic"].onchange({ target: { value: "a" } });
    expect(focused).toEqual(["mobile-topic", "mobile-topic"]);
    expect(els["#results"].innerHTML).toContain("<h2>Topic A</h2>");
    expect(replaced.at(-1)).toBe("?state=open&topic=a");

    // Unrelated filter changes must not steal focus to #mobile-topic.
    els["#search"].value = "issue";
    els["#search"].oninput();
    els["#state"].onchange();
    expect(focused).toEqual(["mobile-topic", "mobile-topic"]);
  });

  it("uses singular English labels for count 1 and plural for 0 and 2+", async () => {
    const script = readFileSync("src/site/feedback.js", "utf8");
    const setup = (lang: "en" | "zh", compare: boolean, issues: any[], products: any[]) => {
      const copied: string[] = [];
      const els: Record<string, any> = {
        "#dataset": { textContent: JSON.stringify({ lang, compare, labels: [{ id: "access", title: "Access", question: "Q?" }] }) },
        "#filters": { innerHTML: "", onchange: null },
        "#results": { innerHTML: "", querySelectorAll: () => [] },
        ".lang-switch": { search: "" },
        "#repo": { value: "" },
        "#state": { value: "open", selectedOptions: [{ textContent: "Open" }] },
        "#search": { value: "" },
      };
      for (const id of ["#method", "#sampling", "#reset", "#order", "#mobile-topic", "#brief", "#a", "#b"]) {
        els[id] = { value: "" };
      }
      const document = { querySelector: (sel: string) => els[sel] ?? null };
      const navigator = { clipboard: { async writeText(text: string) { copied.push(text); } } };
      const window = { feedbackData: { products, issues, from: "2026-12-06", to: "2026-12-13" } };
      const location = { search: "", protocol: "https:", href: "https://example.test/" };
      new Function("document", "window", "location", "history", "URLSearchParams", "navigator", "URL", script)(
        document, window, location, { replaceState() {} }, URLSearchParams, navigator, URL,
      );
      return { els, copied };
    };

    // 1 reporter, 1 product, 1 issue, 0 comments vs 1 comment vs 2 comments
    const oneItem = setup("en", false, [
      { repo: "org/a", number: 1, title: "Zero comments", author: 1, comments: 0, open: true, topic: "access", date: "2026-12-10" },
    ], [{ repo: "org/a", name: "A" }]);
    expect(oneItem.els["#results"].innerHTML).toContain("<span><b>1</b> reporter</span><span><b>1</b> product</span><span><b>1</b> issue</span>");
    expect(oneItem.els["#results"].innerHTML).toContain("0 comments");
    await oneItem.els["#brief"].onclick({ currentTarget: oneItem.els["#brief"] });
    expect(oneItem.copied[0]).toContain("1 reporter · 1 product · 1 issue");

    const oneComment = setup("en", false, [
      { repo: "org/a", number: 1, title: "One comment", author: 1, comments: 1, open: true, topic: "access", date: "2026-12-10" },
      { repo: "org/b", number: 2, title: "Two comments", author: 2, comments: 2, open: true, topic: "access", date: "2026-12-11" },
    ], [{ repo: "org/a", name: "A" }, { repo: "org/b", name: "B" }]);
    expect(oneComment.els["#results"].innerHTML).toContain("<span><b>2</b> reporters</span><span><b>2</b> products</span><span><b>2</b> issues</span>");
    expect(oneComment.els["#results"].innerHTML).toContain("1 comment ·");
    expect(oneComment.els["#results"].innerHTML).toContain("2 comments ·");
    await oneComment.els["#brief"].onclick({ currentTarget: oneComment.els["#brief"] });
    expect(oneComment.copied[0]).toContain("2 reporters · 2 products · 2 issues");

    // 0 reporters (no author), 2 issues
    const zeroAuthors = setup("en", false, [
      { repo: "org/a", number: 1, title: "Anon 1", author: null, comments: 0, open: true, topic: "access", date: "2026-12-10" },
      { repo: "org/a", number: 2, title: "Anon 2", author: null, comments: 0, open: true, topic: "access", date: "2026-12-10" },
    ], [{ repo: "org/a", name: "A" }]);
    expect(zeroAuthors.els["#results"].innerHTML).toContain("<span><b>0</b> reporters</span>");

    // Comparison summary: 0 open issues, 1 open issue, and 2 open issues
    const cmp = setup("en", true, [
      { repo: "org/a", number: 1, title: "A1", author: 1, comments: 0, open: true, topic: "access", date: "2026-12-10" },
      { repo: "org/b", number: 2, title: "B1", author: 2, comments: 0, open: true, topic: "access", date: "2026-12-10" },
      { repo: "org/b", number: 3, title: "B2", author: 3, comments: 0, open: true, topic: "access", date: "2026-12-10" },
    ], [{ repo: "org/a", name: "A" }, { repo: "org/b", name: "B" }]);
    expect(cmp.els["#results"].innerHTML).toContain("<small>1 open issue</small>");
    expect(cmp.els["#results"].innerHTML).toContain("<small>2 open issues</small>");
    const cmpZero = setup("en", true, [
      { repo: "org/a", number: 1, title: "A1", author: 1, comments: 0, open: true, topic: "access", date: "2026-12-10" },
    ], [{ repo: "org/a", name: "A" }, { repo: "org/z", name: "Z" }]);
    expect(cmpZero.els["#results"].innerHTML).toContain("<small>0 open issues</small>");

    // Chinese labels remain unchanged
    const zh = setup("zh", false, [
      { repo: "org/a", number: 1, title: "One", author: 1, comments: 1, open: true, topic: "access", date: "2026-12-10" },
    ], [{ repo: "org/a", name: "A" }]);
    expect(zh.els["#results"].innerHTML).toContain("<b>1</b> 个提报账号");
    expect(zh.els["#results"].innerHTML).toContain("1 条评论");
  });
});
