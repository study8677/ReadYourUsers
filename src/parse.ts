import { InvalidArgumentError } from "commander";
import { RepoName } from "./config/repos.js";
import { isoDate } from "./utils/dates.js";

// Commander passes the previous value as a second argument, which parseInt would use as the radix.
export function parseDecimalInt(value: string): number {
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < 1) {
    throw new InvalidArgumentError("Expected a positive integer.");
  }
  return n;
}

export const parseWorkerCount = parseDecimalInt;

export function parseSimilarity(value: string): number {
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || Number(value) > 1) {
    throw new InvalidArgumentError("Expected a similarity between 0 and 1.");
  }
  return Number(value);
}

export function parseRepo(value: string): string {
  if (!RepoName.safeParse(value).success) throw new InvalidArgumentError("Expected owner/repo.");
  return value;
}

export function parseSince(value: string): string {
  if (!isoDate.safeParse(value).success) throw new InvalidArgumentError("Expected an ISO 8601 date.");
  return value;
}
