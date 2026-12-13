import { describe, expect, it } from "vitest";
import type { RawIssue } from "../../src/models/issue.js";
import { collectFeedback, topics } from "../../src/pipeline/feedback.js";
import { feedbackPage } from "../../src/site/pages/feedback.js";
import { readFileSync } from "node:fs";

const date = "2026-12-13T09:00:00.000Z";
const issue = (number: number, changes: Partial<RawIssue> = {}) => ({
  number, title: "Permission request fails on Windows", created_at: "2026-12-10T01:00:00Z",
  user: { login: "private-author", id: 31777 }, state: "open", comments: 3, ...changes,
} as RawIssue);

describe("feedback sample", () => {
  it("deduplicates by repository, filters by creation time and never publishes logins or bodies", () => {
    const data = collectFeedback([
      {repo:"a/b", name:"A", issues:[issue(1), issue(1), issue(2,{created_at:"2026-12-06T08:59:59Z"}),
        issue(3,{user:{login:"app[bot]",id:37}}), issue(4,{created_at:"2026-12-14T00:00:00Z"})]},
      {repo:"c/d", name:"D", issues:[issue(1,{title:"Different topic",state:"closed",body:"private-body"})]},
    ],date);
    expect(data.issues.map(i=>[i.topic,i.open,i.author])).toEqual([["access",true,1],["other",false,1]]);
    expect(JSON.stringify(data)).not.toMatch(/private-|31777/);
  });

  it("keeps untrusted issue titles out of inline page markup", () => {
    const data = collectFeedback([{repo:"a/b",name:"Demo",issues:[
      issue(1,{title:"</script><script>alert(1)</script> contact user@example.org"}),
    ]}],date);
    expect(data.issues[0].title).not.toContain("user@example.org");
    expect(feedbackPage("zh",data)).not.toContain("alert(1)");
    expect(feedbackPage("en",data,true)).toContain("Compare product feedback");
  });

  it("validates the published sample and its source identifiers", () => {
    const data: ReturnType<typeof collectFeedback> = JSON.parse(readFileSync("reports/latest/feedback.json","utf8"));
    const repos = new Set(data.products.map(p=>p.repo));
    const categories = new Set(["other", ...topics.map(t=>t[0])]);
    expect(repos.size).toBeGreaterThan(1);
    expect(new Set(data.issues.map(i=>i.repo+"#"+i.number)).size).toBe(data.issues.length);
    for(const i of data.issues) {
      expect(repos.has(i.repo) && /^[\w.-]+\/[\w.-]+$/.test(i.repo)).toBe(true);
      expect(Number.isInteger(i.number) && i.number>0).toBe(true);
      expect(categories.has(i.topic)).toBe(true);
      expect(i.date>=data.from && i.date<=data.to).toBe(true);
    }
  });
});
