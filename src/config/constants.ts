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

const isOpenRouterOpenAIProvider =
  process.env.LLM_PROVIDER === "openai" &&
  process.env.OPENAI_BASE_URL?.includes("openrouter.ai");

function defaultModel(openai: string, anthropic: string): string {
  if (process.env.LLM_PROVIDER !== "openai") return anthropic;
  if (isOpenRouterOpenAIProvider) return "qwen/qwen3.6-plus:free";
  const url = process.env.OPENAI_BASE_URL ?? "";
  if (url.startsWith("https://api.teamorouter.com/")) return "gemini-4-hydrogen-free";
  if (url.includes("teamorouter.cn") || url.includes("teamolab.com")) return "gpt-5.6-sol";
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
