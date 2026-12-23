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
      case "/zh/index.html": return route.fulfill({ contentType: "text/html", body: feedbackPage(path === "/en/index.html" ? "en" : "zh", data) });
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
