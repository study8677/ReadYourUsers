/** Default window for weekly analysis (days) */
export const WEEKLY_WINDOW_DAYS = 7;

/** Default window for trend analysis (days) */
export const TREND_WINDOW_DAYS = 30;

/** Max issues per page from GitHub API */
export const GITHUB_PER_PAGE = 100;

/** Default concurrency for LLM analysis */
export const DEFAULT_ANALYSIS_CONCURRENCY = 5;

/** Default similarity threshold for clustering */
export const DEFAULT_SIMILARITY_THRESHOLD = 0.5;

/** Minimum cluster size to include in reports */
export const DEFAULT_MIN_CLUSTER_SIZE = 2;

export const TEAMOROUTER_API_HOST = "api.teamorouter.cn";
const teamoCnHosts = new Set([
  TEAMOROUTER_API_HOST, "teamorouter.cn", "www.teamorouter.cn",
  "router.teamolab.com", "www.router.teamolab.com",
]);

export function identifyRouter(url: URL) {
  // URL normalizes an explicit default port (443) to the empty string.
  if (url.protocol !== "https:" || url.port) return undefined;
  if (url.hostname === "openrouter.ai") return "openrouter";
  if (url.hostname === "api.teamorouter.com") return "teamorouter";
  if (teamoCnHosts.has(url.hostname)) return "teamorouter-cn";
}

function defaultModel(openai: string, anthropic: string): string {
  if (process.env.LLM_PROVIDER !== "openai") return anthropic;
  const raw = process.env.OPENAI_BASE_URL;
  if (!raw || !URL.canParse(raw)) return openai;
  const router = identifyRouter(new URL(raw));
  if (router === "openrouter") return "qwen/qwen3.6-plus:free";
  if (router === "teamorouter") return "gemini-4-hydrogen-free";
  if (router === "teamorouter-cn") return "gpt-5.6-sol";
  return openai;
}

export const ANALYSIS_MODEL =
  process.env.ANALYSIS_MODEL || defaultModel("gpt-4o-mini", "claude-haiku-4-5-20241022");

export const AGGREGATION_MODEL =
  process.env.AGGREGATION_MODEL || defaultModel("gpt-4o", "claude-sonnet-4-5-20241022");

/** Top N clusters for reports */
export const TOP_N_REPORT = 10;

/** Recency decay half-life in days */
export const RECENCY_HALF_LIFE_DAYS = 62;

/** GitHub repository URL for the project */
export const PROJECT_GITHUB_URL = "https://github.com/study8677/ReadYourUsers";

/** Public site base URL */
export const PUBLIC_SITE_URL = "https://study8677.github.io/ReadYourUsers/";

/** Derived URLs */
export const PUBLIC_SITE_EN_URL = `${PUBLIC_SITE_URL}en/index.html`;
export const PUBLIC_SITE_ZH_URL = `${PUBLIC_SITE_URL}zh/index.html`;
export const PUBLIC_SITE_COMPARE_EN_URL = `${PUBLIC_SITE_URL}en/compare/index.html`;
export const PUBLIC_SITE_COMPARE_ZH_URL = `${PUBLIC_SITE_URL}zh/compare/index.html`;
