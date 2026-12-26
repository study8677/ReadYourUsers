import { chmodSync, statSync, linkSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import { dataDir, readJSON, writeJSON } from "../../src/utils/cache.js";
import { workspace } from "../workspace.js";

it("replaces the destination without truncating the previous inode", () => {
  const dir = dataDir(workspace(), "raw", "Org/tool.js");
  const path = join(dir, "nested/cache.json");
  expect(dir).toMatch(/Org-tool\.js$/);
  expect(readJSON(path)).toBeNull();
  writeJSON(path, { version: 1 });
  chmodSync(path, 0o600);
  linkSync(path, join(dir, "old"));
  writeJSON(path, ["新"]);
  expect(readJSON(path)).toEqual(["新"]);
  if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(readJSON(join(dir, "old"))).toEqual({ version: 1 });
  expect(readdirSync(join(dir, "nested"))).toEqual(["cache.json"]);
  expect(() => dataDir(dir, "../bad", "org/tool")).toThrow(/stage/);
});

it("preserves good data on serialization failures and cleans up failed renames", () => {
  const dir = workspace();
  const path = join(dir, "cache.json");
  writeJSON(path, [1]);
  for (const bad of [undefined, { score: NaN }, Infinity, 1n]) {
    expect(() => writeJSON(path, bad)).toThrow();
    expect(readJSON(path)).toEqual([1]);
  }
  mkdirSync(join(dir, "folder"));
  expect(() => writeJSON(join(dir, "folder"), [])).toThrow();
  expect(readdirSync(dir).sort()).toEqual(["cache.json", "folder"]);
  expect(() => readJSON(join(dir, "folder"))).toThrow(/folder/);
});

it("distinguishes invalid and absent inputs and reports the offending field", () => {
  const path = join(workspace(), "metadata.json");
  for (const raw of ["", "{", "null", "[]", '{"count":-1}']) {
    writeFileSync(path, raw);
    expect(() => readJSON(path, z.object({ count: z.number().min(0) }))).toThrow(/Invalid JSON.*metadata.json/);
    expect(readFileSync(path, "utf8")).toBe(raw);
  }
});
