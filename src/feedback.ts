import "dotenv/config";
import { loadRepoConfigs } from "./config/repos.js";
import { fetchIssues } from "./pipeline/fetcher.js";
import { collectFeedback } from "./pipeline/feedback.js";
import { mapWithConcurrency } from "./utils/concurrency.js";
import { readJSON, writeJSON } from "./utils/cache.js";
import { rawIssue } from "./schemas/artifacts.js";

const to = new Date().toISOString();
const since = new Date(Date.parse(to) - 7 * 86400000).toISOString();
const products = loadRepoConfigs().filter(c => c.repo !== "ruanyf/weekly");
const samples = await mapWithConcurrency(products, 4, async ({repo, display_name}) => {
  const result = await fetchIssues({repo, dataDir: ".preview/feedback", force: true, maxPages: 1, since});
  const issues = readJSON(result.cachedPath, rawIssue.array());
  if (!issues) throw new Error(`Missing issues at ${result.cachedPath}`);
  return { repo, name: display_name, issues };
});
const snapshot = collectFeedback(samples, to);
if (!snapshot.issues.length) throw new Error("No product feedback found");
writeJSON("reports/latest/feedback.json", snapshot);
console.log(snapshot.products.length, "products with feedback,", snapshot.issues.length, "issues");
