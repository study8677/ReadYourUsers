import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import type { Feedback } from "../../src/pipeline/feedback.js";
import { feedbackPage } from "../../src/site/pages/feedback.js";

const repo = "example/widget";
const issues = Array.from({ length: 18 }, (_, i) => ({
  repo, number: i + 1, title: `Example ${i + 1}`, date: "2026-01-01",
  open: false, comments: i, author: i + 1, topic: "other",
}));
const sample: Feedback = {
  from: "2026-01-01", to: "2026-01-07", sampled: 2,
  products: [{ repo, name: "Widget" }, { repo: "example/other", name: "Other" }],
  issues: [...issues, { ...issues[0], number: 19, open: true },
    { ...issues[0], number: 20, topic: "setup" }, { ...issues[0], repo: "example/other" }],
};
let browser: Browser;
before(async () => {
  browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => { await browser?.close(); });

async function serveFeedback(page: Page, data: Feedback) {
  await page.route("**/*", route => {
    const path = new URL(route.request().url()).pathname;
    switch (path) {
      case "/en/index.html":
      case "/zh/index.html":
      case "/en/compare/index.html":
      case "/zh/compare/index.html": return route.fulfill({ contentType: "text/html", body: feedbackPage(path.startsWith("/en/") ? "en" : "zh", data, path.includes("/compare/")) });
      case "/assets/feedback-data.js": return route.fulfill({ contentType: "text/javascript", body: `window.feedbackData=${JSON.stringify(data)};` });
      case "/assets/feedback.js": return route.fulfill({ path: "src/site/feedback.js" });
      case "/assets/style.css": return route.fulfill({ path: "src/site/feedback.css" });
      default: return route.abort();
    }
  });
}

for (const lang of ["en", "zh"] as const) {
  test(`${lang}: loading more keeps keyboard focus on the first new issue`, async () => {
    const page = await browser.newPage();
    try {
      await serveFeedback(page, sample);
      await page.goto(`https://feedback.test/${lang}/index.html?repo=example%2Fwidget&state=closed&q=example&topic=other`);
      const links = page.locator("a.evidence");
      const hrefs = issues.map(i => `https://github.com/${repo}/issues/${i.number}`).reverse();
      assert.equal(await links.count(), 6);
      for (const [key, oldCount, count] of [["Enter", 6, 16], ["Space", 16, 18]] as const) {
        await page.locator("#more").press(key);
        assert.deepEqual(await links.evaluateAll(els => els.map(a => a.getAttribute("href"))), hrefs.slice(0, count));
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("href")), hrefs[oldCount]);
        assert.equal(await page.locator("#repo").inputValue(), repo);
        assert.equal(await page.locator("#state").inputValue(), "closed");
        assert.equal(await page.locator("#search").inputValue(), "example");
        assert.equal(await page.locator("[data-topic][aria-pressed=true]").getAttribute("data-topic"), "other");
      }
      assert.equal(await page.locator("#more").count(), 0);
    } finally {
      await page.close();
    }
  });
}

