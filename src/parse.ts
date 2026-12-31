import { InvalidArgumentError } from "commander";

export function parseWorkerCount(value: string): number {
  const count = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(count) || count < 1) {
    throw new InvalidArgumentError("Expected a positive integer.");
  }
  return count;
}

export function parseMaxAgeHours(value: string): number {
  const trimmed = value.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
    throw new InvalidArgumentError("Expected a finite non-negative number of hours (>= 0).");
  }
  const hours = Number(trimmed);
  if (!Number.isFinite(hours) || hours < 0) {
    throw new InvalidArgumentError("Expected a finite non-negative number of hours (>= 0).");
  }
  return hours;
}

// Commander calls option parsers as parser(value, previousValue). Passing
// parseInt directly makes the previous value (the default) act as the radix.
export const parseDecimalInt = (value: string): number => Number.parseInt(value, 10);
