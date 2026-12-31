import type { z } from "zod";
import type { IssueAnalysis } from "../models/analysis.js";
import type { issueVersions } from "../schemas/artifacts.js";

/** Updates within a single second can share a timestamp but change the scoring inputs. */
export function matchesIssue(
  analysis: IssueAnalysis,
  version: string | undefined,
  issue: z.infer<typeof issueVersions>[number]
): boolean {
  return version === issue.updated_at && analysis.created_at === issue.created_at &&
    (issue.html_url === undefined || analysis.issue_url === issue.html_url) &&
    (issue.state === undefined || analysis.state === issue.state) &&
    (issue.comments === undefined || analysis.comments_count === issue.comments) &&
    (issue.reactions === undefined || analysis.reactions_total === issue.reactions.total_count);
}
