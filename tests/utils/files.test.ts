import * as fs from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { writeAtomic } from "../../src/utils/files.js";
import { workspace } from "../workspace.js";

vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, rmSync: vi.fn(fs.rmSync) };
});

it.skipIf(process.platform === "win32")("preserves group write access despite a restrictive umask", () => {
  const file = join(workspace(), "shared");
  fs.writeFileSync(file, "old");
  fs.chmodSync(file, 0o664);
  const mask = process.umask(0o022);
  try {
    writeAtomic(file, "new");
  } finally {
    process.umask(mask);
  }
  expect(fs.statSync(file).mode & 0o777).toBe(0o664);
  expect(fs.readFileSync(file, "utf8")).toBe("new");
});

it.skipIf(process.platform === "win32")("replaces a symlink without inheriting its target's mode", () => {
  const dir = workspace();
  const target = join(dir, "executable");
  const link = join(dir, "link");
  fs.writeFileSync(target, "original");
  fs.chmodSync(target, 0o755);
  fs.symlinkSync(target, link);
  writeAtomic(link, "replacement");
  expect(fs.lstatSync(link).isFile()).toBe(true);
  expect(fs.statSync(link).mode & 0o111).toBe(0);
  expect(fs.readFileSync(target, "utf8")).toBe("original");
});

it("keeps the destination directory and removes the temporary file after a failed rename", () => {
  const dir = workspace();
  const target = join(dir, "folder");
  fs.mkdirSync(target);
  expect(() => writeAtomic(target, "data")).toThrow(expect.objectContaining({ syscall: "rename" }));
  expect(fs.statSync(target).isDirectory()).toBe(true);
  expect(fs.readdirSync(dir)).toEqual(["folder"]);
});

it("preserves the rename error when temporary file cleanup also fails", () => {
  const target = join(workspace(), "folder");
  fs.mkdirSync(target);
  const cleanup = vi.mocked(fs.rmSync).mockClear();
  cleanup.mockImplementationOnce(() => { throw new Error("cleanup"); });
  expect(() => writeAtomic(target, "data")).toThrow(expect.objectContaining({ syscall: "rename" }));
  expect(cleanup).toHaveBeenCalledOnce();
});
