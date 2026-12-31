import { randomUUID } from "node:crypto";
import { closeSync, fchmodSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ZodType } from "zod";

export class InvalidJSONError extends Error {}

/** Only absent files are cache misses. Include the path and field in failures. */
export function readJSON<T>(path: string, schema?: ZodType<T>): T | null {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`Cannot read ${path}: ${error}`, { cause: error });
  }
  try {
    const value = JSON.parse(raw);
    if (schema) {
      const result = schema.safeParse(value);
      if (!result.success) {
        const issue = result.error.issues[0];
        throw new Error(`${issue.path.join(".") || "root"}: ${issue.message}`);
      }
      return result.data;
    }
    return value;
  } catch (error) {
    throw new InvalidJSONError(`Invalid JSON in ${path}: ${error}`, { cause: error });
  }
}

/** Publish only complete files. Rename stays on the destination filesystem. */
export function writeAtomic(path: string, content: string): void {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  const temporary = join(dir, `.${randomUUID()}.tmp`);
  const previous = lstatSync(path, { throwIfNoEntry: false });
  const fd = openSync(temporary, "wx", previous?.isFile() ? previous.mode & 0o777 : 0o666);
  try {
    try {
      writeFileSync(fd, content, "utf8");
      if (previous?.isFile() && process.platform !== "win32") {
        // openSync applies the current umask even when replacing an existing file.
        fchmodSync(fd, previous.mode & 0o777);
      }
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, path);
  } catch (error) {
    try {
      rmSync(temporary, { force: true });
    } catch {
      // Preserve the original write or rename error.
    }
    throw error;
  }
}

export function writeJSON(path: string, data: unknown): void {
  const content = JSON.stringify(data, (_, value) => {
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new Error(`Cannot write non-finite number to ${path}`);
    }
    return value;
  }, 2);
  if (content === undefined) throw new Error(`Cannot serialize JSON for ${path}`);
  writeAtomic(path, content);
}