test("topic ranking survives shared links, reloads and language switches", async () => {
  const page = await browser.newPage();
  try {
    await serveFeedback(page, { ...sample, issues: [
      { ...issues[0], topic: "access" }, { ...issues[1], topic: "access" },
      { ...issues[2], topic: "setup", comments: 20 },
      { ...issues[3], topic: "setup", open: true },
    ] });
    const base = "https://feedback.test/en/index.html?repo=example%2Fwidget&state=closed&q=example&topic=setup";
    const rank = page.locator("#order");
    const topicIds = () => page.locator("[data-topic]").evaluateAll(els => els.map(el => el.getAttribute("data-topic")));
    await page.goto(base);
    assert.equal(await rank.inputValue(), "people");
    assert.deepEqual(await topicIds(), ["access", "setup"]);
    await rank.selectOption("comments");
    await page.locator('[data-topic="access"]').click(); // Not the top topic under comment ranking.
    const shared = page.url();
    assert.equal(new URL(shared).searchParams.get("order"), "comments");
    await page.reload();
    await page.locator(".lang-switch").click();
    assert.equal(new URL(page.url()).pathname, "/zh/index.html");
    for (const target of [page.url(), shared]) {
      await page.goto(target);
      assert.equal(await rank.inputValue(), "comments");
      assert.deepEqual(await topicIds(), ["setup", "access"]);
      assert.equal(await page.locator("#repo").inputValue(), repo);
      assert.equal(await page.locator("#state").inputValue(), "closed");
      assert.equal(await page.locator("#search").inputValue(), "example");
      assert.equal(await page.locator("[data-topic][aria-pressed=true]").getAttribute("data-topic"), "access");
    }
    await page.locator("#reset").click();
    assert.equal(await rank.inputValue(), "people");
    assert.equal(new URL(page.url()).searchParams.has("order"), false);
    for (const order of ["reach", "total", "constructor"]) {
      await page.goto(base + "&order=" + order);
      assert.equal(await rank.inputValue(), order === "constructor" ? "people" : order);
      assert.equal(new URL(page.url()).searchParams.get("order"), order === "constructor" ? null : order);
    }
  } finally {
    await page.close();
  }
});

for (const lang of ["en", "zh"] as const) {
  test(`${lang}: keyboard ranking changes keep focus on the order selector`, async () => {
    const page = await browser.newPage();
    try {
      await serveFeedback(page, { ...sample, issues: [
        { ...issues[0], topic: "access" }, { ...issues[1], topic: "access" },
        { ...issues[2], topic: "setup", comments: 20 },
        { ...issues[3], topic: "setup", open: true },
      ] });
      await page.goto(`https://feedback.test/${lang}/index.html?repo=example%2Fwidget&state=closed&q=example&topic=access`);
      const order = page.locator("#order");
      const selectedTopic = page.locator("[data-topic][aria-pressed=true]");
      await order.focus();
      assert.equal(await page.evaluate(() => document.activeElement?.id), "order");

      // First arrow-key change.
      await page.keyboard.press("ArrowDown");
      assert.equal(await order.inputValue(), "reach");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "order");

      // Second arrow-key change operates the same control.
      await page.keyboard.press("ArrowDown");
      assert.equal(await order.inputValue(), "total");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "order");

      // Preserve topic selection, filters, and URL persistence.
      assert.equal(await page.locator("#repo").inputValue(), repo);
      assert.equal(await page.locator("#state").inputValue(), "closed");
      assert.equal(await page.locator("#search").inputValue(), "example");
      assert.equal(await selectedTopic.getAttribute("data-topic"), "access");
      assert.equal(new URL(page.url()).searchParams.get("order"), "total");
      assert.equal(new URL(page.url()).searchParams.get("topic"), "access");
    } finally {
      await page.close();
    }
  });
}

