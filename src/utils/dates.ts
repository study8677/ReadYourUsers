import { z } from "zod";

export const timestamp = z.string().datetime({ offset: true })
  .refine(value => Number.isFinite(Date.parse(value)), "Invalid timestamp");
export const isoDate = z.string().date().or(timestamp);

export function cutoffTime(value: string): number {
  if (!isoDate.safeParse(value).success) throw new Error("Invalid --since date (expected ISO 8601)");
  return Date.parse(value);
}
