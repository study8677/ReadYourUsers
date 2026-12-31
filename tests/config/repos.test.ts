import { join } from "node:path";
import { expect, it } from "vitest";
import { getRepoConfig, loadRepoConfigs, repoSlug } from "../../src/config/repos.js";
import { writeJSON } from "../../src/utils/cache.js";
import { workspace } from "../workspace.js";

const config = { repo: "a-b/c", category: "Tools", weight: 0, display_name: "C", include_in_homepage: false };

it.each(["../x", "a/..", "a/.", "a/tool.", "x", "/b", "a/", "a/b/c", "a//b", " x/y", "a/b\\c", "a/b?text", "a/%2e%2e", "a/b\n"])(
  "rejects unsafe or malformed name %j", repo => expect(() => repoSlug(repo)).toThrow(/owner\/repo/)
);

it("keeps existing slug conventions and validates paths and config fields", () => {
  expect(repoSlug("Org-1/.github")).toBe("Org-1-.github");
  expect(repoSlug("x/llama.cpp")).toBe("x-llama.cpp");
  const path = join(workspace(), "repos.json");
  expect(() => loadRepoConfigs(path)).toThrow(/repos.json/);
  writeJSON(path, { repos: [config] });
  const repos = loadRepoConfigs(path);
  expect(getRepoConfig(repos, "a-b/c")).toEqual(config);
  expect(getRepoConfig(repos, "a/b")).toBeUndefined();
  for (const bad of [{ weight: 3 }, { category: "  " }, { repo: "a/../c" },
    { repo: "A-B/C" }, { repo: "a/b-c" }, { repo: "a-b/c.zh" }, { repo: "Product/a-b-c" }]) {
    writeJSON(path, { repos: [config, { ...config, ...bad }] });
    expect(() => loadRepoConfigs(path)).toThrow(/repos.json/);
  }
});
