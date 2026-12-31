import { expect, it } from "vitest";
import { isAuthenticationError, isCapacityError, isFatalModelError } from "../../src/utils/errors.js";

it("handles provider statuses and missing credentials including plain SDK errors", () => {
  for (const error of [{ status: 401 }, { status: 403 }, { message: "Bad credentials" },
    "OPENAI_API_KEY not set", new Error("ANTHROPIC_API_KEY not set"), "Unauthorized"]) {
    expect(isAuthenticationError(error)).toBe(true);
    expect(isFatalModelError(error)).toBe(true);
  }
  for (const error of [null, Object.create(null), 1401, "issue 4030", { status: 429 }]) {
    expect(isFatalModelError(error)).toBe(false);
  }
});

it("distinguishes quota and routing problems from billing errors", () => {
  for (const type of ["free_request_quota_exhausted", "routing_strategy_resource_unavailable"]) {
    expect(isCapacityError({ type })).toBe(true);
    expect(isFatalModelError({ type })).toBe(true);
  }
  expect(isCapacityError({ status: 402 })).toBe(false);
  expect(isFatalModelError({ status: 402 })).toBe(true);
});
