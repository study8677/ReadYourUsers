import { describe, expect, it } from "vitest";
import type { NeedCluster } from "../../src/models/cluster.js";
import {
  escapeTableCell,
  generateRankingTable,
  generateRisingTable,
  type Lang,
} from "../../src/utils/markdown.js";

function cluster(overrides: Partial<NeedCluster> = {}): NeedCluster {
  return {
    cluster_id: "c1",
    title: "CSV | JSON export",
    summary: "",
    category: "Data | Export",
    representative_need: "",
    issue_numbers: [12, 34],
    issue_urls: [
      "https://github.com/acme/tool/issues/12",
      "https://github.com/acme/tool/issues/34",
    ],
    sample_titles: [],
    demand_score: 42.4,
    rising_score: 2.5,
    volume: 7,
    open_count: 7,
    closed_count: 0,
    avg_reactions: 0,
    avg_comments: 0,
    date_first_seen: "2026-12-01",
    date_last_seen: "2026-12-20",
    repos_affected: ["acme/tool"],
    ...overrides,
  };
}

/** Splits a table row on the pipes that Markdown treats as column breaks. */
function cells(line: string): string[] {
  return line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());
}

function dataRows(table: string): string[] {
  return table.split("\n").slice(2);
}

describe("escapeTableCell", () => {
  it("escapes literal pipes", () => {
    expect(escapeTableCell("CSV | JSON")).toBe("CSV \\| JSON");
  });

  it("escapes backslashes before pipes and at the end of a cell", () => {
    expect(escapeTableCell("a|b")).toBe("a\\|b");
    expect(escapeTableCell("a\\|b")).toBe("a\\\\\\|b");
    expect(escapeTableCell("a\\\\|b")).toBe("a\\\\\\\\\\|b");
    expect(escapeTableCell("a\\\\\\|b")).toBe("a\\\\\\\\\\\\\\|b");
    expect(escapeTableCell("path\\")).toBe("path\\\\");
  });

  it("joins embedded line breaks with a single space", () => {
    expect(escapeTableCell("first line\nsecond\r\n\r\n  third\rfourth")).toBe(
      "first line second third fourth"
    );
  });

  it("leaves ordinary text unchanged", () => {
    expect(escapeTableCell("Faster startup")).toBe("Faster startup");
  });
});

describe.each<Lang>(["en", "zh"])("Markdown report tables (%s)", (lang) => {
  it("keeps the ranking row's six columns when the title and category contain pipes", () => {
    const table = generateRankingTable(
      [cluster({ title: "CSV | JSON\nexport" })],
      10,
      lang
    );
    const [header] = table.split("\n");
    const [row] = dataRows(table);

    expect(table.split("\n")).toHaveLength(3);
    expect(cells(header)).toHaveLength(6);
    expect(cells(row)).toEqual([
      "1",
      "CSV \\| JSON export",
      "7",
      "42.4",
      "Data \\| Export",
      "[#12](https://github.com/acme/tool/issues/12), [#34](https://github.com/acme/tool/issues/34)",
    ]);
  });

  it("keeps the rising row's four columns when the title and category contain pipes", () => {
    const table = generateRisingTable([cluster()], 5, lang);
    const [header] = table.split("\n");
    const [row] = dataRows(table);

    expect(cells(header)).toHaveLength(4);
    expect(cells(row)).toEqual([
      "CSV \\| JSON export",
      "2.5x",
      "7",
      "Data \\| Export",
    ]);
  });
});
