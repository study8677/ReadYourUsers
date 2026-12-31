import { z } from "zod";
import { readJSON } from "../utils/files.js";
import { resolve } from "node:path";

export const RepoName = z.string().regex(
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\/[\w.-]*[\w-]$/,
  "Expected a valid owner/repo name"
);

const RepoConfigSchema = z.object({
  repo: RepoName,
  display_name: z.string().trim().min(1),
  category: z.string().trim().min(1),
  include_in_homepage: z.boolean(),
  weight: z.number().min(0).max(2),
  notes: z.string().optional(),
});

const ReposFileSchema = z.object({
  repos: z.array(RepoConfigSchema),
});

export type RepoConfig = z.infer<typeof RepoConfigSchema>;

/** Both languages share a Markdown directory. Reports and products also share print/. */
export function conflictingReportSlug(slugs: string[]): string | undefined {
  const paths = new Set<string>();
  for (const name of slugs) {
    const slug = name.toLowerCase();
    for (const path of [`${slug}.md`, `${slug}.zh.md`, `${slug}.html`, `product-${slug}.html`]) {
      if (paths.has(path)) return name;
      paths.add(path);
    }
  }
}

export function loadRepoConfigs(configPath?: string): RepoConfig[] {
  const path = configPath ?? resolve(process.cwd(), "config/repos.json");
  const parsed = readJSON(path, ReposFileSchema);
  if (!parsed) throw new Error(`Missing repository config: ${path}`);
  const conflict = conflictingReportSlug(parsed.repos.map(({ repo }) => repoSlug(repo)));
  if (conflict) throw new Error(`Conflicting report path for ${conflict} in ${path}`);
  return parsed.repos;
}

export function getRepoConfig(
  configs: RepoConfig[],
  repo: string
): RepoConfig | undefined {
  return configs.find((c) => c.repo === repo);
}

export function repoSlug(repo: string): string {
  return RepoName.parse(repo).replace("/", "-");
}
