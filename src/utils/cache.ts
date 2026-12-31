import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { repoSlug } from "../config/repos.js";

export { readJSON, writeJSON } from "./files.js";

export function dataDir(base: string, stage: string, repo: string): string {
  if (!/^[\w-]+$/.test(stage)) throw new Error("Invalid cache stage");
  const dir = resolve(base, stage, repoSlug(repo));
  mkdirSync(dir, { recursive: true });
  return dir;
}
