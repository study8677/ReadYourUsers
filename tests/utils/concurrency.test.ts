import { expect, it, vi } from "vitest";
import { mapWithConcurrency } from "../../src/utils/concurrency.js";

it.each([0, -1, NaN, Infinity, 0.5, 1.5])("rejects invalid concurrency %s before dispatch", async limit => {
  const fn = vi.fn();
  await expect(mapWithConcurrency([1], limit, fn)).rejects.toThrow(/positive integer/);
  await expect(mapWithConcurrency([], limit, fn)).rejects.toThrow(RangeError);
  expect(fn).not.toHaveBeenCalled();
});

it("preserves order and indexes despite out-of-order completion and caps parallel work", async () => {
  let active = 0, peak = 0;
  const finished: number[] = [];
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  const result = await mapWithConcurrency(["a", "b", "c"], 2, async (value, i) => {
    peak = Math.max(peak, ++active);
    if (i === 0) await gate;
    if (i === 2) release();
    finished.push(i);
    active--;
    return value + i;
  });
  expect(peak).toBe(2);
  expect(finished).toEqual([1, 2, 0]);
  expect(result).toEqual(["a0", "b1", "c2"]);
  expect(await mapWithConcurrency([], 1, vi.fn())).toEqual([]);
  expect(await mapWithConcurrency([1], 100, async v => v)).toEqual([1]);
});

it("stops scheduling, drains work and propagates the first error unchanged", async () => {
  const error = new Error("first");
  const seen: number[] = [];
  const result = mapWithConcurrency([1, 2, 3], 2, async value => {
    if (value === 1) throw error;
    await Promise.resolve();
    seen.push(value);
    throw new Error("later");
  });
  await expect(result).rejects.toBe(error);
  expect(seen).toEqual([2]);
});
