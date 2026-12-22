import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium, type Browser } from "playwright-core";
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

for (const lang of ["en", "zh"] as const) {
  test(`${lang}: loading more keeps keyboard focus on the first new issue`, async () => {
    const page = await browser.newPage();
    try {
      await page.route("**/*", route => {
        switch (new URL(route.request().url()).pathname) {
          case `/${lang}/index.html`: return route.fulfill({ contentType: "text/html", body: feedbackPage(lang, sample) });
          case "/assets/feedback-data.js": return route.fulfill({ contentType: "text/javascript", body: `window.feedbackData=${JSON.stringify(sample)};` });
          case "/assets/feedback.js": return route.fulfill({ path: "src/site/feedback.js" });
          case "/assets/style.css": return route.fulfill({ path: "src/site/feedback.css" });
          default: return route.abort();
        }
      });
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
