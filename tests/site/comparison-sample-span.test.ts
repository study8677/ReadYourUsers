import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const feedbackScript = readFileSync(resolve("src/site/feedback.js"), "utf-8");

function runComparisonFixture(lang: "en" | "zh", issues: Array<Record<string, unknown>>) {
  const els = new Map<string, Record<string, any>>();
  const getEl = (selector: string) => {
    if (!els.has(selector)) {
      els.set(selector, { value: "", innerHTML: "", search: "", textContent: "", onchange: null, onclick: null, showModal() {} });
    }
    return els.get(selector)!;
  };
  getEl("#dataset").textContent = JSON.stringify({
    lang,
    compare: true,
    labels: [{ id: "bug", title: "Bugs", question: "Why?" }],
  });

  const context = vm.createContext({
    document: { querySelector: getEl },
    window: {
      feedbackData: {
        products: [
          { repo: "org/alpha", name: "Alpha" },
          { repo: "org/beta", name: "Beta" },
          { repo: "org/gamma", name: "Gamma" },
        ],
        issues,
        from: "2026-12-07T00:00:00.000Z",
        to: "2026-12-14T00:00:00.000Z",
      },
    },
    location: { search: "?a=org%2Falpha&b=org%2Fbeta", protocol: "file:" },
    history: { replaceState() {} },
    URLSearchParams,
    Date,
    Number,
    Map,
    Set,
    JSON,
    encodeURIComponent,
  });

  vm.runInContext(feedbackScript, context);
  return {
    getHtml: () => String(getEl("#results").innerHTML),
    setSelectors: (a: string, b: string) => {
      getEl("#a").value = a;
      getEl("#b").value = b;
      getEl("#filters").onchange?.();
    },
  };
}

describe("comparison retained open sample span", () => {
  const fixtureIssues = [
    // Unordered open rows at 14:00 and 10:00, plus an older closed row at 08:00
    { repo: "org/alpha", number: 2, date: "2026-12-13T14:00:00.000Z", title: "Later", comments: 0, author: "u2", open: true, topic: "bug" },
    { repo: "org/alpha", number: 1, date: "2026-12-13T10:00:00.000Z", title: "Earlier", comments: 0, author: "u1", open: true, topic: "bug" },
    { repo: "org/alpha", number: 0, date: "2026-12-13T08:00:00.000Z", title: "Closed", comments: 0, author: "u0", open: false, topic: "bug" },
    // Single open row
    { repo: "org/beta", number: 3, date: "2026-12-13T11:30:00.000Z", title: "Single", comments: 0, author: "u3", open: true, topic: "bug" },
    // No open rows for org/gamma (only closed)
    { repo: "org/gamma", number: 4, date: "2026-12-13T09:00:00.000Z", title: "Closed only", comments: 0, author: "u4", open: false, topic: "bug" },
  ];

  it("shows 10:00–14:00 UTC for unordered open rows, ignores closed 08:00, and formats single/empty states in EN", () => {
    const view = runComparisonFixture("en", fixtureIssues);
    const html = view.getHtml();
    expect(html).toContain("2 open issues · 2026-12-13 10:00 UTC – 2026-12-13 14:00 UTC");
    expect(html).not.toContain("08:00 UTC");
    expect(html).toContain("1 open issue · 2026-12-13 11:30 UTC");
    expect(html).not.toContain("11:30 UTC – 2026-12-13 11:30 UTC");

    view.setSelectors("org/alpha", "org/gamma");
    expect(view.getHtml()).toContain("0 open issues · No open sample");
  });

  it("omits span when open rows have missing or invalid dates", () => {
    const view = runComparisonFixture("en", [
      { repo: "org/alpha", number: 1, date: "", title: "No date", comments: 0, author: "u1", open: true, topic: "bug" },
      { repo: "org/alpha", number: 2, date: "not-a-date", title: "Bad date", comments: 0, author: "u2", open: true, topic: "bug" },
      { repo: "org/beta", number: 3, date: "2026-12-13T11:30:00.000Z", title: "Valid", comments: 0, author: "u3", open: true, topic: "bug" },
    ]);
    const html = view.getHtml();
    expect(html).toContain("<small>2 open issues</small>");
    expect(html).not.toContain("No open sample");
  });

  it("renders localized empty state in ZH", () => {
    const view = runComparisonFixture("zh", fixtureIssues);
    view.setSelectors("org/alpha", "org/gamma");
    expect(view.getHtml()).toContain("0 条未关闭 · 无未关闭样本");
  });
});
