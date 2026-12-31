import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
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
  it.each([
    ["0", 0],
    ["0.5", 0.5],
    [".25", 0.25],
    ["24", 24],
    [" 12.75 ", 12.75],
  ])("accepts valid non-negative decimal %s", (input, expected) => {
    expect(parseMaxAgeHours(input)).toBe(expected);
  });

  it.each(["", "   ", "-1", "-0.5", "24h", "12hours", "12px", "1.2.3", "NaN", "Infinity", "1e309", "1e2"])(
    "rejects malformed or nonfinite input %j",
    (input) => {
      expect(() => parseMaxAgeHours(input)).toThrow("finite non-negative number");
    }
  );

  it("keeps omitted --max-age-hours undefined and rejects malformed values in CLI generate and verify", () => {
    const cmd = new Command().option("--max-age-hours <n>", "", parseMaxAgeHours);
    cmd.parse([], { from: "user" });
    expect(cmd.opts().maxAgeHours).toBeUndefined();

    const cliEntry = resolve("src/cli.ts");
    const tsxCli = resolve("node_modules", "tsx", "dist", "cli.mjs");

    for (const subcommand of ["generate", "verify"]) {
      const bad = spawnSync(process.execPath, [tsxCli, cliEntry, subcommand, "--max-age-hours", "24h"], {
        encoding: "utf-8",
      });
      expect(bad.status).not.toBe(0);
      expect(bad.stderr).toContain("finite non-negative number");

      const neg = spawnSync(process.execPath, [tsxCli, cliEntry, subcommand, "--max-age-hours", "-5"], {
        encoding: "utf-8",
      });
      expect(neg.status).not.toBe(0);
      expect(neg.stderr).toContain("finite non-negative number");
    }
  });
});
