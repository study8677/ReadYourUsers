import { describe, expect, it } from "vitest";
import type { NeedCluster } from "../../src/models/cluster.js";
import { generateRisingTable } from "../../src/utils/markdown.js";

describe("generateRisingTable", () => {
  it("labels total cluster volume by reporting window rather than current week", () => {
    const now = new Date("2026-06-30T00:00:00.000Z");
    const daysAgo = (days: number) =>
      new Date(now.getTime() - days * 86_400_000).toISOString();

    // 5 total observations inside the 30-day window (aged 1, 2, 4, 9, 20 days),
    // of which only 3 fall inside the current 7-day week.
    const ages = [1, 2, 4, 9, 20];
    const currentWeekCount = ages.filter((d) => d <= 7).length;
    expect(currentWeekCount).toBe(3);

    const cluster: NeedCluster = {
      cluster_id: "c-1",
      title: "Faster startup",
      summary: "Synthetic cluster",
      category: "performance",
      representative_need: "Faster startup",
      issue_numbers: [1, 2, 3, 4, 5],
      issue_urls: ages.map((_, i) => `https://example.com/issues/${i + 1}`),
      sample_titles: ["Faster startup"],
      demand_score: 12.5,
      rising_score: 2.2,
      volume: ages.length,
      open_count: 5,
      closed_count: 0,
      avg_reactions: 3,
      avg_comments: 1,
      date_first_seen: daysAgo(20),
      date_last_seen: daysAgo(1),
      repos_affected: ["owner/repo"],
    };

    const en = generateRisingTable([cluster], 5, "en");
    expect(en).toContain("| Need | Rising Score | Window Volume | Category |");
    expect(en).not.toContain("This Week");
    expect(en).toContain("| Faster startup | 2.2x | 5 | performance |");

    const zh = generateRisingTable([cluster], 5, "zh");
    expect(zh).toContain("| 需求 | 上升倍率 | 窗口总量 | 分类 |");
    expect(zh).not.toContain("本周");
    expect(zh).toContain("| Faster startup | 2.2x | 5 | performance |");
  });
});