test("shared feedback links keep a known topic even when its issues no longer match", async () => {
  const page = await browser.newPage();
  try {
    await serveFeedback(page, { ...sample, issues: [
      { ...issues[0], topic: "setup" },
      { ...issues[1], topic: "access", open: true },
      { ...issues[2], topic: "access", open: true },
    ] });
    const base = "https://feedback.test/en/index.html?repo=example%2Fwidget&topic=setup";
    const currentTopic = () => new URL(page.url()).searchParams.get("topic");
    await page.goto(base);
    for (const [title, message] of [
      ["Setup, launch & upgrades", "No issues match this topic"],
      ["安装、启动与升级", "没有符合筛选条件的反馈"],
    ]) {
      assert.equal(currentTopic(), "setup");
      const empty = await page.locator("#results .empty").textContent();
      assert.ok(empty?.includes(title) && empty.includes(message));
      assert.equal(await page.locator("a.evidence").count(), 0);
      assert.equal(new URL(await page.locator(".lang-switch").evaluate(el => (el as HTMLAnchorElement).href)).searchParams.get("topic"), "setup");
      await page.locator(".lang-switch").click();
    }
    for (const lang of ["en", "zh"]) {
      for (const width of [390, 760, 761, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(base.replace("/en/", `/${lang}/`));
        const alternative = page.locator("#available-topic");
        assert.equal(await alternative.evaluate(el => el === document.activeElement), false);
        await alternative.focus();
        await alternative.selectOption("access");
        assert.equal(currentTopic(), "access");
        assert.equal(await page.locator("a.evidence").count(), 2);
        const target = width <= 760 ? "#mobile-topic" : "[data-topic=access][aria-pressed=true]";
        assert.ok(await page.locator(target).evaluate(el => el === document.activeElement), `${lang} at ${width}px`);
      }
    }

    // All issues are filtered out: explain the shared topic and leave Reset usable.
    await page.goto(base + "&q=missing");
    assert.equal(currentTopic(), "setup");
    assert.match(await page.locator("#results .empty").innerText(), /Setup, launch & upgrades/);
    assert.equal(await page.locator("#available-topic").count(), 0);
    await page.locator("#reset").click();
    assert.equal(currentTopic(), "access");

    // With both topics available, only a valid explicit topic overrides the ranking.
    for (const [suffix, expected] of [["&topic=setup", "setup"], ["", "access"], ["&topic=bogus", "access"]]) {
      await page.goto("https://feedback.test/en/index.html?state=all" + suffix);
      assert.equal(currentTopic(), expected);
      assert.equal(await page.locator("[data-topic][aria-pressed=true]").getAttribute("data-topic"), expected);
    }
    await page.goto("https://feedback.test/en/index.html?state=all&topic=setup");
    await page.locator("#order").selectOption("total");
    assert.equal(currentTopic(), "access");
  } finally {
    await page.close();
  }
});

const claude = "anthropics/claude-code", codex = "openai/codex", other = "example/other";
for (const [label, repos, query, expected] of [
  ["only Claude Code", [other, claude], "", [claude, other]],
  ["only Codex", [codex, other], "", [other, codex]],
  ["both preferred products", [codex, other, claude], "", [claude, codex]],
  ["no preferred product", [other, "example/middle", repo], "", [other, repo]],
  ["shared A only", [codex, other], "?a=" + codex, [codex, other]],
] as const) {
  test(`comparison defaults: ${label}`, async () => {
    const page = await browser.newPage();
    try {
      await serveFeedback(page, { ...sample, sampled: repos.length,
        products: repos.map(repo => ({ repo, name: repo })),
        issues: repos.map(repo => ({ ...issues[0], repo, open: true })),
      });
      await page.goto("https://feedback.test/en/compare/index.html" + query);
      assert.deepEqual(await Promise.all(["#a", "#b"].map(id => page.locator(id).inputValue())), expected);
      assert.equal(await page.locator("#results .matrix").count(), 1);
      const params = new URL(page.url()).searchParams;
      assert.deepEqual([params.get("a"), params.get("b")], expected);
    } finally {
      await page.close();
    }
  });
}

test("unavailable shared products stay selected through language switches and deliberate replacements", async () => {
  const page = await browser.newPage();
  try {
    const missing = "example/gone";
    const compareData = { ...sample, sampled: 2,
      products: [repo, other].map(repo => ({ repo, name: repo })),
      issues: [repo, other].map(repo => ({ ...issues[0], repo, open: true })),
    };
    await serveFeedback(page, compareData);
    await page.goto("https://feedback.test/en/compare/index.html?a=" + encodeURIComponent(missing) + "&b=" + encodeURIComponent(other));
    for (const lang of ["en", "zh"] as const) {
      assert.equal(await page.locator("#a").inputValue(), missing);
      assert.equal(await page.locator("#b").inputValue(), other);
      assert.equal(await page.locator("#results .matrix").count(), 0);
      const warning = await page.locator("#results .empty").innerText();
      assert.ok(warning.includes(missing));
      assert.ok(warning.includes(lang === "en" ? "unavailable in this sample" : "不在当前样本"));
      for (const link of [page.url(), await page.locator(".lang-switch").evaluate(el => (el as HTMLAnchorElement).href)]) {
        assert.equal(new URL(link).searchParams.get("a"), missing);
        assert.equal(new URL(link).searchParams.get("b"), other);
      }
      await page.locator(".lang-switch").click();
    }
    await page.locator("#a").selectOption(repo);
    assert.equal(await page.locator("#results .matrix").count(), 1);
    assert.equal(new URL(page.url()).searchParams.get("a"), repo);

    // Replacing one of two missing selections must not silently replace the other.
    await page.goto("https://feedback.test/en/compare/index.html?a=example%2Fgone&b=example%2Fmissing");
    await page.locator("#a").selectOption(repo);
    assert.equal(await page.locator("#b").inputValue(), "example/missing");
    assert.equal(await page.locator("#results .matrix").count(), 0);
    assert.equal(new URL(page.url()).searchParams.get("b"), "example/missing");
    await page.locator("#b").selectOption(other);
    assert.equal(await page.locator("#results .matrix").count(), 1);
  } finally {
    await page.close();
  }
});

test("single-product comparison links to the sampled feedback in both languages", async () => {
  const page = await browser.newPage();
  try {
    await serveFeedback(page, { ...sample, sampled: 1, products: [{ repo, name: "Widget" }], issues });
    for (const [lang, explanation] of [["en", "only one product"], ["zh", "只有一个产品"]]) {
      await page.goto(`https://feedback.test/${lang}/compare/index.html`);
      const empty = page.locator("#results .empty");
      assert.ok((await empty.innerText()).includes(explanation));
      await empty.getByRole("link").click();
      assert.equal(new URL(page.url()).pathname, `/${lang}/index.html`);
      assert.ok(await page.locator("a.evidence").count() > 0);
    }
  } finally {
    await page.close();
  }
});

for (const lang of ["en", "zh"] as const) {
  test(`${lang}: a missing feedback product never falls back to all products`, async () => {
    const page = await browser.newPage();
    try {
      await serveFeedback(page, sample);
      const base = `https://feedback.test/${lang}/index.html`;
      const filters = { state: "closed", q: "example", topic: "other", order: "comments" };
      const requested = { repo: "example/<gone>", ...filters };
      await page.goto(base + "?" + new URLSearchParams(requested));
      const product = page.locator("#repo");
      const evidence = page.locator(".evidence");
      assert.equal(await evidence.count(), 0);
      assert.equal(await product.inputValue(), requested.repo);
      const message = await page.locator("#results").innerText();
      assert.ok(message.includes(requested.repo));
      assert.ok(message.includes(lang === "zh" ? "不在当前样本" : "Unavailable in this sample"));
      assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), requested);
      const target = await page.locator(".lang-switch").evaluate((a: HTMLAnchorElement) => a.href);
      assert.deepEqual(Object.fromEntries(new URL(target).searchParams), requested);
      await page.goto(target);
      assert.equal(await product.inputValue(), requested.repo);
      assert.equal(await evidence.count(), 0);

      await product.selectOption("example/other");
      assert.equal(await evidence.count(), 1);
      assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), { ...filters, repo: "example/other" });
      await page.goto(target);
      await page.click("#reset");
      assert.equal(new URL(page.url()).searchParams.has("repo"), false);
      assert.equal(await evidence.count(), 1);

      await page.goto(base + "?" + new URLSearchParams(filters));
      assert.equal(await product.inputValue(), "");
      assert.equal(await evidence.count(), 6);
      await page.goto(base + "?" + new URLSearchParams({ repo: "example/other", ...filters }));
      assert.equal(await evidence.count(), 1);
    } finally {
      await page.close();
    }
  });
}
