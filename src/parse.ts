import { InvalidArgumentError } from "commander";

export function parseWorkerCount(value: string): number {
  const count = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(count) || count < 1) {
    throw new InvalidArgumentError("Expected a positive integer.");
  }
  return count;
}

// Commander calls option parsers as parser(value, previousValue). Passing
// parseInt directly makes the previous value (the default) act as the radix.
export const parseDecimalInt = (value: string): number => Number.parseInt(value, 10);

export function parseMaxAgeHours(value: string): number {
  const hours = Number(value);
  if (!value.trim() || !Number.isFinite(hours) || hours < 0) {
    throw new InvalidArgumentError("Expected a non-negative finite number of hours.");
  }
  return hours;
}
