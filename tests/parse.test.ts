import { Command } from "commander";
import { describe, expect, it } from "vitest";
import { parseDecimalInt, parseMaxAgeHours, parseWorkerCount } from "../src/parse.js";

describe("parseDecimalInt", () => {
  it("parses in base 10", () => {
    expect(parseDecimalInt("14")).toBe(14);
    expect(parseDecimalInt("010")).toBe(10);
  });

  it("ignores a second argument (Commander passes the previous value)", () => {
    const parser = parseDecimalInt as (v: string, prev?: number) => number;
    expect(parser("14", 30)).toBe(14);
    expect(parser("2", 1)).toBe(2);
  });
});

describe("parseDecimalInt as a Commander option parser with defaults", () => {
  const parse = (args: string[]) => {
    const cmd = new Command()
      .option("--since-days <n>", "", parseDecimalInt, 30)
      .option("--min-cluster-size <n>", "", parseDecimalInt, 2)
      .option("--concurrency <n>", "", parseDecimalInt, 5)
      .option("--parallel <n>", "", parseDecimalInt, 1)
      .option("--max-pages <n>", "", parseDecimalInt);
    cmd.parse(args, { from: "user" });
    return cmd.opts();
  };

  it("parses the issue's four examples", () => {
    expect(parse(["--since-days", "14"]).sinceDays).toBe(14);
    expect(parse(["--min-cluster-size", "10"]).minClusterSize).toBe(10);
    expect(parse(["--concurrency", "10"]).concurrency).toBe(10);
    expect(parse(["--parallel", "2"]).parallel).toBe(2);
  });

  it("keeps defaults and handles options without a default", () => {
    expect(parse([])).toMatchObject({ sinceDays: 30, minClusterSize: 2, concurrency: 5, parallel: 1 });
    expect(parse(["--max-pages", "12"]).maxPages).toBe(12);
  });

  it("uses the last value of a repeated option", () => {
    expect(parse(["--since-days", "14", "--since-days", "7"]).sinceDays).toBe(7);
  });
});

describe("parseWorkerCount", () => {
  it.each(["-1", "0", "1.5", "3workers", "9007199254740992"])("rejects %s", (input) => {
    expect(() => parseWorkerCount(input)).toThrow("positive integer");
  });

  it("parses decimal counts with leading zeros", () => {
    expect(parseWorkerCount("010")).toBe(10);
  });
});

describe("parseMaxAgeHours", () => {
  it.each([["24", 24], ["1.5", 1.5], ["0", 0]])("accepts %s", (input, expected) => {
    expect(parseMaxAgeHours(input)).toBe(expected);
  });

  it.each(["", "24h", "1.5hours", "Infinity", "NaN", "-1"])(
    "rejects %j",
    (input) => {
      expect(() => parseMaxAgeHours(input)).toThrow("non-negative finite number");
    }
  );
});
